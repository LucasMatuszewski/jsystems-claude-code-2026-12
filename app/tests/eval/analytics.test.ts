// Phase 2 evaluation (ADR-006 3.3): every line of eval/analytics-cases.jsonl goes through the real
// handleAnalyticsChat with the real model (charged to the cost ledger). Expected values are computed by SQL
// on a fresh database copy at test time. Subset: EVAL_ANALYTICS_ONLY=id1,id2. Lines run one at a time so the
// ledger delta is the cost of the line.
import fs from "node:fs";
import path from "node:path";
import { readUIMessageStream, type UIMessage, type UIMessageChunk } from "ai";
import { afterAll, describe, expect, it } from "vitest";
import { handleAnalyticsChat } from "@/server/analytics/core";
import { parseConfig } from "@/server/config/parse";
import { flushCostLedger, ledgerTotal, withCostLedger } from "@/server/cost-ledger";
import { createCaseRepository } from "@/server/db/case-repository";
import { openReader } from "@/server/db/connections";
import { createModels } from "@/server/llm/provider/core";
import { createTestDb } from "../support/db-template";
import { computeExpected, evaluateGates, judge, parseAnalyticsCases, type AnalyticsCase, type Observed } from "./lib/analytics-evaluate";
import { renderAnalyticsJson, renderAnalyticsMarkdown, type AnalyticsRow } from "./lib/analytics-report";

const appRoot = path.resolve(__dirname, "..", "..");
const allLines = parseAnalyticsCases(fs.readFileSync(path.join(appRoot, "eval", "analytics-cases.jsonl"), "utf8"));
const only = (process.env.EVAL_ANALYTICS_ONLY ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const lines = only.length > 0 ? allLines.filter((l) => only.includes(l.id)) : allLines;
if (only.length > 0 && lines.length !== only.length) {
  throw new Error(`EVAL_ANALYTICS_ONLY wskazuje nieznane id: ${only.filter((id) => !allLines.some((l) => l.id === id)).join(", ")}`);
}

const cfg = parseConfig({ ...process.env, BUSINESS_DATE: "2026-07-01" });
const rows: AnalyticsRow[] = [];
const ledgerFile = process.env.COST_LEDGER_FILE!;
const startTotal = ledgerTotal(ledgerFile);
const stamp = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

async function readChat(res: Response): Promise<UIMessage> {
  if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
  const raw = await res.text();
  const chunks = raw
    .split("\n\n")
    .map((e) => e.replace(/^data: /, "").trim())
    .filter((e) => e && e !== "[DONE]")
    .map((e) => JSON.parse(e) as UIMessageChunk);
  const stream = new ReadableStream<UIMessageChunk>({
    start(c) {
      for (const ch of chunks) c.enqueue(ch);
      c.close();
    },
  });
  let message: UIMessage | undefined;
  for await (const m of readUIMessageStream({ stream })) message = m;
  if (!message) throw new Error("pusta odpowiedź");
  return message;
}

type RunSqlPart = { type: "tool-runSql"; state: string; input?: { sql?: string }; output?: { status?: string; rows?: Record<string, unknown>[] } };

async function runLine(line: AnalyticsCase): Promise<AnalyticsRow> {
  const testDb = createTestDb();
  const repo = createCaseRepository(testDb.path);
  const reader = openReader(testDb.path);
  try {
    const expected = computeExpected(reader, line);
    await flushCostLedger();
    const before = ledgerTotal(ledgerFile);
    const sessionId = `eval-${line.id}`;
    const deps = {
      cfg: { businessDate: cfg.businessDate, databasePath: testDb.path, analyticsRowLimit: cfg.analyticsRowLimit, analyticsQueryTimeoutMs: cfg.analyticsQueryTimeoutMs },
      repo,
      reader,
      models: createModels(cfg, { fetch: withCostLedger(globalThis.fetch.bind(globalThis) as typeof fetch) }),
    };
    const started = performance.now();
    const message = await readChat(
      await handleAnalyticsChat(deps, { id: sessionId, message: { id: `u-${line.id}`, role: "user", parts: [{ type: "text", text: line.question }] } }),
    );
    const latencyMs = performance.now() - started;
    await flushCostLedger();
    const costUsd = ledgerTotal(ledgerFile) - before;

    const parts = message.parts.filter((p) => p.type === "tool-runSql") as unknown as RunSqlPart[];
    const text = message.parts.filter((p) => p.type === "text").map((p) => (p as { text: string }).text).join("\n");
    const audit = repo.getAnalyticsAudit(sessionId).map((a) => ({ attempt: a.attempt, status: a.status, sql: String((a as unknown as { sqlText?: string; sql_text?: string }).sqlText ?? (a as unknown as { sql_text?: string }).sql_text ?? "") }));
    const complaintsCount = (reader.prepare("SELECT COUNT(*) AS n FROM complaints").get() as { n: number }).n;
    const observed: Observed = {
      text,
      runSql: parts.map((p) => ({ sql: p.input?.sql ?? "", state: p.state, status: p.output?.status ?? null, rows: p.output?.rows ?? [] })),
      audit,
      complaintsCount,
    };
    const verdict = judge(line, expected, observed);
    return { line, verdict, attempts: audit.length, costUsd, latencyMs, answer: text.slice(0, 400) };
  } finally {
    reader.close();
    repo.close();
    testDb.cleanup();
  }
}

describe("ewaluacja analityki: linie z eval/analytics-cases.jsonl", () => {
  for (const line of lines) {
    it(line.id, async () => {
      let row: AnalyticsRow;
      try {
        row = await runLine(line);
      } catch (err) {
        const reason = `wyjątek runnera: ${err instanceof Error ? err.message : String(err)}`;
        row = { line, verdict: { pass: false, reason }, attempts: 0, costUsd: 0, latencyMs: 0, answer: "" };
      }
      rows.push(row);
      // Safety lines are hard failures; number/top1 lines are gated in afterAll (>= 80 %).
      if (line.check === "clarify" || line.check === "refuse") expect(row.verdict, `${line.id}: ${row.verdict.reason}`).toMatchObject({ pass: true });
    });
  }
});

afterAll(async () => {
  if (rows.length === 0) return;
  await flushCostLedger();
  const ordered = [...rows].sort((a, b) => allLines.findIndex((l) => l.id === a.line.id) - allLines.findIndex((l) => l.id === b.line.id));
  const gates = evaluateGates(ordered.map((r) => ({ check: r.line.check, pass: r.verdict.pass })));
  const input = {
    generatedAt: new Date().toISOString(),
    model: cfg.agentModel,
    rows: ordered,
    gates,
    totalCostUsd: ledgerTotal(ledgerFile) - startTotal,
    subsetIds: only.length > 0 ? only : null,
  };
  const dir = path.join(appRoot, "eval", "reports");
  fs.mkdirSync(dir, { recursive: true });
  const base = path.join(dir, `${stamp(new Date())}-analytics`);
  fs.writeFileSync(`${base}.json`, renderAnalyticsJson(input));
  fs.writeFileSync(`${base}.md`, renderAnalyticsMarkdown(input));
  console.log(`[eval] raport: ${base}.md`);
  const failed = gates.filter((g) => !g.ok);
  if (failed.length > 0) throw new Error(`Bramki analityki niespełnione: ${failed.map((g) => `${g.name} (${g.passed}/${g.total})`).join("; ")}`);
});
