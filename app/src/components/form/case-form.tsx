"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { Field, FieldWarning, controlClass } from "@/components/form/field";
import { OrderSummary, type OrderInfo, type OrderItem } from "@/components/form/order-summary";
import { PhotoDropzone } from "@/components/form/photo-dropzone";
import { readPipelineStream } from "@/components/progress/ndjson";
import { INITIAL_STAGES, PipelineProgress, type StageStates } from "@/components/progress/pipeline-progress";
import { Button } from "@/components/ui/button";
import { CASE_TYPE_LABELS, EQUIPMENT_CATEGORY_LABELS, ORDER_STATUS_LABELS, REASON_CATEGORY_LABELS } from "@/lib/labels";
import { createCaseFormSchema, validatePhotoMeta } from "@/lib/schemas/case-form";
import { CASE_TYPES, EQUIPMENT_CATEGORIES, REASON_CATEGORIES, type CaseType } from "@/lib/schemas/enums";
import type { PipelineEvent } from "@/lib/schemas/pipeline-event";
import { cn } from "cn";

type Values = {
  type: CaseType;
  orderId: string;
  orderItemProductId: string;
  category: string;
  modelName: string;
  purchaseDate: string;
  reasonCategory: string;
  description: string;
};

const EMPTY: Values = {
  type: "complaint",
  orderId: "",
  orderItemProductId: "",
  category: "",
  modelName: "",
  purchaseDate: "",
  reasonCategory: "",
  description: "",
};

type Lookup =
  | { key: string; status: "loading" }
  | { key: string; status: "found"; info: OrderInfo }
  | { key: string; status: "notfound" }
  | { key: string; status: "error" };

const NOT_FOUND = "Nie znaleziono zamówienia o tym numerze";
const FIELD_ORDER = ["type", "orderId", "orderItemProductId", "category", "modelName", "purchaseDate", "reasonCategory", "description", "photo"];

function validate(values: Values, businessDate: string, photo: File | null): Record<string, string> {
  const errors: Record<string, string> = {};
  const parsed = createCaseFormSchema(businessDate).safeParse(values);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const path = issue.path.join(".");
      if (errors[path]) continue;
      errors[path] = path === "category" ? "Wybierz kategorię sprzętu" : issue.message;
    }
  }
  // The schema's cross-field rule only runs once every base field is valid; show it instantly anyway.
  if (values.type === "complaint" && !values.description.trim() && !errors.description) {
    errors.description = "Opis przyczyny jest wymagany dla reklamacji";
  }
  const photoError = validatePhotoMeta(photo ? { size: photo.size, type: photo.type } : undefined);
  if (photoError) errors.photo = photoError;
  return errors;
}

