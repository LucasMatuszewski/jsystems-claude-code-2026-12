// Decision pipeline: image -> rules -> jev -> agent with per-stage persistence. ADR-000 D-02, ADR-002 §3.6/§5.
import fs from "node:fs";
import path from "node:path";
import { apiError, type ApiError } from "@/lib/schemas/api-error";
import type { CaseStatus, CaseType, PipelineStage, ReasonCategory } from "@/lib/schemas/enums";
import type { ImageDescription } from "@/lib/schemas/image-description";
import type { PipelineEvent } from "@/lib/schemas/pipeline-event";
import type { Proposal } from "@/lib/schemas/proposal";
import { uuidv7 } from "@/server/db/ids";
import {
  findProductsByName,
  getCaseDetail,
  getCustomerHistory,
  getOrderWithItems,
  getProduct,
  type CaseDetail,
  type OrderWithItems,
  type ProductRow,
} from "@/server/db/read-queries";
import { buildDossier } from "@/server/dossier";
import { askJev, buildState, JevError, questionKeysFor } from "@/server/jev/core";
import { proposalMessage, proposeWithCheck } from "@/server/llm/agent/proposal/core";
import { describeImage, type VisionContext } from "@/server/llm/vision/core";
import { policyExcerptFrom } from "@/server/policies/core";
import { classifyJev, route, type JevJudgment, type Violation } from "@/server/routing";
import { evaluateRules, type RulesOutput } from "@/server/rules";
import type { PipelineDeps } from "./deps";

export type PipelineMode = "initial" | "retry" | "reassess";
export type Emit = (e: PipelineEvent) => void;

export type AssessmentFailure = { ok: false; status: number; body: ApiError };
export type PreparedAssessment = { ok: true; caseId: string; assessmentId: string; mode: PipelineMode } | AssessmentFailure;

export const STALE_ANALYSING_MS = 3 * 60_000;
export const PROPOSAL_CHECK_NOTE =
  "_Uwaga systemu: propozycja nie przeszła automatycznej kontroli spójności – wymaga decyzji człowieka._";

const running = new Set<string>();

const failure = (status: number, code: string, message: string): AssessmentFailure => ({
  ok: false,
  status,
  body: apiError(code, message),
});

/** Proposal message for the chat. When the check still fails after regeneration a short system note is appended. */
export function buildProposalMessage(
  proposal: Proposal,
  check: { ok: boolean; regenerated: boolean },
  meta: { id: string; assessmentId: string; seq: number },
) {
  const msg = proposalMessage(proposal, meta);
  if (check.ok || !check.regenerated) return msg;
  return { ...msg, parts: [{ type: "text" as const, text: `${msg.parts[0].text.trimEnd()}\n\n${PROPOSAL_CHECK_NOTE}` }] as [{ type: "text"; text: string }] };
}

function textOfParts(parts: unknown): string {
  if (!Array.isArray(parts)) return "";
  return parts
    .map((p) => (p && typeof p === "object" && (p as { type?: unknown }).type === "text" ? String((p as { text?: unknown }).text ?? "") : ""))
    .join("")
    .trim();
}

/** User text sent after the last proposal message (untrusted, goes to vision and the dossier). */
export function addedInfoSince(messages: CaseDetail["messages"]): string | null {
  let last = -1;
  messages.forEach((m, i) => {
    if (m.role === "assistant" && (m.metadata as { kind?: string } | null)?.kind === "proposal") last = i;
  });
  const texts = messages
    .slice(last + 1)
    .filter((m) => m.role === "user")
    .map((m) => textOfParts(m.parts))
    .filter(Boolean);
  return texts.length > 0 ? texts.join("\n") : null;
}

