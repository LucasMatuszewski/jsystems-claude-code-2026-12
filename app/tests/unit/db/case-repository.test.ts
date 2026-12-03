import { DatabaseSync } from "node:sqlite";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "../../support/db-template";
import { openReader } from "@/server/db/connections";
import { createCaseRepository, RepositoryError, type CaseRepository, type CreateCaseInput } from "@/server/db/case-repository";
import { getCaseDetail, getCaseList } from "@/server/db/read-queries";
import { uuidv7 } from "@/server/db/ids";

const input: CreateCaseInput = {
  type: "complaint",
  orderId: 27,
  orderVerified: true,
  productId: 7,
  category: "tablet",
  modelName: "Nexon Tab S8",
  purchaseDateForm: "2024-07-10",
  purchaseDateEffective: "2024-07-10",
  purchaseDateSource: "order",
  reasonCategory: "battery issue",
  description: "Bateria rozładowuje się po godzinie.",
  businessDate: "2026-07-01",
};

const photo = {
  id: "photo-1",
  source: "form" as const,
  originalPath: "c/orig.jpg",
  modelPath: "c/model.jpg",
  detectedFormat: "jpeg",
  originalBytes: 1000,
  modelBytes: 500,
  width: 800,
  height: 600,
};

let tmp: ReturnType<typeof createTestDb>;
let repo: CaseRepository;
let reader: DatabaseSync;

beforeEach(() => {
  tmp = createTestDb();
  repo = createCaseRepository(tmp.path);
  reader = openReader(tmp.path);
});
afterEach(() => {
  reader.close();
  repo.close();
  tmp.cleanup();
});
afterAll(() => undefined);

function newReadyCase(proposalDecision: "accept" | "reject" | "partial_refund" = "accept", routing = "ready_to_confirm") {
  const caseId = repo.createCase(input);
  const photoId = uuidv7();
  repo.addPhoto(caseId, { ...photo, id: photoId });
  const { assessmentId } = repo.startAssessment(caseId, { trigger: "initial", photoId });
  repo.saveStage(assessmentId, "image", { description: { usable: true }, visionModel: "vision/x" });
  repo.saveStage(assessmentId, "rules", {
    results: [
      { ruleCode: "ORDER_CHECK", resultCode: "completed", values: { status: "completed" }, hardOutcome: null },
      { ruleCode: "WARRANTY", resultCode: "valid", values: { months: 24 }, hardOutcome: null },
    ],
  });
  repo.saveStage(assessmentId, "jev", {
    state: { q: 1 },
    response: { raw: true },
    modelSnapshot: "typesafe/jev-1.14",
    cost: 0.01,
    latencyMs: 1200,
    judgments: [
      { questionKey: "signs_of_use", questionType: "noul", value: "no", probability: 0.9, threshold: 0.7, status: "confident" },
    ],
  });
  repo.saveStage(assessmentId, "agent", {
    proposal: { decision: proposalDecision, routing_suggestion: routing },
    model: "agent/x",
    cost: 0.05,
    dossier: { facts: [] },
  });
  repo.finishAssessment(assessmentId, { routingStatus: routing as never, routingReasons: [], flags: [] });
  return { caseId, assessmentId };
}

describe("uuidv7", () => {
  it("is a v7 UUID and time-ordered", () => {
    const a = uuidv7(1_700_000_000_000);
    const b = uuidv7(1_700_000_000_001);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a < b).toBe(true);
  });
});

