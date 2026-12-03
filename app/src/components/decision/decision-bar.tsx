"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { decisionLabelFor } from "@/lib/labels";
import type { ApiError } from "@/lib/schemas/api-error";
import { DECISIONS, type CaseStatus, type CaseType, type Decision } from "@/lib/schemas/enums";
import { decisionLabel } from "./format";

const MIN_NOTE = 10;

async function postDecision(caseId: string, body: object): Promise<string | null> {
  try {
    const res = await fetch(`/api/cases/${caseId}/decision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return null;
    const json = (await res.json().catch(() => null)) as ApiError | null;
    return json?.error.fields?.[0]?.message ?? json?.error.message ?? "Nie udało się zapisać decyzji";
  } catch {
    return "Brak połączenia z serwerem";
  }
}

export function DecisionBar({
  caseId,
  caseType,
  status,
  proposedDecision,
}: {
  caseId: string;
  caseType: CaseType;
  status: CaseStatus;
  proposedDecision: Decision | null;
}) {
  const router = useRouter();
  const [overriding, setOverriding] = useState(false);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canConfirm = status === "ready_to_confirm" && proposedDecision !== null;
  const noteLength = note.trim().length;

  async function submit(body: object, success: string) {
    setBusy(true);
    setError(null);
    const message = await postDecision(caseId, body);
    setBusy(false);
    if (message) {
      setError(message);
      return;
    }
    toast.success(success);
    router.refresh();
  }

  return (
    <section aria-label="Decyzja" className="flex flex-col gap-3 rounded-xl border bg-white p-4">
      <div>
        <h2 className="text-sm font-semibold text-muted-foreground">Proponowana decyzja</h2>
        <p className="text-lg font-bold text-brand-primary">{proposedDecision ? decisionLabel(caseType, proposedDecision) : "Brak propozycji"}</p>
      </div>

      {!overriding ? (
        <div className="flex flex-wrap gap-2">
          {canConfirm ? (
            <Button
              className="h-10 rounded-full px-6 font-bold shadow-[0_4px_25px_rgba(128,0,0,0.3)]"
              disabled={busy}
              onClick={() => submit({ action: "confirm" }, "Decyzja zatwierdzona")}
            >
              {busy ? <Spinner /> : null}
              Zatwierdź
            </Button>
          ) : null}
          <Button variant="outline" className="h-10 rounded-full px-6 font-bold" onClick={() => setOverriding(true)}>
            Zmień decyzję
          </Button>
        </div>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!decision) {
              setError("Wybierz decyzję");
              return;
            }
            if (noteLength < MIN_NOTE) {
              setError("Notatka musi mieć co najmniej 10 znaków");
              return;
            }
            void submit({ action: "override", decision, note: note.trim() }, "Decyzja zapisana");
          }}
        >
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Nowa decyzja</legend>
            {DECISIONS.map((d) => (
              <label key={d} className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="decision"
                  value={d}
                  checked={decision === d}
                  onChange={() => setDecision(d)}
                  className="size-4 accent-[#800000]"
                />
                {decisionLabelFor(caseType, d)}
              </label>
            ))}
          </fieldset>
          <div className="flex flex-col gap-1">
            <label htmlFor="override-note" className="text-sm font-medium">
              Notatka (wymagana)
            </label>
            <Textarea
              id="override-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              placeholder="Uzasadnij zmianę decyzji"
            />
            <p className={noteLength >= MIN_NOTE ? "text-xs text-success" : "text-xs text-muted-foreground"}>
              {noteLength} / {MIN_NOTE} znaków minimum
            </p>
          </div>
          <div className="flex gap-2">
            <Button type="submit" className="h-10 rounded-full px-6 font-bold" disabled={busy}>
              {busy ? <Spinner /> : null}
              Zapisz decyzję
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="h-10 rounded-full px-4"
              onClick={() => {
                setOverriding(false);
                setError(null);
              }}
            >
              Anuluj
            </Button>
          </div>
        </form>
      )}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