export function CaseForm({ businessDate }: { businessDate: string }) {
  const router = useRouter();
  const [values, setValues] = useState<Values>(EMPTY);
  const [photo, setPhoto] = useState<File | null>(null);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [lookup, setLookup] = useState<Lookup | null>(null);

  const [phase, setPhase] = useState<"form" | "running">("form");
  const [stages, setStages] = useState<StageStates>(INITIAL_STAGES);
  const [runError, setRunError] = useState<string | null>(null);
  const [runCaseId, setRunCaseId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const lookupRef = useRef<Lookup | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  useEffect(() => {
    lookupRef.current = lookup;
  }, [lookup]);
  const errors = useMemo(() => validate(values, businessDate, photo), [values, businessDate, photo]);
  const shown = (path: string): string | null => {
    if (serverErrors[path]) return serverErrors[path];
    if (path === "orderId" && lookup?.status === "notfound" && lookup.key === values.orderId.trim()) return NOT_FOUND;
    return touched.has(path) ? (errors[path] ?? null) : null;
  };

  const touch = (path: string) => setTouched((t) => (t.has(path) ? t : new Set(t).add(path)));
  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setServerErrors((s) => {
      if (!s[key]) return s;
      const rest = { ...s };
      delete rest[key];
      return rest;
    });
  };

  const info = lookup?.status === "found" && lookup.key === values.orderId.trim() ? lookup.info : null;
  const selectedItem: OrderItem | null = info
    ? (info.items.find((i) => String(i.productId) === values.orderItemProductId) ?? (info.items.length === 1 ? (info.items[0] ?? null) : null))
    : null;

  const applyItem = (item: OrderItem, order: OrderInfo["order"]) => {
    setValues((v) => ({
      ...v,
      orderItemProductId: String(item.productId),
      category: item.category,
      modelName: item.name,
      purchaseDate: order.orderDate,
    }));
  };

  const runLookup = useCallback((raw: string) => {
    const key = raw.trim();
    if (timer.current) clearTimeout(timer.current);
    // Blur after Enter (or a repeated blur) must not reload the same order and overwrite the user's edits.
    if (lookupRef.current?.key === key && lookupRef.current.status !== "error") return;
    const mine = ++seq.current;
    if (!/^\d+$/.test(key) || Number(key) <= 0) {
      setLookup(null);
      return;
    }
    timer.current = setTimeout(async () => {
      setLookup({ key, status: "loading" });
      try {
        const res = await fetch(`/api/orders/${key}`);
        if (mine !== seq.current) return;
        if (res.status === 404) return setLookup({ key, status: "notfound" });
        if (!res.ok) return setLookup({ key, status: "error" });
        const data = (await res.json()) as OrderInfo;
        if (mine !== seq.current) return;
        setLookup({ key, status: "found", info: data });
        const only = data.items.length === 1 ? data.items[0] : undefined;
        if (only) applyItem(only, data.order);
        else setValues((v) => ({ ...v, orderItemProductId: "" }));
      } catch {
        if (mine === seq.current) setLookup({ key, status: "error" });
      }
    }, 300);
  }, []);

  // Warnings: the form differs from the loaded order. They never block submit.
  const warnings: Record<string, string> = {};
  if (info && info.order.status !== "completed") {
    warnings.orderId = `Zamówienie nie jest zrealizowane (status: ${ORDER_STATUS_LABELS[info.order.status]})`;
  }
  if (info && selectedItem) {
    if (values.purchaseDate && values.purchaseDate !== info.order.orderDate) {
      warnings.purchaseDate = `Data zakupu różni się od daty zamówienia (${info.order.orderDate})`;
    }
    if (values.category && values.category !== selectedItem.category) {
      const label = EQUIPMENT_CATEGORY_LABELS[selectedItem.category as keyof typeof EQUIPMENT_CATEGORY_LABELS] ?? selectedItem.category;
      warnings.category = `Kategoria różni się od produktu w zamówieniu (${label})`;
    }
    if (values.modelName.trim() && values.modelName.trim().toLowerCase() !== selectedItem.name.toLowerCase()) {
      warnings.modelName = `Model różni się od produktu w zamówieniu (${selectedItem.name})`;
    }
  }

  const applyEvent = (e: PipelineEvent, acc: { caseId: string | null; done: boolean; failed: boolean }) => {
    if (e.type === "case-created") {
      acc.caseId = e.caseId;
      setRunCaseId(e.caseId);
    } else if (e.type === "stage") {
      setStages((s) => ({ ...s, [e.stage]: e.status }));
    } else if (e.type === "done") {
      acc.done = true;
      acc.caseId = e.caseId;
      router.push(`/cases/${e.caseId}` as Route);
    } else {
      acc.failed = true;
      if (e.stage) setStages((s) => ({ ...s, [e.stage as keyof StageStates]: "failed" }));
      setRunError(e.message);
    }
  };

  const consume = async (res: Response, startedCaseId: string | null) => {
    const acc = { caseId: startedCaseId, done: false, failed: false };
    await readPipelineStream(res, (e) => applyEvent(e, acc));
    if (!acc.done && !acc.failed) setRunError("Analiza została przerwana");
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setTouched(new Set(FIELD_ORDER));
    setFormError(null);
    if (Object.keys(errors).length > 0) return;
    if (lookup?.status === "notfound" && lookup.key === values.orderId.trim()) return;

    const fd = new FormData();
    fd.append("type", values.type);
    if (values.orderId.trim()) fd.append("orderId", values.orderId.trim());
    if (values.orderItemProductId) fd.append("orderItemProductId", values.orderItemProductId);
    fd.append("category", values.category);
    fd.append("modelName", values.modelName);
    fd.append("purchaseDate", values.purchaseDate);
    fd.append("reasonCategory", values.reasonCategory);
    fd.append("description", values.description);
    if (photo) fd.append("photo", photo);

    setBusy(true);
    let res: Response;
    try {
      res = await fetch("/api/cases", { method: "POST", body: fd });
    } catch {
      setFormError("Brak połączenia z serwerem. Spróbuj ponownie.");
      setBusy(false);
      return;
    }
    if (!res.ok) {
      let body: { error?: { message?: string; fields?: { path: string; message: string }[] } } = {};
      try {
        body = await res.json();
      } catch {
        /* no body */
      }
      const message = body.error?.message ?? "Nie udało się zapisać sprawy";
      if (res.status === 400 && body.error?.fields?.length) {
        const mapped: Record<string, string> = {};
        for (const f of body.error.fields) mapped[f.path] = f.message;
        setServerErrors(mapped);
        setTouched(new Set(FIELD_ORDER));
      } else if (res.status === 413 || res.status === 415 || res.status === 422) {
        setServerErrors({ photo: message });
      } else {
        setFormError(message);
      }
      setBusy(false);
      return;
    }
    setStages(INITIAL_STAGES);
    setRunError(null);
    setRunCaseId(null);
    setPhase("running");
    try {
      await consume(res, null);
    } finally {
      setBusy(false);
    }
  };

  const onRetry = async () => {
    if (!runCaseId || busy) return;
    setBusy(true);
    setRunError(null);
    setStages(INITIAL_STAGES);
    try {
      const res = await fetch(`/api/cases/${runCaseId}/assessments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "retry" }),
      });
      if (!res.ok) {
        let message = "Nie udało się uruchomić analizy";
        try {
          message = ((await res.json()) as { error?: { message?: string } }).error?.message ?? message;
        } catch {
          /* no body */
        }
        setRunError(message);
        return;
      }
      await consume(res, runCaseId);
    } catch {
      setRunError("Brak połączenia z serwerem");
    } finally {
      setBusy(false);
    }
  };

  if (phase === "running") {
    return <PipelineProgress stages={stages} error={runError} caseId={runCaseId} retrying={busy} onRetry={onRetry} />;
  }

  const orderNotFound = lookup?.status === "notfound" && lookup.key === values.orderId.trim();
  const multi = info && info.items.length > 1;

  return (
    <form noValidate onSubmit={onSubmit} className="flex max-w-2xl flex-col gap-6">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-base font-semibold text-black">Typ sprawy</legend>
        <div className="inline-flex w-fit overflow-hidden rounded-full border border-brand-primary">
          {CASE_TYPES.map((t) => (
            <label key={t} className="cursor-pointer">
              <input
                type="radio"
                name="type"
                value={t}
                checked={values.type === t}
                onChange={() => set("type", t)}
                className="peer sr-only"
              />
              <span className="block px-6 py-2 font-semibold text-brand-primary transition-colors peer-checked:bg-brand-primary peer-checked:text-white peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50">
                {CASE_TYPE_LABELS[t]}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <Field id="orderId" label="Numer zamówienia" suffix=" (opcjonalnie)" error={shown("orderId")} warning={warnings.orderId}>
        {(p) => (
          <input
            {...p}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={values.orderId}
            onChange={(e) => {
              set("orderId", e.target.value);
              setLookup(null);
              seq.current++;
            }}
            onBlur={() => {
              touch("orderId");
              runLookup(values.orderId);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                runLookup(values.orderId);
              }
            }}
            className={controlClass}
          />
        )}
      </Field>
      {lookup?.status === "loading" && lookup.key === values.orderId.trim() && (
        <p className="text-sm text-muted-foreground">Szukam zamówienia…</p>
      )}
      {lookup?.status === "error" && lookup.key === values.orderId.trim() && (
        <p className="text-sm font-medium text-destructive">Nie udało się sprawdzić zamówienia. Spróbuj ponownie.</p>
      )}
      {info && <OrderSummary info={info} />}

      {multi && (
        <div className="flex flex-col gap-2">
          <p id="orderItem-label" className="text-base font-semibold text-black">
            Produkt z zamówienia
          </p>
          <div
            role="radiogroup"
            aria-labelledby="orderItem-label"
            aria-describedby={shown("orderItemProductId") ? "orderItem-error" : undefined}
            className="flex flex-col gap-2"
          >
            {info.items.map((item) => (
              <label key={item.productId} className="flex cursor-pointer items-center gap-3 rounded-lg border border-input px-3 py-2 has-checked:border-brand-primary has-checked:bg-surface-light">
                <input
                  type="radio"
                  name="orderItem"
                  value={item.productId}
                  checked={values.orderItemProductId === String(item.productId)}
                  onChange={() => {
                    applyItem(item, info.order);
                    touch("orderItemProductId");
                  }}
                  className="accent-[#800000]"
                />
                <span>
                  {item.name} · {EQUIPMENT_CATEGORY_LABELS[item.category as keyof typeof EQUIPMENT_CATEGORY_LABELS] ?? item.category}
                </span>
              </label>
            ))}
          </div>
          {(touched.has("orderItemProductId") || serverErrors.orderItemProductId) && !values.orderItemProductId && (
            <p id="orderItem-error" className="text-sm font-medium text-destructive">
              {serverErrors.orderItemProductId ?? "Wybierz produkt z zamówienia"}
            </p>
          )}
        </div>
      )}

      <Field id="category" label="Kategoria sprzętu" error={shown("category")} warning={warnings.category}>
        {(p) => (
          <select
            {...p}
            value={values.category}
            onChange={(e) => set("category", e.target.value)}
            onBlur={() => touch("category")}
            className={controlClass}
          >
            <option value="">Wybierz…</option>
            {EQUIPMENT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {EQUIPMENT_CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        )}
      </Field>

      <Field id="modelName" label="Model" error={shown("modelName")} warning={warnings.modelName}>
        {(p) => (
          <input
            {...p}
            type="text"
            value={values.modelName}
            onChange={(e) => set("modelName", e.target.value)}
            onBlur={() => touch("modelName")}
            className={controlClass}
          />
        )}
      </Field>

      <Field id="purchaseDate" label="Data zakupu" error={shown("purchaseDate")} warning={warnings.purchaseDate}>
        {(p) => (
          <input
            {...p}
            type="date"
            max={businessDate}
            value={values.purchaseDate}
            onChange={(e) => set("purchaseDate", e.target.value)}
            onBlur={() => touch("purchaseDate")}
            className={cn(controlClass, "w-fit")}
          />
        )}
      </Field>

      <Field id="reasonCategory" label="Kategoria przyczyny" error={shown("reasonCategory")}>
        {(p) => (
          <select
            {...p}
            value={values.reasonCategory}
            onChange={(e) => set("reasonCategory", e.target.value)}
            onBlur={() => touch("reasonCategory")}
            className={controlClass}
          >
            <option value="">Wybierz…</option>
            {REASON_CATEGORIES.map((r) => (
              <option key={r} value={r}>
                {REASON_CATEGORY_LABELS[r]}
              </option>
            ))}
          </select>
        )}
      </Field>

      <Field
        id="description"
        label="Opis przyczyny"
        suffix={values.type === "complaint" ? " (wymagane)" : " (opcjonalnie)"}
        error={shown("description")}
      >
        {(p) => (
          <>
            <textarea
              {...p}
              rows={4}
              maxLength={4000}
              value={values.description}
              onChange={(e) => set("description", e.target.value)}
              onBlur={() => touch("description")}
              className={cn(controlClass, "h-auto py-2")}
            />
            <p className="text-right text-xs text-muted-foreground">{values.description.length}/4000</p>
          </>
        )}
      </Field>

      <Field id="photo" label="Zdjęcie" error={shown("photo")}>
        {(p) => (
          <PhotoDropzone
            id={p.id}
            file={photo}
            error={shown("photo")}
            onChange={(f) => {
              setPhoto(f);
              touch("photo");
              setServerErrors((s) => {
                const rest = { ...s };
                delete rest.photo;
                return rest;
              });
            }}
          />
        )}
      </Field>

      {formError && (
        <FieldWarning>
          {formError}
        </FieldWarning>
      )}

      <div>
        <Button
          type="submit"
          disabled={busy || orderNotFound}
          className="h-10 rounded-full px-8 font-bold shadow-[0_4px_25px_rgba(128,0,0,0.3)]"
        >
          Analizuj sprawę
        </Button>
      </div>
    </form>
  );
}