describe("case lifecycle", () => {
  it("create -> stages -> finish -> confirm closes the case with the proposal and source ai", () => {
    const { caseId, assessmentId } = newReadyCase("partial_refund");
    const detail = getCaseDetail(reader, caseId)!;
    expect(detail.case).toMatchObject({ status: "ready_to_confirm", currentAssessmentId: assessmentId, orderVerified: true, orderId: 27 });
    expect(detail.assessments).toHaveLength(1);
    const a = detail.assessments[0]!;
    expect(a).toMatchObject({ seq: 1, status: "done", trigger: "initial", visionModel: "vision/x", agentModel: "agent/x", jevModelSnapshot: "typesafe/jev-1.14", jevCost: 0.01, jevLatencyMs: 1200, routingStatus: "ready_to_confirm" });
    expect(a.llmCost).toBeCloseTo(0.05);
    expect(a.imageDescription).toEqual({ usable: true });
    expect(a.dossier).toEqual({ facts: [] });
    expect(a.proposal).toMatchObject({ decision: "partial_refund" });
    expect(a.stageOutputs).toMatchObject({ image: { visionModel: "vision/x" }, rules: expect.anything(), jev: expect.anything(), agent: expect.anything() });
    expect(a.ruleResults.map((r) => r.ruleCode)).toEqual(["ORDER_CHECK", "WARRANTY"]);
    expect(a.ruleResults[1]!.values).toEqual({ months: 24 });
    expect(a.jevJudgments).toHaveLength(1);
    expect(a.jevJudgments[0]).toMatchObject({ questionKey: "signs_of_use", status: "confident", probability: 0.9 });

    const closed = repo.decide(caseId, { action: "confirm" });
    expect(closed).toMatchObject({ status: "closed", finalDecision: "partial_refund", decisionSource: "ai" });
    const d = getCaseDetail(reader, caseId)!;
    expect(d.decision).toMatchObject({ action: "confirm", proposedDecision: "partial_refund", finalDecision: "partial_refund", decisionSource: "ai", assessmentId });
    expect(d.case.decidedAt).toBeTruthy();
  });

  it("second decision fails with CASE_CLOSED", () => {
    const { caseId } = newReadyCase();
    repo.decide(caseId, { action: "confirm" });
    expect(() => repo.decide(caseId, { action: "confirm" })).toThrowError(expect.objectContaining({ code: "CASE_CLOSED" }));
    expect(() => repo.decide(caseId, { action: "override", decision: "reject", note: "wystarczająco długa notatka" })).toThrowError(
      expect.objectContaining({ code: "CASE_CLOSED" }),
    );
  });

  it("decide during analysis fails with CASE_ANALYSING and leaves the case analysing", () => {
    const caseId = repo.createCase(input);
    repo.startAssessment(caseId, { trigger: "initial", photoId: null });
    expect(() => repo.decide(caseId, { action: "override", decision: "reject", note: "wystarczająco długa notatka" })).toThrowError(
      expect.objectContaining({ code: "CASE_ANALYSING" }),
    );
    expect(getCaseDetail(reader, caseId)!.case.status).toBe("analysing");
  });

  it("a closed case stays closed when a late finishAssessment or failAssessment arrives", () => {
    const { caseId } = newReadyCase();
    const late1 = repo.startAssessment(caseId, { trigger: "reassess", photoId: null }).assessmentId;
    const late2 = repo.startAssessment(caseId, { trigger: "reassess", photoId: null }).assessmentId;
    const raw = new DatabaseSync(tmp.path);
    raw.prepare("UPDATE cases SET status = 'closed' WHERE id = ?").run(caseId); // closed by some other path while analysing
    raw.close();
    repo.finishAssessment(late1, { routingStatus: "requires_human" as never, routingReasons: [], flags: [] });
    expect(getCaseDetail(reader, caseId)!.case.status).toBe("closed");
    repo.failAssessment(late2, "agent", { code: "X", message: "y" });
    const d = getCaseDetail(reader, caseId)!;
    expect(d.case.status).toBe("closed");
    expect(d.assessments.find((x) => x.id === late1)!.status).toBe("done");
    expect(d.assessments.find((x) => x.id === late2)!.status).toBe("failed");
  });

  it("unknown case fails with CASE_NOT_FOUND", () => {
    expect(() => repo.decide("nope", { action: "confirm" })).toThrowError(expect.objectContaining({ code: "CASE_NOT_FOUND" }));
    expect(new RepositoryError("CASE_NOT_FOUND", "x")).toBeInstanceOf(Error);
  });

  it("confirm on requires_human fails with NOT_CONFIRMABLE and leaves the case open", () => {
    const { caseId } = newReadyCase("reject", "requires_human");
    expect(() => repo.decide(caseId, { action: "confirm" })).toThrowError(expect.objectContaining({ code: "NOT_CONFIRMABLE" }));
    expect(getCaseDetail(reader, caseId)!.case.status).toBe("requires_human");
  });

  it("override on requires_human records human decision with note", () => {
    const { caseId } = newReadyCase("reject", "requires_human");
    const row = repo.decide(caseId, { action: "override", decision: "accept", note: "  Klient dostarczył dowód zakupu.  " });
    expect(row).toMatchObject({ status: "closed", finalDecision: "accept", decisionSource: "human", overrideNote: "Klient dostarczył dowód zakupu." });
    expect(getCaseDetail(reader, caseId)!.decision).toMatchObject({ action: "override", proposedDecision: "reject", finalDecision: "accept", decisionSource: "human" });
  });

  it("override note shorter than 10 chars fails with NOTE_TOO_SHORT", () => {
    const { caseId } = newReadyCase();
    expect(() => repo.decide(caseId, { action: "override", decision: "reject", note: "123456789" })).toThrowError(expect.objectContaining({ code: "NOTE_TOO_SHORT" }));
    expect(() => repo.decide(caseId, { action: "override", decision: "reject", note: "   short   " })).toThrowError(expect.objectContaining({ code: "NOTE_TOO_SHORT" }));
    expect(getCaseDetail(reader, caseId)!.case.status).toBe("ready_to_confirm");
  });

  it("failAssessment marks the assessment failed and the case analysis_error; retry gets seq 2", () => {
    const caseId = repo.createCase(input);
    repo.addPhoto(caseId, photo);
    const first = repo.startAssessment(caseId, { trigger: "initial", photoId: photo.id });
    expect(first.seq).toBe(1);
    repo.failAssessment(first.assessmentId, "jev", { code: "JEV_TIMEOUT", message: "timeout" });
    let d = getCaseDetail(reader, caseId)!;
    expect(d.case.status).toBe("analysis_error");
    expect(d.assessments[0]).toMatchObject({ status: "failed", failedStage: "jev" });
    const second = repo.startAssessment(caseId, { trigger: "retry", photoId: photo.id });
    expect(second.seq).toBe(2);
    d = getCaseDetail(reader, caseId)!;
    expect(d.case).toMatchObject({ status: "analysing", currentAssessmentId: second.assessmentId });
    expect(d.assessments.map((a) => a.seq)).toEqual([1, 2]);
  });

  it("resumeAssessment reopens the failed assessment in place for a retry (D-02)", () => {
    const caseId = repo.createCase(input);
    repo.addPhoto(caseId, photo);
    const { assessmentId } = repo.startAssessment(caseId, { trigger: "initial", photoId: photo.id });
    repo.saveStage(assessmentId, "rules", { results: [{ ruleCode: "RETURN_WINDOW", resultCode: "within" }] });
    repo.failAssessment(assessmentId, "jev", { code: "JEV_TIMEOUT", message: "timeout" });
    repo.resumeAssessment(assessmentId);
    const d = getCaseDetail(reader, caseId)!;
    expect(d.case).toMatchObject({ status: "analysing", currentAssessmentId: assessmentId });
    expect(d.assessments).toHaveLength(1);
    expect(d.assessments[0]).toMatchObject({ id: assessmentId, status: "running", failedStage: null });
    expect(d.assessments[0]!.stageOutputs).not.toHaveProperty("error");
    expect(d.assessments[0]!.stageOutputs).toHaveProperty("rules");
  });

  it("resumeAssessment refuses an assessment that is not failed", () => {
    const { assessmentId } = newReadyCase();
    expect(() => repo.resumeAssessment(assessmentId)).toThrow();
  });

  it("saveStage replaces rule_results and jev_judgments on re-save and adds llm cost", () => {
    const { assessmentId, caseId } = newReadyCase();
    repo.saveStage(assessmentId, "rules", { results: [{ ruleCode: "RETURN_WINDOW", resultCode: "within" }] });
    repo.saveStage(assessmentId, "agent", { proposal: { decision: "accept" }, model: "agent/x", cost: 0.05, dossier: {} });
    const a = getCaseDetail(reader, caseId)!.assessments[0]!;
    expect(a.ruleResults.map((r) => r.ruleCode)).toEqual(["RETURN_WINDOW"]);
    expect(a.llmCost).toBeCloseTo(0.1);
  });

  it("startAssessment stores addedInfo for reassess", () => {
    const caseId = repo.createCase(input);
    repo.addPhoto(caseId, photo);
    const { assessmentId } = repo.startAssessment(caseId, { trigger: "reassess", photoId: photo.id, addedInfo: { text: "paragon" } });
    expect(getCaseDetail(reader, caseId)!.assessments[0]).toMatchObject({ id: assessmentId, trigger: "reassess", addedInfo: { text: "paragon" } });
  });

  it("updateCaseFacts patches the effective date, source, product and verification", () => {
    const caseId = repo.createCase({ ...input, orderId: null, orderVerified: false, productId: null });
    repo.updateCaseFacts(caseId, { purchaseDateEffective: "2024-07-09", purchaseDateSource: "form", productId: 33, orderVerified: true });
    expect(getCaseDetail(reader, caseId)!.case).toMatchObject({ purchaseDateEffective: "2024-07-09", purchaseDateSource: "form", productId: 33, orderVerified: true });
  });
});

