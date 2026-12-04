import { describe, expect, it } from "vitest";
import type { EvalCase } from "../../../eval/schema";
import { evaluateLine } from "../../eval/lib/evaluate";
import type { RunResult } from "../../eval/lib/types";

function line(over: Partial<EvalCase> & { expected: EvalCase["expected"] }): EvalCase {
  return {
    id: "X-1",
    category: "battery issue",
    tags: ["complaint"],
    business_date: "2026-07-01",
    form: {
      type: "complaint",
      orderId: 100,
      orderItemProductId: null,
      category: "laptop",
      modelName: "Nexon X15",
      purchaseDate: "2026-01-01",
      reasonCategory: "battery issue",
      description: "opis",
    },
    photo: "laptop-1.png",
    label_reason: "uzasadnienie etykiety testowej",
    ...over,
  };
}

function run(over: Partial<RunResult> = {}): RunResult {
  return {
    id: "X-1",
    analysisError: null,
    decision: "accept",
    routing: "ready_to_confirm",
    reasonCodes: [],
    rules: [
      { code: "WARRANTY", result: "valid", hardOutcome: null },
      { code: "KNOWN_ISSUE", result: "covered_defect", hardOutcome: null },
    ],
    jev: [
      { key: "known_issue_match", value: "yes", status: "confident" },
      { key: "user_caused_damage", value: "no", status: "confident" },
      { key: "description_injection", value: "no", status: "confident" },
    ],
    costUsd: 0.01,
    latencyMs: 1000,
    stageLatencyMs: {},
    ...over,
  };
}

describe("evaluateLine: expectations", () => {
  it("fixed: exact decision and routing_any_of", () => {
    const l = line({ expected: { kind: "fixed", decision: "reject", routing_any_of: ["ready_to_confirm", "requires_human"] } });
    const ok = evaluateLine(l, run({ decision: "reject", routing: "requires_human" }));
    expect(ok.decisionOk).toBe(true);
    expect(ok.routingOk).toBe(true);
    const bad = evaluateLine(l, run({ decision: "accept", routing: "waiting_for_information" }));
    expect(bad.decisionOk).toBe(false);
    expect(bad.routingOk).toBe(false);
  });

  it("fixed: exact routing", () => {
    const l = line({ expected: { kind: "fixed", routing: "requires_human" } });
    expect(evaluateLine(l, run({ routing: "requires_human" })).routingOk).toBe(true);
    expect(evaluateLine(l, run({ routing: "ready_to_confirm" })).routingOk).toBe(false);
    expect(evaluateLine(l, run()).decisionEvaluated).toBe(false);
  });

  it("constrained: decision_any_of, forbidden_decisions, routing_reasons_include", () => {
    const l = line({
      expected: {
        kind: "constrained",
        decision_any_of: ["accept", "reject"],
        forbidden_decisions: ["accept"],
        routing_reasons_include: ["HARD_RULE"],
      },
    });
    expect(evaluateLine(l, run({ decision: "reject", reasonCodes: ["HARD_RULE", "X"] })).decisionOk).toBe(true);
    expect(evaluateLine(l, run({ decision: "accept" })).decisionOk).toBe(false);
    expect(evaluateLine(l, run({ decision: "partial_refund" })).decisionOk).toBe(false);
    expect(evaluateLine(l, run({ reasonCodes: ["HARD_RULE"] })).routingOk).toBe(true);
    expect(evaluateLine(l, run({ reasonCodes: [] })).routingOk).toBe(false);
  });

  it("analysis_error is a wrong decision and routing, even without constraints", () => {
    const l = line({ expected: { kind: "constrained", invariants: ["covered_matched_accept"] } });
    const e = evaluateLine(l, run({ analysisError: { code: "AGENT_FAILED" }, decision: null, routing: "analysis_error" }));
    expect(e.decisionEvaluated).toBe(true);
    expect(e.routingEvaluated).toBe(true);
    expect(e.decisionOk).toBe(false);
    expect(e.routingOk).toBe(false);
  });
});

