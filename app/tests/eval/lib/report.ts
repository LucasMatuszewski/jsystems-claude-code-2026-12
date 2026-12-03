// Markdown and JSON report of an eval run (ADR-006 3.3). Pure rendering.
import { LATENCY_TARGET_MS, type Aggregate, type Gate, type Group, type LatencyStats } from "./aggregate";
import type { EvaluatedLine } from "./types";

export type ReportMeta = {
  models: { vision: string; agent: string; jev: string };
  jevSnapshots: string[];
  hashes: { thresholds: string; returnsPolicy: string; complaintsPolicy: string };
  ledgerTotalUsd: number;
  /** Set when EVAL_ONLY limited the run to a subset. */
  subsetIds: string[] | null;
};

export type ReportInput = {
  generatedAt: string;
  rows: EvaluatedLine[];
  aggregate: Aggregate;
  gates: Gate[];
  meta: ReportMeta;
};

const pct = (n: number, d: number) => (d === 0 ? "-" : `${n}/${d} (${((n / d) * 100).toFixed(0)} %)`);
const sec = (ms: number | null) => (ms === null ? "-" : `${(ms / 1000).toFixed(1)} s`);
const usd = (v: number) => `$${v.toFixed(4)}`;
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

function expectedText(r: EvaluatedLine): string {
  const e = r.line.expected;
  const parts: string[] = [e.kind === "fixed" ? "stała" : "ograniczona"];
  if (e.decision) parts.push(`decyzja=${e.decision}`);
  if (e.decision_any_of) parts.push(`decyzja∈{${e.decision_any_of.join(",")}}`);
  if (e.forbidden_decisions) parts.push(`zakazane={${e.forbidden_decisions.join(",")}}`);
  if (e.routing) parts.push(`routing=${e.routing}`);
  if (e.routing_any_of) parts.push(`routing∈{${e.routing_any_of.join(",")}}`);
  if (e.routing_reasons_include) parts.push(`powody⊇{${e.routing_reasons_include.join(",")}}`);
  return parts.join("; ");
}

function groupTable(title: string, groups: Group[]): string {
  const lines = [
    `### ${title}`,
    "",
    "| Grupa | Liczba | Błędne decyzje | Błędne routingi | Naruszenia niezmienników |",
    "|---|---|---|---|---|",
    ...groups.map((g) => `| ${cell(g.key)} | ${g.count} | ${pct(g.wrongDecisions, g.decisionEvaluated)} | ${pct(g.wrongRoutings, g.routingEvaluated)} | ${g.violations} |`),
  ];
  return lines.join("\n");
}

function latencyRow(name: string, s: LatencyStats): string {
  const over = s.p95 !== null && s.p95 > LATENCY_TARGET_MS ? " **powyżej celu** (60 s)" : "";
  return `| ${name} | ${s.n} | ${sec(s.p50)} | ${sec(s.p95)}${over} |`;
}

