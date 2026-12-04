// Request handlers behind the thin route files, so tests can call them in-process with a real Request.
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { apiError } from "@/lib/schemas/api-error";
import { CaseStatusSchema, CaseTypeSchema } from "@/lib/schemas/enums";
import { getCaseDetail, getCaseList, getCustomerHistory, getOrderWithItems } from "@/server/db/read-queries";
import { createCaseWithPhoto, parseCaseForm } from "./create-case";
import type { PipelineDeps } from "./deps";
import { prepareAssessment, runPipeline } from "./run";
import { ndjsonResponse } from "./stream";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function handleCreateCase(deps: PipelineDeps, req: Request): Promise<Response> {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json(apiError("BAD_FORM", "Nieprawidłowy formularz"), 400);
  }
  const parsed = await parseCaseForm(form, deps.cfg.businessDate, deps.reader);
  if (!parsed.ok) return json(parsed.body, parsed.status);
  const created = await createCaseWithPhoto(deps, parsed.values, parsed.photoBytes);
  if (!created.ok) return json(created.body, created.status);
  return ndjsonResponse(async (emit) => {
    emit({ type: "case-created", caseId: created.caseId });
    await runPipeline(deps, { caseId: created.caseId, assessmentId: created.assessmentId, mode: "initial" }, emit);
  });
}

const AssessmentBody = z.object({ mode: z.enum(["retry", "reassess"]) });

export async function handleAssessment(deps: PipelineDeps, caseId: string, req: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(apiError("BAD_JSON", "Nieprawidłowe żądanie"), 400);
  }
  const parsed = AssessmentBody.safeParse(body);
  if (!parsed.success) return json(apiError("VALIDATION", "Nieprawidłowy tryb analizy"), 400);
  const prepared = prepareAssessment(deps, caseId, parsed.data.mode);
  if (!prepared.ok) return json(prepared.body, prepared.status);
  return ndjsonResponse(async (emit) => {
    await runPipeline(deps, { caseId, assessmentId: prepared.assessmentId, mode: prepared.mode }, emit);
  });
}

export function handleGetOrder(deps: PipelineDeps, rawId: string): Response {
  if (!/^[1-9]\d{0,14}$/.test(rawId)) return json(apiError("INVALID_ORDER_ID", "Numer zamówienia musi być dodatnią liczbą całkowitą"), 400);
  const order = getOrderWithItems(deps.reader, Number(rawId));
  if (!order) return json(apiError("ORDER_NOT_FOUND", "Nie znaleziono zamówienia o tym numerze"), 404);
  const history = getCustomerHistory(deps.reader, order.customerId, 5);
  return json({
    order: { id: order.id, status: order.status, orderDate: order.orderDate, customerId: order.customerId },
    items: order.items.map((i) => ({ productId: i.productId, name: i.name, category: i.category, quantity: i.quantity })),
    history: {
      count: history.count,
      recent: history.items.map((h) => ({ date: h.date, productName: h.productName, type: h.type, reasonCategory: h.reasonCategory })),
    },
  });
}

export function handleListCases(deps: PipelineDeps, url: URL): Response {
  const status = url.searchParams.get("status");
  const type = url.searchParams.get("type");
  const filters: Parameters<typeof getCaseList>[1] = {};
  if (status) {
    const s = CaseStatusSchema.safeParse(status);
    if (!s.success) return json(apiError("INVALID_FILTER", "Nieprawidłowy filtr statusu"), 400);
    filters.status = s.data;
  }
  if (type) {
    const t = CaseTypeSchema.safeParse(type);
    if (!t.success) return json(apiError("INVALID_FILTER", "Nieprawidłowy filtr typu"), 400);
    filters.type = t.data;
  }
  return json({ cases: getCaseList(deps.reader, filters) });
}

const photoUrl = (caseId: string, photoId: string, variant: "original" | "model") =>
  `/api/cases/${caseId}/photos/${photoId}?variant=${variant}`;

export function handleGetCase(deps: PipelineDeps, caseId: string): Response {
  const detail = getCaseDetail(deps.reader, caseId);
  if (!detail) return json(apiError("CASE_NOT_FOUND", "Nie znaleziono sprawy"), 404);
  const photos = detail.photos.map((p) => {
    const { originalPath: _o, modelPath: _m, ...rest } = p;
    void _o;
    void _m;
    return { ...rest, urls: { original: photoUrl(caseId, p.id, "original"), model: photoUrl(caseId, p.id, "model") } };
  });
  return json({ ...detail, photos });
}

const ORIGINAL_TYPES: Record<string, string> = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

export function handlePhoto(deps: PipelineDeps, caseId: string, photoId: string, variant: string | null): Response {
  const detail = getCaseDetail(deps.reader, caseId);
  const photo = detail?.photos.find((p) => p.id === photoId);
  if (!detail || !photo) return json(apiError("PHOTO_NOT_FOUND", "Nie znaleziono zdjęcia"), 404);
  const original = variant === "original";
  const rel = original ? photo.originalPath : photo.modelPath;
  const root = path.resolve(deps.cfg.uploadsDir);
  const file = path.resolve(root, rel);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) {
    return json(apiError("PHOTO_NOT_FOUND", "Nie znaleziono zdjęcia"), 404);
  }
  const type = original ? (ORIGINAL_TYPES[photo.detectedFormat] ?? "application/octet-stream") : "image/jpeg";
  return new Response(new Uint8Array(fs.readFileSync(file)), {
    headers: { "Content-Type": type, "Cache-Control": "private, max-age=3600" },
  });
}