/** Validates the request and, for reassess, creates the new assessment. Retry reuses the current one. */
export function prepareAssessment(deps: PipelineDeps, caseId: string, mode: "retry" | "reassess"): PreparedAssessment {
  const detail = getCaseDetail(deps.reader, caseId);
  if (!detail) return failure(404, "CASE_NOT_FOUND", "Nie znaleziono sprawy");
  const c = detail.case;
  if (c.status === "closed") return failure(409, "CASE_CLOSED", "Sprawa jest już zamknięta");
  const current = detail.assessments.find((a) => a.id === c.currentAssessmentId);

  if (mode === "retry") {
    const stale =
      c.status === "analysing" &&
      current !== undefined &&
      (deps.now?.() ?? new Date()).getTime() - new Date(current.startedAt).getTime() > STALE_ANALYSING_MS;
    if ((c.status !== "analysis_error" && !stale) || !current) {
      return failure(409, "RETRY_NOT_ALLOWED", "Ponowienie jest możliwe tylko po błędzie analizy");
    }
    if (running.has(current.id)) return failure(409, "ASSESSMENT_IN_PROGRESS", "Analiza jest w toku");
    deps.repo.resumeAssessment(current.id);
    return { ok: true, caseId, assessmentId: current.id, mode };
  }

  if (c.status === "analysing" || (current && running.has(current.id))) {
    return failure(409, "ASSESSMENT_IN_PROGRESS", "Analiza jest w toku");
  }
  const chatPhotos = detail.photos.filter((p) => p.source === "chat");
  const photo = chatPhotos[chatPhotos.length - 1] ?? detail.photos.find((p) => p.source === "form") ?? detail.photos[0];
  const info = addedInfoSince(detail.messages);
  const { assessmentId } = deps.repo.startAssessment(caseId, {
    trigger: "reassess",
    photoId: photo?.id ?? null,
    addedInfo: info ? { text: info } : null,
  });
  return { ok: true, caseId, assessmentId, mode };
}

type StoredStages = {
  image?: { description: ImageDescription; visionModel: string };
  jev?: { classified: JevJudgment[] | null };
  agent?: unknown;
};

function resolveProduct(deps: PipelineDeps, productId: number | null, modelName: string): ProductRow | null {
  if (productId !== null) return getProduct(deps.reader, productId);
  return findProductsByName(deps.reader, modelName)[0] ?? null;
}

/**
 * Runs (or resumes) one assessment. Every stage is persisted as soon as it finishes; Jev failure does not stop
 * the pipeline (PRD 4.8). Resolves with the final case status and never throws.
 */