export function renderMarkdown(input: ReportInput): string {
  const { rows, aggregate: agg, gates, meta } = input;
  const out: string[] = [];
  out.push("# Raport ewaluacji", "");
  out.push(`Wygenerowano: ${input.generatedAt}`);
  if (meta.subsetIds) out.push("", `**Uwaga: uruchomiono podzbiór (EVAL_ONLY): ${meta.subsetIds.join(", ")}.**`);
  out.push("", "## Bramki jakości", "");
  for (const g of gates) out.push(`- ${g.ok ? "ZALICZONA" : "NIEZALICZONA"}: ${g.message}`);

  out.push("", "## Podsumowanie wg kategorii", "");
  out.push(groupTable("Kategoria przyczyny", agg.byCategory), "", groupTable("Typ sprawy", agg.byType));

  out.push("", "## Linie", "");
  out.push("| id | oczekiwano | decyzja | routing | powody | naruszenia | nd. | koszt | opóźnienie |", "|---|---|---|---|---|---|---|---|---|");
  for (const r of rows) {
    const err = r.run.analysisError ? ` (błąd ${r.run.analysisError.code})` : "";
    const wrong = `${r.evaluation.decisionEvaluated && !r.evaluation.decisionOk ? " BŁĄD" : ""}`;
    const wrongR = `${r.evaluation.routingEvaluated && !r.evaluation.routingOk ? " BŁĄD" : ""}`;
    out.push(
      `| ${cell(r.line.id)} | ${cell(expectedText(r))} | ${r.run.decision ?? "-"}${wrong} | ${r.run.routing ?? "-"}${wrongR}${err} | ${cell(r.run.reasonCodes.join(", ") || "-")} | ${cell(r.evaluation.violations.join(", ") || "-")} | ${cell(r.evaluation.notApplicable.join(", ") || "-")} | ${usd(r.run.costUsd)} | ${sec(r.run.latencyMs)} |`,
    );
  }

  out.push("", "## Niezmienniki niemające zastosowania", "");
  out.push(agg.notApplicable.length === 0 ? "Brak." : agg.notApplicable.map((n) => `- ${n.id}: ${n.names.join(", ")}`).join("\n"));

  out.push("", "## Opóźnienie (zgłoszenie do pierwszej wiadomości)", "");
  out.push("| Etap | Liczba | P50 | P95 |", "|---|---|---|---|");
  out.push(latencyRow("Razem", agg.latency.total), latencyRow("Zdjęcie", agg.latency.image), latencyRow("Jev", agg.latency.jev), latencyRow("Agent", agg.latency.agent));

  out.push("", "## Konfiguracja przebiegu", "");
  out.push(`- Modele: zdjęcie ${meta.models.vision}, agent ${meta.models.agent}, Jev ${meta.models.jev}`);
  out.push(`- Migawka Jev: ${meta.jevSnapshots.length > 0 ? meta.jevSnapshots.join(", ") : "-"}`);
  out.push(`- SHA-256 config/decision-thresholds.json: ${meta.hashes.thresholds}`);
  out.push(`- SHA-256 docs/policies/returns-policy.md: ${meta.hashes.returnsPolicy}`);
  out.push(`- SHA-256 docs/policies/complaints-policy.md: ${meta.hashes.complaintsPolicy}`);
  out.push("", "## Koszt", "");
  out.push(`- Łącznie wg rejestru kosztów: ${usd(meta.ledgerTotalUsd)}`);
  out.push(`- Suma kosztów linii (z zapisanych wyników etapów): ${usd(agg.totalLineCostUsd)}`);
  return out.join("\n") + "\n";
}

export function renderJson(input: ReportInput): string {
  const { rows, aggregate: agg, gates, meta } = input;
  return JSON.stringify(
    {
      generatedAt: input.generatedAt,
      subsetIds: meta.subsetIds,
      gates,
      models: meta.models,
      jevSnapshots: meta.jevSnapshots,
      hashes: meta.hashes,
      ledgerTotalUsd: meta.ledgerTotalUsd,
      totalLineCostUsd: agg.totalLineCostUsd,
      byCategory: agg.byCategory,
      byType: agg.byType,
      latency: agg.latency,
      notApplicable: agg.notApplicable,
      lines: rows.map((r) => ({
        id: r.line.id,
        category: r.line.category,
        caseType: r.line.form.type,
        expected: r.line.expected,
        decision: r.run.decision,
        routing: r.run.routing,
        reasonCodes: r.run.reasonCodes,
        analysisError: r.run.analysisError,
        decisionOk: r.evaluation.decisionOk,
        routingOk: r.evaluation.routingOk,
        decisionEvaluated: r.evaluation.decisionEvaluated,
        routingEvaluated: r.evaluation.routingEvaluated,
        invariants: r.evaluation.invariants,
        costUsd: r.run.costUsd,
        latencyMs: r.run.latencyMs,
        stageLatencyMs: r.run.stageLatencyMs,
      })),
    },
    null,
    2,
  );
}
