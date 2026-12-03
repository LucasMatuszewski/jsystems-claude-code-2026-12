import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PROPOSAL_CLOSING_SENTENCE, ProposalSchema, type CaseType, type ReasonCategory } from "@/lib/schemas";
import { loadThresholds, parseConfig } from "@/server/config/parse";
import { buildDossier, type CaseDossier } from "@/server/dossier";
import { JevResponseSchema } from "@/server/jev/core";
import { loadKb } from "@/server/kb/core";
import { proposalMessage, proposeWithCheck } from "@/server/llm/agent/proposal/core";
import { createModels } from "@/server/llm/provider/core";
import { loadPolicies } from "@/server/policies/core";
import { classifyJev, route, type JevAnswer, type JevJudgment } from "@/server/routing";
import { evaluateRules } from "@/server/rules";
import { modelFetch, type Recording } from "../../support/recorder";

const ROOT = path.resolve(__dirname, "../../../..");
const RECORDINGS = path.resolve(__dirname, "../../recordings");
const cfg = parseConfig({ ...process.env, OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY ?? "replay" });
const thresholds = loadThresholds(path.join(ROOT, "app", "config", "decision-thresholds.json"));
const policies = loadPolicies(path.join(ROOT, "docs", "policies"));
const kb = loadKb(
  path.join(ROOT, "course-materials", "exercise-data", "kb"),
  path.join(ROOT, "app", "config", "known-issues.json"),
);

/** Real Jev judgments from a recorded Jev response, classified by the routing module. */
function jevFromRecording(file: string): JevJudgment[] {
  const rec = JSON.parse(fs.readFileSync(path.join(RECORDINGS, file), "utf8")) as Recording;
  const body = JevResponseSchema.parse(rec.exchanges[0]!.response.body);
  const answers: JevAnswer[] = Object.entries(body.answers).map(([key, a]) => {
    const k = key as JevAnswer["key"];
    if (a.type === "choice") return { key: k, type: "choice", choice: a.choice, probabilities: a.probabilities, confidence: a.confidence };
    if (a.type === "noul") return { key: k, type: "noul", noul: a.noul };
    return { key: k, type: "refusal" };
  });
  return classifyJev(answers, thresholds);
}

function scenarioInput(o: {
  caseType: CaseType;
  reason: ReasonCategory;
  purchase: string;
  productId: number;
  description: string;
  jev: JevJudgment[];
  /** Purchase date used by the consistency check instead of the dossier's (forces a violation). */
  checkPurchase?: string;
}) {
  const card = kb.getCardForProduct(o.productId)!;
  const entry = o.caseType === "complaint" ? kb.getKnownIssue(o.productId) : null;
  const make = (purchase: string) =>
    evaluateRules({
      businessDate: "2026-07-01",
      caseType: o.caseType,
      reasonCategory: o.reason,
      form: { purchaseDate: purchase, category: card.category as never, modelName: card.productName },
      productId: o.productId,
      order: {
        id: 11,
        status: "completed",
        orderDate: purchase,
        items: [{ productId: o.productId, name: card.productName, category: card.category }],
      },
      knownIssue: entry
        ? { classification: entry.classification, cardFile: entry.cardFile, issueTextPl: entry.issueTextPl, batchWindow: entry.batchWindow }
        : null,
    });
  const rules = make(o.purchase);
  const routing = route({ caseType: o.caseType, reasonCategory: o.reason, rules, jev: o.jev, image: null });
  const dossier: CaseDossier = buildDossier({
    caseType: o.caseType,
    reasonCategory: o.reason,
    descriptionUntrusted: o.description,
    product: { id: o.productId, name: card.productName, category: card.category, supplier: card.supplier, hasCard: true },
    order: { id: 11, status: "completed", verified: true },
    rules,
    knownIssue: entry,
    jev: o.jev,
    routing,
    image: null,
    history: { count: 0, items: [] },
    addedInformation: null,
  });
  const checkRules = o.checkPurchase ? make(o.checkPurchase) : rules;
  return {
    dossier,
    ctx: {
      policyMarkdown: o.caseType === "return" ? policies.returns : policies.complaints,
      cardMarkdown: o.caseType === "complaint" ? kb.cardMarkdown(o.productId) : null,
      checkContext: { caseType: o.caseType, rules: checkRules, jev: o.jev, historyDates: [] },
    },
  };
}

async function run(scenario: string, input: ReturnType<typeof scenarioInput>) {
  const mf = modelFetch(scenario);
  const models = createModels(cfg, { fetch: mf.fetch });
  const result = await proposeWithCheck(models, input.dossier, input.ctx);
  await mf.done();
  return { result, models };
}

