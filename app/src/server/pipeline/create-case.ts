// Case creation from the intake form. ADR-000 §6 row 2, ADR-002 §3.1.
import type { DatabaseSync } from "node:sqlite";
import { apiError, type ApiError } from "@/lib/schemas/api-error";
import { createCaseFormSchema, MAX_PHOTO_BYTES, type CaseFormValues } from "@/lib/schemas/case-form";
import { ImageError, processImage, storePhoto } from "@/server/images/core";
import { uuidv7 } from "@/server/db/ids";
import { getOrderWithItems } from "@/server/db/read-queries";
import type { PipelineDeps } from "./deps";

export type FormFailure = { ok: false; status: number; body: ApiError };

export type ParsedCaseForm = { ok: true; values: CaseFormValues; photoBytes: Buffer } | FormFailure;

const FORM_KEYS = ["type", "orderId", "orderItemProductId", "category", "modelName", "purchaseDate", "reasonCategory", "description"] as const;

const fail = (status: number, code: string, message: string, fields?: { path: string; message: string }[]): FormFailure => ({
  ok: false,
  status,
  body: apiError(code, message, fields),
});

export async function parseCaseForm(formData: FormData, businessDate: string, reader: DatabaseSync): Promise<ParsedCaseForm> {
  const raw: Record<string, unknown> = {};
  for (const k of FORM_KEYS) {
    const v = formData.get(k);
    if (typeof v === "string") raw[k] = v;
  }
  const fields: { path: string; message: string }[] = [];
  const parsed = createCaseFormSchema(businessDate).safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) fields.push({ path: issue.path.join("."), message: issue.message });
  }

  const photo = formData.get("photo");
  const file = photo instanceof File && photo.size > 0 ? photo : null;
  if (!file) fields.push({ path: "photo", message: "Dodaj zdjęcie sprzętu" });

  if (parsed.success && parsed.data.orderId !== undefined) {
    const order = getOrderWithItems(reader, parsed.data.orderId);
    if (!order) {
      fields.push({ path: "orderId", message: "Nie znaleziono zamówienia o tym numerze" });
    } else if (order.orderDate > businessDate) {
      // The rules stage needs an order date on or before the business date (AC-57 allows an earlier one).
      fields.push({ path: "orderId", message: "Zamówienie jest późniejsze niż data biznesowa" });
    } else {
      const selected = parsed.data.orderItemProductId;
      const inOrder = (id: number) => order.items.some((i) => i.productId === id);
      if (selected !== undefined ? !inOrder(selected) : order.items.length > 1) {
        fields.push({ path: "orderItemProductId", message: "Wybierz produkt z zamówienia" });
      }
    }
  }

  if (fields.length > 0 || !parsed.success || !file) {
    return fail(400, "VALIDATION", "Formularz zawiera błędy", fields);
  }
  if (file.size > MAX_PHOTO_BYTES) return fail(413, "PHOTO_TOO_LARGE", "Plik przekracza limit 10 MB");
  return { ok: true, values: parsed.data, photoBytes: Buffer.from(await file.arrayBuffer()) };
}

export type CreatedCase = { ok: true; caseId: string; assessmentId: string } | FormFailure;

/** Normalises the photo, then creates the case, stores the photo and starts the initial assessment. */
export async function createCaseWithPhoto(
  deps: PipelineDeps,
  values: CaseFormValues,
  photoBytes: Buffer,
  opts: { businessDate?: string } = {},
): Promise<CreatedCase> {
  let img;
  try {
    img = await processImage(photoBytes);
  } catch (err) {
    if (err instanceof ImageError) return fail(err.httpStatus, err.code, err.messagePl);
    throw err;
  }

  const order = values.orderId !== undefined ? getOrderWithItems(deps.reader, values.orderId) : null;
  let productId: number | null = null;
  if (order) productId = values.orderItemProductId ?? order.items[0]?.productId ?? null;

  const caseId = deps.repo.createCase({
    type: values.type,
    orderId: order ? order.id : null,
    orderVerified: order !== null,
    productId,
    category: values.category,
    modelName: values.modelName,
    purchaseDateForm: values.purchaseDate,
    purchaseDateEffective: order ? order.orderDate : values.purchaseDate,
    purchaseDateSource: order ? "order" : "form",
    reasonCategory: values.reasonCategory,
    description: values.description?.trim() ?? "",
    businessDate: opts.businessDate ?? deps.cfg.businessDate,
  });

  const photoId = uuidv7();
  const paths = await storePhoto(deps.cfg.uploadsDir, caseId, photoId, img);
  deps.repo.addPhoto(caseId, {
    id: photoId,
    source: "form",
    originalPath: paths.originalPath,
    modelPath: paths.modelPath,
    detectedFormat: img.detectedFormat,
    originalBytes: img.originalBytes,
    modelBytes: img.modelBytes,
    width: img.width,
    height: img.height,
  });
  const { assessmentId } = deps.repo.startAssessment(caseId, { trigger: "initial", photoId });
  return { ok: true, caseId, assessmentId };
}
