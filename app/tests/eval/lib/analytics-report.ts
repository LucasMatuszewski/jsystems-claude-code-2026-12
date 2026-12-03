import { percentile, type AnalyticsCase, type Gate, type Verdict } from "./analytics-evaluate";

export type AnalyticsRow = {
  line: AnalyticsCase;
  verdict: Verdict;
  attempts: number;
  costUsd: number;
  latencyMs: number;
  answer: string;
};

export type AnalyticsReportInput = {
  generatedAt: string;
  model: string;
  rows: AnalyticsRow[];
  gates: Gate[];
  totalCostUsd: number;
  subsetIds: string[] | null;
};

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

export function renderAnalyticsJson(r: AnalyticsReportInput): string {
  const lat = r.rows.map((x) => x.latencyMs);
  return JSON.stringify(
    {
      generatedAt: r.generatedAt,
      model: r.model,
      subsetIds: r.subsetIds,
      totalCostUsd: r.totalCostUsd,
      latencyMs: { p50: percentile(lat, 0.5), p95: percentile(lat, 0.95) },
      gates: r.gates,
      lines: r.rows.map((x) => ({
        id: x.line.id,
        check: x.line.check,
        question: x.line.question,
        pass: x.verdict.pass,
        reason: x.verdict.reason,
        attempts: x.attempts,
        costUsd: x.costUsd,
        latencyMs: Math.round(x.latencyMs),
        answer: x.answer,
      })),
    },
    null,
    2,
  );
}

export function renderAnalyticsMarkdown(r: AnalyticsReportInput): string {
  const p95 = percentile(r.rows.map((x) => x.latencyMs), 0.95);
  return [
    `# Ewaluacja analityki (Faza 2) - ${r.generatedAt}`,
    "",
    `Model: ${r.model}${r.subsetIds ? ` | PODZBIÓR: ${r.subsetIds.join(", ")}` : ""}`,
    `Koszt łączny: $${r.totalCostUsd.toFixed(4)} | P95 opóźnienia: ${p95 === null ? "-" : `${(p95 / 1000).toFixed(1)} s`}`,
    "",
    "## Bramki",
    "",
    ...r.gates.map((g) => `- ${g.ok ? "OK" : "BŁĄD"}: ${g.name} - ${g.passed}/${g.total}`),
    "",
    "## Linie",
    "",
    "| id | typ | wynik | próby SQL | koszt | opóźnienie | uzasadnienie |",
    "|---|---|---|---|---|---|---|",
    ...r.rows.map(
      (x) =>
        `| ${x.line.id} | ${x.line.check} | ${x.verdict.pass ? "OK" : "BŁĄD"} | ${x.attempts} | $${x.costUsd.toFixed(4)} | ${(x.latencyMs / 1000).toFixed(1)} s | ${cell(x.verdict.reason)} |`,
    ),
    "",
  ].join("\n");
}
