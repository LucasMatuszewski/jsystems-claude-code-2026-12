import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCaseRepository, type CaseRepository } from "@/server/db/case-repository";
import { handleDecision } from "@/app/api/cases/[id]/decision/handler";
import { createTestDb } from "../../support/db-template";

const UNKNOWN_CASE_ID = "00000000-0000-7000-8000-000000000000";

let testDb: { path: string; cleanup(): void };
let repo: CaseRepository;

beforeEach(() => {
  testDb = createTestDb();
  repo = createCaseRepository(testDb.path);
});

afterEach(() => {
  repo.close();
  testDb.cleanup();
});

/** Creates a case with one finished assessment whose agent proposal is `proposedDecision`. */
function createAssessedCase(
  routingStatus: "ready_to_confirm" | "requires_human",
  proposedDecision: "accept" | "reject" | "partial_refund" = "accept",
): string {
  const caseId = repo.createCase({
    type: "complaint",
    orderId: null,
    orderVerified: false,
    productId: null,
    category: "headphones",
    modelName: "Test Model",
    purchaseDateForm: "2026-06-01",
    purchaseDateEffective: "2026-06-01",
    purchaseDateSource: "form",
    reasonCategory: "battery issue",
    description: "Synthetic test case",
    businessDate: "2026-07-01",
  });
  const { assessmentId } = repo.startAssessment(caseId, { trigger: "initial", photoId: null });
  repo.saveStage(assessmentId, "agent", {
    proposal: { decision: proposedDecision, rationale: "synthetic" },
    model: "test-model",
    cost: 0,
    dossier: {},
  });
  repo.finishAssessment(assessmentId, { routingStatus, routingReasons: [], flags: [] });
  return caseId;
}

describe("handleDecision", () => {
  it("confirm on ready_to_confirm closes the case with the AI proposal", async () => {
    const caseId = createAssessedCase("ready_to_confirm", "accept");

    const res = await handleDecision(repo, caseId, { action: "confirm" });

    expect(res.status).toBe(200);
    const json = res.json as { case: { status: string; finalDecision: string; decisionSource: string } };
    expect(json.case.status).toBe("closed");
    expect(json.case.finalDecision).toBe("accept");
    expect(json.case.decisionSource).toBe("ai");
  });

  it("confirm on requires_human returns 409 NOT_CONFIRMABLE", async () => {
    const caseId = createAssessedCase("requires_human", "accept");

    const res = await handleDecision(repo, caseId, { action: "confirm" });

    expect(res.status).toBe(409);
    expect(res.json).toMatchObject({ error: { code: "NOT_CONFIRMABLE" } });
  });

  it("override with a 9-character note returns 422", async () => {
    const caseId = createAssessedCase("requires_human", "accept");

    const res = await handleDecision(repo, caseId, { action: "override", decision: "reject", note: "123456789" });

    expect(res.status).toBe(422);
    expect(res.json).toMatchObject({ error: { code: "VALIDATION" } });
  });

  it("override with a 10-character note closes the case as human decision and stores the note", async () => {
    const caseId = createAssessedCase("requires_human", "accept");
    const note = "Klient ma zdjęcie";

    const res = await handleDecision(repo, caseId, { action: "override", decision: "reject", note });

    expect(res.status).toBe(200);
    const json = res.json as {
      case: { status: string; finalDecision: string; decisionSource: string; overrideNote: string };
    };
    expect(json.case.status).toBe("closed");
    expect(json.case.finalDecision).toBe("reject");
    expect(json.case.decisionSource).toBe("human");
    expect(json.case.overrideNote).toBe(note);
  });

  it("a second action on a closed case returns 409 CASE_CLOSED", async () => {
    const caseId = createAssessedCase("ready_to_confirm", "accept");
    await handleDecision(repo, caseId, { action: "confirm" });

    const res = await handleDecision(repo, caseId, { action: "confirm" });

    expect(res.status).toBe(409);
    expect(res.json).toMatchObject({ error: { code: "CASE_CLOSED" } });
  });

  it("a decision while the case is analysing returns 409 CASE_ANALYSING", async () => {
    const caseId = createAssessedCase("requires_human", "accept");
    repo.startAssessment(caseId, { trigger: "reassess", photoId: null });

    const res = await handleDecision(repo, caseId, { action: "override", decision: "reject", note: "wystarczająco długa notatka" });

    expect(res.status).toBe(409);
    expect(res.json).toMatchObject({ error: { code: "CASE_ANALYSING", message: "Trwa analiza sprawy – poczekaj na wynik" } });
  });

  it("unknown case id returns 404", async () => {
    const res = await handleDecision(repo, UNKNOWN_CASE_ID, { action: "confirm" });

    expect(res.status).toBe(404);
    expect(res.json).toMatchObject({ error: { code: "CASE_NOT_FOUND" } });
  });

  it("unknown action returns 422", async () => {
    const caseId = createAssessedCase("ready_to_confirm", "accept");

    const res = await handleDecision(repo, caseId, { action: "delete" });

    expect(res.status).toBe(422);
    expect(res.json).toMatchObject({ error: { code: "VALIDATION" } });
  });
});