describe("messages", () => {
  it("upsert by id keeps first-insert order and updates content", () => {
    const caseId = repo.createCase(input);
    repo.appendMessages(caseId, [
      { id: "m1", role: "assistant", parts: [{ type: "text", text: "a" }] },
      { id: "m2", role: "user", parts: [{ type: "text", text: "b" }], metadata: { k: 1 } },
    ]);
    repo.saveMessages(caseId, [
      { id: "m2", role: "user", parts: [{ type: "text", text: "b2" }] },
      { id: "m1", role: "assistant", parts: [{ type: "text", text: "a2" }] },
      { id: "m3", role: "assistant", parts: [] },
    ]);
    const msgs = getCaseDetail(reader, caseId)!.messages;
    expect(msgs.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
    expect(msgs[0]!.parts).toEqual([{ type: "text", text: "a2" }]);
    expect(msgs[1]!.parts).toEqual([{ type: "text", text: "b2" }]);
  });
});

describe("case list and detail", () => {
  it("sorts newest first, filters by status and type, shows proposed and final decisions", async () => {
    const a = newReadyCase("accept");
    await new Promise((r) => setTimeout(r, 5));
    const b = repo.createCase({ ...input, type: "return", orderId: null, productId: null, modelName: "Custom Phone" });
    await new Promise((r) => setTimeout(r, 5));
    const c = newReadyCase("reject", "requires_human");
    repo.decide(a.caseId, { action: "confirm" });

    const list = getCaseList(reader);
    expect(list.map((r) => r.id)).toEqual([c.caseId, b, a.caseId]);
    expect(list[0]).toMatchObject({ productName: "Nexon Tab S8", proposedDecision: "reject", finalDecision: null, status: "requires_human", type: "complaint" });
    expect(list[1]).toMatchObject({ productName: "Custom Phone", proposedDecision: null, type: "return", status: "analysing" });
    expect(list[2]).toMatchObject({ finalDecision: "accept", decisionSource: "ai", status: "closed" });
    expect(getCaseList(reader, { status: "closed" }).map((r) => r.id)).toEqual([a.caseId]);
    expect(getCaseList(reader, { type: "return" }).map((r) => r.id)).toEqual([b]);
    expect(getCaseList(reader, { status: "closed", type: "return" })).toEqual([]);
  });

  it("getCaseDetail returns null for an unknown id and the documented shape", () => {
    expect(getCaseDetail(reader, "missing")).toBeNull();
    const { caseId } = newReadyCase();
    const d = getCaseDetail(reader, caseId)!;
    expect(Object.keys(d).sort()).toEqual(["assessments", "case", "decision", "messages", "photos"]);
    expect(d.photos).toHaveLength(1);
    expect(d.photos[0]).toMatchObject({ source: "form", width: 800 });
    expect(d.decision).toBeNull();
  });
});