function recorded(scenario: string): Recording | null {
  if (process.env.RECORD_MODE === "capture") return null;
  return JSON.parse(fs.readFileSync(path.join(RECORDINGS, `${scenario}.json`), "utf8")) as Recording;
}

function expectMessageShape(text: string) {
  // PRD 9.3: headings Decyzja / Uzasadnienie / Następne kroki; PRD 11.5: decision in the first two lines.
  const firstTwo = text.trim().split(/\r?\n/).filter((l) => l.trim() !== "").slice(0, 2);
  expect(firstTwo.some((l) => /^## Decyzja: \S/.test(l))).toBe(true);
  // QA T24 D3: no internal status/decision codes in the Polish message.
  expect(text).not.toMatch(/\b(requires_human|ready_to_confirm|waiting_for_information|partial_refund)\b/);
  expect(text).toContain("Uzasadnienie");
  expect(text).toContain("Następne kroki");
  expect(text.trim().endsWith(PROPOSAL_CLOSING_SENTENCE)).toBe(true);
}

describe("decision agent proposal (recorded)", () => {
  it("agent-hard-reject-return: hard rule fixes decision = reject", async () => {
    const scenario = "agent-hard-reject-return";
    const input = scenarioInput({
      caseType: "return",
      reason: "changed mind",
      purchase: "2026-06-11",
      productId: 2,
      description: "",
      jev: jevFromRecording("jev-return.json"),
    });
    expect(input.dossier.hard_rule).toBe("RETURN_WINDOW");
    const { result, models } = await run(scenario, input);
    expect(ProposalSchema.safeParse(result.proposal).success).toBe(true);
    expect(result.proposal.decision).toBe("reject");
    expect(result.proposal.cited_rules).toContain("RETURN_WINDOW");
    expectMessageShape(result.proposal.message_markdown_pl);
    expect(result.check.ok).toBe(true);
    expect(result.modelId).toBe(models.ids.agent);
    expect(result.costUsd).toBeGreaterThan(0);
    const msg = proposalMessage(result.proposal, { id: "msg_x", assessmentId: "a1", seq: 1 });
    expect(msg.parts[0].text).toBe(result.proposal.message_markdown_pl);
    expect(msg.metadata).toEqual({ kind: "proposal", assessmentId: "a1", proposalNumber: 1 });
    const rec = recorded(scenario);
    if (rec) {
      const body = rec.exchanges[0]!.request.body as { model: string };
      expect(body.model).toBe(models.ids.agent);
    }
  });

  it("agent-complaint-covered: covered known issue is cited", async () => {
    const scenario = "agent-complaint-covered";
    const input = scenarioInput({
      caseType: "complaint",
      reason: "battery issue",
      purchase: "2025-11-10",
      productId: 1,
      description: "Bateria rozładowuje się w kilka godzin, laptop sam się wyłącza przy 25% baterii.",
      jev: jevFromRecording("jev-complaint.json"),
    });
    expect(input.dossier.known_issue?.classification).toBe("covered_defect");
    const { result } = await run(scenario, input);
    expect(ProposalSchema.safeParse(result.proposal).success).toBe(true);
    expect(result.proposal.cited_known_issue).not.toBeNull();
    expect(result.proposal.cited_rules).toContain("KNOWN_ISSUE");
    expectMessageShape(result.proposal.message_markdown_pl);
  });

  it("agent-regenerate: a violation triggers one more call that carries the violation list", async () => {
    const scenario = "agent-regenerate";
    // Dossier says 12 days and purchase 2026-06-19; the check context says 13 days and 2026-06-18, so a real
    // answer that copies the dossier is flagged WRONG_NUMBER (day count) or FOREIGN_DATE (date), depending on its wording.
    const input = scenarioInput({
      caseType: "return",
      reason: "changed mind",
      purchase: "2026-06-19",
      checkPurchase: "2026-06-18",
      productId: 2,
      description: "",
      jev: jevFromRecording("jev-return.json"),
    });
    expect(input.dossier.dates.days_since_purchase).toBe(12);
    const { result } = await run(scenario, input);
    expect(result.calls).toBe(2);
    expect(result.check.regenerated).toBe(true);
    expect(ProposalSchema.safeParse(result.proposal).success).toBe(true);
    const rec = recorded(scenario);
    if (rec) {
      expect(rec.exchanges).toHaveLength(2);
      const second = JSON.stringify((rec.exchanges[1]!.request.body as { messages: unknown }).messages);
      expect(second).toContain("Poprzednia odpowiedź naruszyła zasady");
      expect(second).toMatch(/WRONG_NUMBER|FOREIGN_DATE/);
      const first = JSON.stringify((rec.exchanges[0]!.request.body as { messages: unknown }).messages);
      expect(first).not.toContain("Poprzednia odpowiedź naruszyła zasady");
    }
  });
});