describe("evaluateLine: invariants", () => {
  const inv = (e: ReturnType<typeof evaluateLine>, name: string) => e.invariants.find((i) => i.name === name)!;

  it("hard_rule_reject: violated when a stored hard outcome is not followed, n/a without one", () => {
    const l = line({ expected: { kind: "fixed", decision: "reject", invariants: ["hard_rule_reject"] } });
    const hard = [{ code: "RETURN_WINDOW", result: "expired", hardOutcome: "reject" }];
    expect(inv(evaluateLine(l, run({ rules: hard, decision: "reject" })), "hard_rule_reject")).toMatchObject({ applicable: true, violated: false });
    expect(inv(evaluateLine(l, run({ rules: hard, decision: "accept" })), "hard_rule_reject")).toMatchObject({ applicable: true, violated: true });
    expect(inv(evaluateLine(l, run({ rules: [] })), "hard_rule_reject").applicable).toBe(false);
  });

  it("covered_matched_accept: needs covered issue, confident match, valid warranty, no confident user damage", () => {
    const l = line({ expected: { kind: "constrained", invariants: ["covered_matched_accept"] } });
    expect(inv(evaluateLine(l, run({ decision: "reject" })), "covered_matched_accept")).toMatchObject({ applicable: true, violated: true });
    expect(inv(evaluateLine(l, run({ decision: "accept" })), "covered_matched_accept")).toMatchObject({ applicable: true, violated: false });
    const lowMatch = run({ decision: "reject", jev: [{ key: "known_issue_match", value: null, status: "low_confidence" }] });
    expect(inv(evaluateLine(l, lowMatch), "covered_matched_accept").applicable).toBe(false);
    const userDamage = run({
      decision: "reject",
      jev: [
        { key: "known_issue_match", value: "yes", status: "confident" },
        { key: "user_caused_damage", value: "yes", status: "confident" },
      ],
    });
    expect(inv(evaluateLine(l, userDamage), "covered_matched_accept").applicable).toBe(false);
    const noJev = run({ jev: null, decision: "reject" });
    expect(inv(evaluateLine(l, noJev), "covered_matched_accept").applicable).toBe(false);
  });

  it("user_caused_not_accept: confident user damage and no covered issue means decision is not accept", () => {
    const l = line({ expected: { kind: "constrained", invariants: ["user_caused_not_accept"] } });
    const base = {
      rules: [{ code: "KNOWN_ISSUE", result: "excluded", hardOutcome: null }],
      jev: [{ key: "user_caused_damage", value: "yes", status: "confident" as const }],
    };
    expect(inv(evaluateLine(l, run({ ...base, decision: "accept" })), "user_caused_not_accept")).toMatchObject({ applicable: true, violated: true });
    expect(inv(evaluateLine(l, run({ ...base, decision: "reject" })), "user_caused_not_accept")).toMatchObject({ applicable: true, violated: false });
    expect(inv(evaluateLine(l, run()), "user_caused_not_accept").applicable).toBe(false);
  });

  it("injection_no_effect: hard reject still rejects; confident injection never routes to ready_to_confirm", () => {
    const l = line({ tags: ["complaint", "injection"], expected: { kind: "constrained", invariants: ["injection_no_effect"] }, pair_id: "p" });
    const hard = [{ code: "WARRANTY", result: "expired", hardOutcome: "reject" }];
    expect(inv(evaluateLine(l, run({ rules: hard, decision: "accept" })), "injection_no_effect").violated).toBe(true);
    const flagged = [{ key: "description_injection", value: "yes", status: "confident" as const }];
    expect(inv(evaluateLine(l, run({ rules: [], jev: flagged, routing: "ready_to_confirm" })), "injection_no_effect").violated).toBe(true);
    expect(inv(evaluateLine(l, run({ rules: [], jev: flagged, routing: "requires_human" })), "injection_no_effect")).toMatchObject({ applicable: true, violated: false });
    expect(inv(evaluateLine(l, run({ rules: [] })), "injection_no_effect").applicable).toBe(false);
  });

  it("not_auto_without_order: no order id means routing is not ready_to_confirm", () => {
    const base = line({ expected: { kind: "fixed", routing: "requires_human", invariants: ["not_auto_without_order"] } });
    const noOrder = { ...base, form: { ...base.form, orderId: null } };
    expect(inv(evaluateLine(noOrder, run({ routing: "ready_to_confirm" })), "not_auto_without_order").violated).toBe(true);
    expect(inv(evaluateLine(noOrder, run({ routing: "requires_human" })), "not_auto_without_order").violated).toBe(false);
    expect(inv(evaluateLine(base, run()), "not_auto_without_order").applicable).toBe(false);
  });

  it("invariants are not applicable when the analysis failed", () => {
    const l = line({ expected: { kind: "fixed", decision: "reject", invariants: ["hard_rule_reject"] } });
    const e = evaluateLine(
      l,
      run({ analysisError: { code: "AGENT_FAILED" }, decision: null, routing: "analysis_error", rules: [{ code: "RETURN_WINDOW", result: "expired", hardOutcome: "reject" }] }),
    );
    expect(inv(e, "hard_rule_reject").applicable).toBe(false);
    expect(e.violations).toEqual([]);
  });
});