export async function runPipeline(
  deps: PipelineDeps,
  input: { caseId: string; assessmentId: string; mode: PipelineMode },
  emit: Emit,
): Promise<CaseStatus> {
  const { caseId, assessmentId, mode } = input;
  const safeEmit: Emit = (e) => {
    try {
      emit(e);
    } catch {
      /* a broken consumer must not stop the pipeline */
    }
  };
  if (running.has(assessmentId)) return "analysing";
  running.add(assessmentId);
  let current: PipelineStage = "image";
  const fail = (stage: PipelineStage, code: string, message: string): CaseStatus => {
    deps.repo.failAssessment(assessmentId, stage, { code, message });
    safeEmit({ type: "stage", stage, status: "failed" });
    safeEmit({ type: "error", stage, code, message });
    return "analysis_error";
  };

  try {
    const detail = getCaseDetail(deps.reader, caseId);
    const assessment = detail?.assessments.find((a) => a.id === assessmentId);
    if (!detail || !assessment) {
      safeEmit({ type: "error", stage: null, code: "CASE_NOT_FOUND", message: "Nie znaleziono sprawy" });
      return "analysis_error";
    }
    const c = detail.case;
    const thresholds = deps.thresholds();
    const stored: StoredStages = mode === "retry" ? ((assessment.stageOutputs ?? {}) as StoredStages) : {};
    const addedInfo = (assessment.addedInfo as { text?: string } | null)?.text ?? null;
    const photo = detail.photos.find((p) => p.id === assessment.photoId) ?? detail.photos[0];
    const caseType: CaseType = c.type;
    const reason = c.reasonCategory as ReasonCategory;
    const product = resolveProduct(deps, c.productId, c.modelName);
    const productId = product?.id ?? null;
    const productName = product?.name ?? c.modelName;
    const loadJpeg = () => fs.readFileSync(path.join(deps.cfg.uploadsDir, photo!.modelPath));
    const descriptionUntrusted = addedInfo
      ? `${c.description}\n\nDodatkowe informacje podane po wstępnej analizie: ${addedInfo}`.trim()
      : c.description;

    // 1. image ---------------------------------------------------------------
    current = "image";
    safeEmit({ type: "stage", stage: "image", status: "running" });
    let image: ImageDescription;
    if (stored.image?.description) {
      image = stored.image.description;
    } else {
      try {
        if (!photo) throw new Error("Brak zdjęcia");
        const ctx: VisionContext = { caseType, reasonCategory: reason, descriptionUntrusted, productName, category: c.category };
        const res = await describeImage(deps.models, loadJpeg(), ctx);
        image = res.description;
        const out = { description: res.description, visionModel: res.modelId, costUsd: res.costUsd, latencyMs: res.latencyMs };
        deps.repo.saveStage(assessmentId, "image", out);
      } catch {
        return fail("image", "IMAGE_ANALYSIS_FAILED", "Analiza zdjęcia nie powiodła się");
      }
    }
    safeEmit({ type: "stage", stage: "image", status: "done" });

    // 2. rules (deterministic: always recomputed, also on retry) ---------------
    current = "rules";
    safeEmit({ type: "stage", stage: "rules", status: "running" });
    const order: OrderWithItems | null = c.orderId !== null ? getOrderWithItems(deps.reader, c.orderId) : null;
    const entry = caseType === "complaint" && productId !== null ? deps.kb.getKnownIssue(productId) : null;
    const rules: RulesOutput = evaluateRules({
      businessDate: c.businessDate,
      caseType,
      reasonCategory: reason,
      form: { purchaseDate: c.purchaseDateForm, category: c.category as never, modelName: c.modelName },
      productId,
      order: order
        ? {
            id: order.id,
            status: order.status as never,
            orderDate: order.orderDate,
            items: order.items.map((i) => ({ productId: i.productId, name: i.name, category: i.category })),
          }
        : null,
      knownIssue: entry
        ? { classification: entry.classification, cardFile: entry.cardFile, issueTextPl: entry.issueTextPl, batchWindow: entry.batchWindow }
        : null,
    });
    deps.repo.saveStage(assessmentId, "rules", {
      results: rules.results.map((r) => ({ ruleCode: r.code, resultCode: r.result, values: r.values, hardOutcome: r.hardOutcome })),
    });
    deps.repo.updateCaseFacts(caseId, {
      purchaseDateEffective: rules.purchaseDateEffective,
      purchaseDateSource: rules.purchaseDateSource,
      productId,
      orderVerified: order !== null,
    });
    safeEmit({ type: "stage", stage: "rules", status: "done" });

    // 3. jev -------------------------------------------------------------------
    current = "jev";
    safeEmit({ type: "stage", stage: "jev", status: "running" });
    const history = order ? getCustomerHistory(deps.reader, order.customerId) : { count: 0, items: [] };
    let classified: JevJudgment[] | null;
    if (stored.jev) {
      classified = stored.jev.classified ?? null;
      safeEmit({ type: "stage", stage: "jev", status: classified ? "done" : "failed" });
    } else {
      const state = buildState({
        caseType,
        reasonCategory: reason,
        descriptionUntrusted,
        product: { name: productName, category: c.category, hasCard: productId !== null && deps.kb.getCardForProduct(productId) !== null },
        rules,
        knownIssue: entry,
        image,
        history,
        policyExcerpt: policyExcerptFrom(deps.policies, caseType),
      });
      try {
        const res = await askJev(
          deps.cfg,
          { state, questionKeys: questionKeysFor(caseType), jpeg: loadJpeg(), sessionId: caseId },
          { fetch: deps.jevFetch },
        );
        classified = classifyJev(res.answers, thresholds);
        const out = {
          state: res.requestState,
          response: res.rawResponse,
          modelSnapshot: res.snapshot,
          cost: res.costUsd,
          latencyMs: res.latencyMs,
          judgments: classified.map((j) => ({
            questionKey: j.key,
            questionType: j.type,
            value: j.value,
            probability: j.probability,
            threshold: j.threshold,
            status: j.status,
          })),
          classified,
        };
        deps.repo.saveStage(assessmentId, "jev", out);
        safeEmit({ type: "stage", stage: "jev", status: "done" });
      } catch (err) {
        classified = null;
        const code = err instanceof JevError ? err.code : "JEV_UNAVAILABLE";
        const message = err instanceof JevError ? err.message : "Jev niedostępny";
        const out = {
          state,
          response: null,
          modelSnapshot: null,
          cost: null,
          latencyMs: null,
          judgments: [],
          classified: null,
          error: { code, message },
        };
        deps.repo.saveStage(assessmentId, "jev", out);
        safeEmit({ type: "stage", stage: "jev", status: "failed" });
      }
    }

    // 4. agent ------------------------------------------------------------------
    current = "agent";
    safeEmit({ type: "stage", stage: "agent", status: "running" });
    try {
      const pre = route({ caseType, reasonCategory: reason, rules, jev: classified, image });
      const dossier = buildDossier({
        caseType,
        reasonCategory: reason,
        // The added information has its own dossier field (added_information_untrusted).
        descriptionUntrusted: c.description,
        product: {
          id: productId,
          name: productName,
          category: product?.category ?? c.category,
          supplier: product?.supplier ?? null,
          hasCard: productId !== null && deps.kb.getCardForProduct(productId) !== null,
        },
        order: { id: order?.id ?? null, status: order?.status ?? null, verified: order !== null },
        rules,
        knownIssue: entry,
        jev: classified,
        routing: pre,
        image,
        history: {
          count: history.count,
          items: history.items.map((h) => ({
            date: h.date,
            product: h.productName,
            type: h.type,
            reasonCategory: h.reasonCategory,
            historicalDecision: h.historicalDecision,
          })),
        },
        addedInformation: addedInfo,
      });
      const res = await proposeWithCheck(deps.models, dossier, {
        policyMarkdown: caseType === "return" ? deps.policies.returns : deps.policies.complaints,
        cardMarkdown: productId !== null ? deps.kb.cardMarkdown(productId) : null,
        checkContext: {
          caseType,
          rules,
          jev: classified,
          historyDates: history.items.map((h) => h.date),
          knownIssueDates: [entry?.batchWindow?.from, entry?.batchWindow?.to].filter((x): x is string => typeof x === "string"),
        },
      });
      const violations: Violation[] = res.check.violations;
      const final = route({
        caseType,
        reasonCategory: reason,
        rules,
        jev: classified,
        image,
        proposal: res.proposal,
        proposalCheck: { violations, regenerated: res.check.regenerated },
      });
      const out = {
        proposal: res.proposal as unknown as Record<string, unknown>,
        model: res.modelId,
        cost: res.costUsd,
        dossier,
        latencyMs: res.latencyMs,
        calls: res.calls,
        check: res.check,
      };
      deps.repo.saveStage(assessmentId, "agent", out);
      // The case may have been closed by a human decision while the agent was working: no proposal after the decision.
      if (getCaseDetail(deps.reader, caseId)?.case.status !== "closed") {
        deps.repo.appendMessages(caseId, [
          buildProposalMessage(res.proposal, res.check, { id: `msg_${uuidv7()}`, assessmentId, seq: assessment.seq }),
        ]);
      }
      deps.repo.finishAssessment(assessmentId, { routingStatus: final.status, routingReasons: final.reasons, flags: final.flags });
      safeEmit({ type: "stage", stage: "agent", status: "done" });
      safeEmit({ type: "done", caseId, status: final.status });
      return final.status;
    } catch {
      return fail("agent", "AGENT_FAILED", "Agent nie przygotował propozycji");
    }
  } catch (err) {
    console.error("[pipeline] unexpected error:", err instanceof Error ? err.message : String(err));
    try {
      return fail(current, "PIPELINE_FAILED", "Analiza nie powiodła się");
    } catch {
      return "analysis_error";
    }
  } finally {
    running.delete(assessmentId);
  }
}
