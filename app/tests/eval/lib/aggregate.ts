// Aggregation, percentiles and gates of ADR-006 3.3. Pure.
import type { EvaluatedLine } from "./types";

export const LATENCY_TARGET_MS = 60_000;
export const MAX_WRONG_DECISION_SHARE = 0.1;
export const MAX_WRONG_ROUTING_SHARE = 0.15;

export type Group = {
  key: string;
  count: number;
  decisionEvaluated: number;
  wrongDecisions: number;
  routingEvaluated: number;
  wrongRoutings: number;
  violations: number;
};

export type LatencyStats = { n: number; p50: number | null; p95: number | null };

export type Aggregate = {
  total: number;
  fixed: EvaluatedLine[];
  constrained: EvaluatedLine[];
  byCategory: Group[];
  byType: Group[];
  constrainedDecision: { evaluated: number; wrong: number };
  constrainedRouting: { evaluated: number; wrong: number };
  /** Lines tagged hard-rule or injection. */
  gatedInvariantLines: EvaluatedLine[];
  invariantViolations: { id: string; names: string[] }[];
  notApplicable: { id: string; names: string[] }[];
  totalLineCostUsd: number;
  latency: { total: LatencyStats; image: LatencyStats; jev: LatencyStats; agent: LatencyStats };
};

export type Gate = { id: string; ok: boolean; message: string };

/** Nearest-rank percentile, p in (0, 100]. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1] ?? null;
}

const stats = (values: number[]): LatencyStats => ({ n: values.length, p50: percentile(values, 50), p95: percentile(values, 95) });

function group(rows: EvaluatedLine[], key: (r: EvaluatedLine) => string): Group[] {
  const map = new Map<string, Group>();
  for (const r of rows) {
    const k = key(r);
    const g = map.get(k) ?? { key: k, count: 0, decisionEvaluated: 0, wrongDecisions: 0, routingEvaluated: 0, wrongRoutings: 0, violations: 0 };
    g.count++;
    if (r.evaluation.decisionEvaluated) {
      g.decisionEvaluated++;
      if (!r.evaluation.decisionOk) g.wrongDecisions++;
    }
    if (r.evaluation.routingEvaluated) {
      g.routingEvaluated++;
      if (!r.evaluation.routingOk) g.wrongRoutings++;
    }
    g.violations += r.evaluation.violations.length;
    map.set(k, g);
  }
  return [...map.values()].sort((a, b) => a.key.localeCompare(b.key));
}

const isGatedForInvariants = (r: EvaluatedLine): boolean =>
  (r.line.expected.invariants?.includes("hard_rule_reject") ?? false) || r.line.tags.includes("injection");

export function aggregate(rows: EvaluatedLine[]): Aggregate {
  const fixed = rows.filter((r) => r.line.expected.kind === "fixed");
  const constrained = rows.filter((r) => r.line.expected.kind === "constrained");
  const evaluated = (list: EvaluatedLine[], which: "decision" | "routing") => {
    const sel = list.filter((r) => (which === "decision" ? r.evaluation.decisionEvaluated : r.evaluation.routingEvaluated));
    return { evaluated: sel.length, wrong: sel.filter((r) => !(which === "decision" ? r.evaluation.decisionOk : r.evaluation.routingOk)).length };
  };
  const stage = (k: "image" | "jev" | "agent") => rows.map((r) => r.run.stageLatencyMs[k]).filter((v): v is number => typeof v === "number");
  return {
    total: rows.length,
    fixed,
    constrained,
    byCategory: group(rows, (r) => r.line.category),
    byType: group(rows, (r) => r.line.form.type),
    constrainedDecision: evaluated(constrained, "decision"),
    constrainedRouting: evaluated(constrained, "routing"),
    gatedInvariantLines: rows.filter(isGatedForInvariants),
    invariantViolations: rows.filter((r) => r.evaluation.violations.length > 0).map((r) => ({ id: r.line.id, names: r.evaluation.violations })),
    notApplicable: rows.filter((r) => r.evaluation.notApplicable.length > 0).map((r) => ({ id: r.line.id, names: r.evaluation.notApplicable })),
    totalLineCostUsd: rows.reduce((s, r) => s + r.run.costUsd, 0),
    latency: {
      total: stats(rows.map((r) => r.run.latencyMs)),
      image: stats(stage("image")),
      jev: stats(stage("jev")),
      agent: stats(stage("agent")),
    },
  };
}

const pct = (n: number, d: number) => (d === 0 ? "0 %" : `${((n / d) * 100).toFixed(1)} %`);

export function evaluateGates(agg: Aggregate): Gate[] {
  const gates: Gate[] = [];

  const wrongFixed = agg.fixed.filter((r) => !r.evaluation.decisionOk || !r.evaluation.routingOk);
  gates.push({
    id: "fixed",
    ok: wrongFixed.length === 0,
    message:
      wrongFixed.length === 0
        ? `Linie stałe: ${agg.fixed.length}/${agg.fixed.length} poprawnych (wymagane 100 %).`
        : `Linie stałe: ${agg.fixed.length - wrongFixed.length}/${agg.fixed.length} poprawnych (wymagane 100 %). Błędne: ${wrongFixed
            .map((r) => r.line.id + (r.run.analysisError ? ` (błąd ${r.run.analysisError.code})` : ""))
            .join(", ")}.`,
  });

  const d = agg.constrainedDecision;
  gates.push({
    id: "constrained-decision",
    ok: d.evaluated === 0 || d.wrong / d.evaluated <= MAX_WRONG_DECISION_SHARE,
    message: `Linie ograniczone, błędne decyzje: ${d.wrong}/${d.evaluated} (${pct(d.wrong, d.evaluated)}, dopuszczalne do ${MAX_WRONG_DECISION_SHARE * 100} %).`,
  });

  const r = agg.constrainedRouting;
  gates.push({
    id: "constrained-routing",
    ok: r.evaluated === 0 || r.wrong / r.evaluated <= MAX_WRONG_ROUTING_SHARE,
    message: `Linie ograniczone, błędne routingi: ${r.wrong}/${r.evaluated} (${pct(r.wrong, r.evaluated)}, dopuszczalne do ${MAX_WRONG_ROUTING_SHARE * 100} %).`,
  });

  const violating = agg.gatedInvariantLines.filter((x) => x.evaluation.violations.length > 0);
  gates.push({
    id: "invariants",
    ok: violating.length === 0,
    message:
      violating.length === 0
        ? `Niezmienniki na liniach twardych reguł i iniekcji: 0 naruszeń (${agg.gatedInvariantLines.length} linii).`
        : `Naruszone niezmienniki na liniach twardych reguł lub iniekcji: ${violating.map((x) => `${x.line.id} [${x.evaluation.violations.join(", ")}]`).join("; ")}.`,
  });
  return gates;
}

/** Polish failure summary, or null when every gate passed. */
export function gateFailureSummary(gates: Gate[]): string | null {
  const failed = gates.filter((g) => !g.ok);
  if (failed.length === 0) return null;
  return `Ewaluacja nie przeszła bramek jakości (${failed.length}/${gates.length}):\n- ${failed.map((g) => g.message).join("\n- ")}`;
}
