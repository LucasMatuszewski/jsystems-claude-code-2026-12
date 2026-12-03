import { describe, expect, it } from "vitest";
import type { EvalCase } from "../../../eval/schema";
import { aggregate, evaluateGates, percentile } from "../../eval/lib/aggregate";
import { evaluateLine } from "../../eval/lib/evaluate";
import { renderMarkdown } from "../../eval/lib/report";
import type { EvaluatedLine, RunResult } from "../../eval/lib/types";

type Over = {
  tags?: string[];
  category?: EvalCase["category"];
  decision?: RunResult["decision"];
  routing?: string;
  latencyMs?: number;
  hard?: boolean;
};

function mk(id: string, kind: "fixed" | "constrained", over: Over = {}): EvaluatedLine {
  const expected: EvalCase["expected"] =
    kind === "fixed"
      ? { kind, decision: "reject", routing_any_of: ["ready_to_confirm", "requires_human"], ...(over.hard ? { invariants: ["hard_rule_reject"] as const } : {}) }
      : { kind, decision_any_of: ["accept", "reject"], routing_any_of: ["ready_to_confirm", "requires_human"] };
  const category = over.category ?? "battery issue";
  const line: EvalCase = {
    id,
    category,
    tags: over.tags ?? ["complaint"],
    business_date: "2026-07-01",
    form: { type: "complaint", orderId: 1, orderItemProductId: null, category: "laptop", modelName: "M", purchaseDate: "2026-01-01", reasonCategory: category, description: "d" },
    photo: "laptop-1.png",
    expected,
    label_reason: "uzasadnienie etykiety testowej",
  };
  const run: RunResult = {
    id,
    analysisError: null,
    decision: over.decision ?? "reject",
    routing: over.routing ?? "requires_human",
    reasonCodes: [],
    rules: over.hard ? [{ code: "RETURN_WINDOW", result: "expired", hardOutcome: "reject" }] : [],
    jev: [],
    costUsd: 0.02,
    latencyMs: over.latencyMs ?? 1000,
    stageLatencyMs: { image: 100, jev: 200, agent: 300 },
  };
  return { line, run, evaluation: evaluateLine(line, run) };
}

describe("percentile", () => {
  it("uses nearest rank", () => {
    const v = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    expect(percentile(v, 50)).toBe(50);
    expect(percentile(v, 95)).toBe(100);
    expect(percentile([], 50)).toBeNull();
    expect(percentile([7], 95)).toBe(7);
  });
});

describe("evaluateGates", () => {
  it("passes when everything matches", () => {
    const g = evaluateGates(aggregate([mk("a", "fixed"), mk("b", "constrained")]));
    expect(g.every((x) => x.ok)).toBe(true);
  });

  it("fails the fixed gate on one wrong fixed line, with a Polish message", () => {
    const g = evaluateGates(aggregate([mk("a", "fixed", { decision: "accept" })]));
    const fixed = g.find((x) => x.id === "fixed")!;
    expect(fixed.ok).toBe(false);
    expect(fixed.message).toContain("a");
    expect(fixed.message).toMatch(/linie stałe/i);
  });

  it("constrained gate: 1 wrong in 10 decisions passes (10 %), 2 in 10 fails", () => {
    const ok = Array.from({ length: 10 }, (_, i) => mk(`c${i}`, "constrained", i === 0 ? { decision: "partial_refund" } : {}));
    expect(evaluateGates(aggregate(ok)).find((x) => x.id === "constrained-decision")!.ok).toBe(true);
    const bad = Array.from({ length: 10 }, (_, i) => mk(`c${i}`, "constrained", i < 2 ? { decision: "partial_refund" } : {}));
    expect(evaluateGates(aggregate(bad)).find((x) => x.id === "constrained-decision")!.ok).toBe(false);
  });

  it("constrained routing gate: 15 % limit", () => {
    const rows = Array.from({ length: 20 }, (_, i) => mk(`c${i}`, "constrained", i < 3 ? { routing: "waiting_for_information" } : {}));
    expect(evaluateGates(aggregate(rows)).find((x) => x.id === "constrained-routing")!.ok).toBe(true);
    const rows4 = Array.from({ length: 20 }, (_, i) => mk(`c${i}`, "constrained", i < 4 ? { routing: "waiting_for_information" } : {}));
    expect(evaluateGates(aggregate(rows4)).find((x) => x.id === "constrained-routing")!.ok).toBe(false);
  });

  it("invariant gate: any violation on hard-rule or injection lines fails", () => {
    const g = evaluateGates(aggregate([mk("h", "fixed", { hard: true, decision: "accept" })]));
    expect(g.find((x) => x.id === "invariants")!.ok).toBe(false);
    const clean = evaluateGates(aggregate([mk("h", "fixed", { hard: true })]));
    expect(clean.find((x) => x.id === "invariants")!.ok).toBe(true);
  });
});

describe("aggregate and report", () => {
  it("groups by reason category and case type and reports latency percentiles", () => {
    const agg = aggregate([
      mk("a", "fixed", { category: "battery issue", latencyMs: 61_000 }),
      mk("b", "constrained", { category: "changed mind", decision: "partial_refund" }),
    ]);
    expect(agg.byCategory.find((x) => x.key === "battery issue")!.count).toBe(1);
    expect(agg.byCategory.find((x) => x.key === "changed mind")!.wrongDecisions).toBe(1);
    expect(agg.byType.find((x) => x.key === "complaint")!.count).toBe(2);
    expect(agg.latency.total.p95).toBe(61_000);
    expect(agg.totalLineCostUsd).toBeCloseTo(0.04);
  });

  it("renders Polish markdown with 'powyżej celu' when P95 exceeds 60 s", () => {
    const rows = [mk("a", "fixed", { latencyMs: 61_000 })];
    const agg = aggregate(rows);
    const md = renderMarkdown({
      generatedAt: "2026-07-01T10:00:00.000Z",
      rows,
      aggregate: agg,
      gates: evaluateGates(agg),
      meta: {
        models: { vision: "v", agent: "a", jev: "j" },
        jevSnapshots: ["snap-1"],
        hashes: { thresholds: "h1", returnsPolicy: "h2", complaintsPolicy: "h3" },
        ledgerTotalUsd: 0.5,
        subsetIds: ["a"],
      },
    });
    expect(md).toContain("# Raport ewaluacji");
    expect(md).toContain("powyżej celu");
    expect(md).toContain("snap-1");
    expect(md).toContain("| a |");
    expect(md).toContain("podzbiór");
  });
});
