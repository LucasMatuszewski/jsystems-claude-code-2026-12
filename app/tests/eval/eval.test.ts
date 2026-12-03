// Evaluation runner (ADR-006 3.3): every line of eval/cases.jsonl goes through the real pipeline
// (real vision, Jev and agent calls, charged to the cost ledger), then the gates are computed.
// Subset runs: EVAL_ONLY=id1,id2 (the report then says it is a subset).
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseEvalCases, type EvalCase } from "../../eval/schema";
import { flushCostLedger, ledgerTotal, withCostLedger } from "@/server/cost-ledger";
import { parseConfig } from "@/server/config/parse";
import { getCaseDetail } from "@/server/db/read-queries";
import { createCaseWithPhoto } from "@/server/pipeline/create-case";
import { createPipelineDeps, type PipelineDeps } from "@/server/pipeline/deps";
import { runPipeline } from "@/server/pipeline/run";
import { createTestDb } from "../support/db-template";
import { aggregate, evaluateGates, gateFailureSummary } from "./lib/aggregate";
import { evaluateLine } from "./lib/evaluate";
import { renderJson, renderMarkdown } from "./lib/report";
import type { EvaluatedLine, JevJudgmentLite, RunResult } from "./lib/types";

const appRoot = path.resolve(__dirname, "..", "..");
const repoRoot = path.resolve(appRoot, "..");
const imagesDir = path.join(repoRoot, "assets", "example-images");

const allLines = parseEvalCases(fs.readFileSync(path.join(appRoot, "eval", "cases.jsonl"), "utf8"));
const only = (process.env.EVAL_ONLY ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const lines = only.length > 0 ? allLines.filter((l) => only.includes(l.id)) : allLines;
if (only.length > 0 && lines.length !== only.length) {
  throw new Error(`EVAL_ONLY wskazuje nieznane id: ${only.filter((id) => !allLines.some((l) => l.id === id)).join(", ")}`);
}

let db: ReturnType<typeof createTestDb>;
let uploads: string;
let deps: PipelineDeps;
let ledgerStart = 0;
const rows: EvaluatedLine[] = [];

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const optNum = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const sha256 = (file: string) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const stamp = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

async function runLine(line: EvalCase): Promise<RunResult> {
  const f = line.form;
  const bytes = fs.readFileSync(path.join(imagesDir, line.photo));
  const started = performance.now();
  const created = await createCaseWithPhoto(
    deps,
    {
      type: f.type,
      orderId: f.orderId ?? undefined,
      orderItemProductId: f.orderItemProductId ?? undefined,
      category: f.category,
      modelName: f.modelName,
      purchaseDate: f.purchaseDate,
      reasonCategory: f.reasonCategory,
      description: f.description,
    },
    bytes,
    { businessDate: line.business_date },
  );
  if (!created.ok) {
    return failedRun(line.id, `FORM_${created.body.error.code}`, performance.now() - started);
  }
  await runPipeline(deps, { caseId: created.caseId, assessmentId: created.assessmentId, mode: "initial" }, () => {});
  const latencyMs = performance.now() - started;

  const detail = getCaseDetail(deps.reader, created.caseId);
  const a = detail?.assessments.find((x) => x.id === detail.case.currentAssessmentId) ?? detail?.assessments.at(-1);
  if (!detail || !a) return failedRun(line.id, "NO_ASSESSMENT", latencyMs);

  const out = (a.stageOutputs ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const errCode = (out.error as { code?: string } | undefined)?.code;
  const failed = detail.case.status === "analysis_error" || a.status === "failed";
  const jevOk = out.jev !== undefined && out.jev.classified !== null && out.jev.classified !== undefined;
  const jev: JevJudgmentLite[] | null = jevOk
    ? a.jevJudgments.map((j) => ({ key: j.questionKey, value: j.value, status: j.status }))
    : null;
  const proposal = a.proposal as { decision?: RunResult["decision"] } | null;
  const reasons = Array.isArray(a.routingReasons) ? (a.routingReasons as { code?: string }[]).map((r) => String(r.code)) : [];

  return {
    id: line.id,
    analysisError: failed ? { code: errCode ?? "UNKNOWN" } : null,
    decision: failed ? null : (proposal?.decision ?? null),
    routing: failed ? "analysis_error" : (a.routingStatus ?? detail.case.status),
    reasonCodes: reasons,
    rules: a.ruleResults.map((r) => ({ code: r.ruleCode, result: r.resultCode, hardOutcome: r.hardOutcome })),
    jev,
    costUsd: num(out.image?.costUsd) + num(out.jev?.cost) + num(out.agent?.cost),
    latencyMs,
    stageLatencyMs: {
      image: optNum(out.image?.latencyMs),
      jev: optNum(out.jev?.latencyMs),
      agent: optNum(out.agent?.latencyMs),
    },
  };
}

function failedRun(id: string, code: string, latencyMs: number): RunResult {
  return {
    id,
    analysisError: { code },
    decision: null,
    routing: "analysis_error",
    reasonCodes: [],
    rules: [],
    jev: null,
    costUsd: 0,
    latencyMs,
    stageLatencyMs: {},
  };
}

beforeAll(() => {
  db = createTestDb();
  uploads = fs.mkdtempSync(path.join(os.tmpdir(), "eval-uploads-"));
  const cfg = parseConfig({ ...process.env, DATABASE_PATH: db.path, UPLOADS_DIR: uploads }, { appRoot });
  // COST_LEDGER_FILE is set by vitest.config.ts; the wrapper enforces the cost cap on real calls.
  deps = createPipelineDeps(cfg, { fetch: withCostLedger(globalThis.fetch.bind(globalThis) as typeof fetch) });
  ledgerStart = ledgerTotal(process.env.COST_LEDGER_FILE!);
});

describe.concurrent("ewaluacja: linie z eval/cases.jsonl", () => {
  for (const line of lines) {
    it.concurrent(line.id, async () => {
      let run: RunResult;
      try {
        run = await runLine(line);
      } catch (err) {
        run = failedRun(line.id, "RUNNER_EXCEPTION", 0);
        console.error(`[eval] ${line.id}: ${err instanceof Error ? err.message : String(err)}`);
      }
      const evaluation = evaluateLine(line, run);
      rows.push({ line, run, evaluation });

      // A failing line does not stop the others; only fixed lines and gated invariants fail their own test.
      if (line.expected.kind === "fixed") {
        expect(
          { decisionOk: evaluation.decisionOk, routingOk: evaluation.routingOk, actual: [run.decision, run.routing], error: run.analysisError?.code },
          `${line.id}: linia stała`,
        ).toMatchObject({ decisionOk: true, routingOk: true });
      }
      expect(evaluation.violations, `${line.id}: naruszone niezmienniki`).toEqual([]);
    });
  }
});

afterAll(async () => {
  try {
    if (rows.length === 0) return;
    await flushCostLedger();
    const ordered = [...rows].sort((a, b) => allLines.findIndex((l) => l.id === a.line.id) - allLines.findIndex((l) => l.id === b.line.id));
    const agg = aggregate(ordered);
    const gates = evaluateGates(agg);
    const cfg = deps.cfg;
    const snapshots = new Set<string>();
    // Jev snapshots from the stored assessments.
    const snapRows = deps.reader.prepare("SELECT DISTINCT jev_model_snapshot AS s FROM assessments WHERE jev_model_snapshot IS NOT NULL").all() as { s: string }[];
    for (const s of snapRows) snapshots.add(s.s);
    const input = {
      generatedAt: new Date().toISOString(),
      rows: ordered,
      aggregate: agg,
      gates,
      meta: {
        models: { vision: cfg.visionModel, agent: cfg.agentModel, jev: cfg.jevModel },
        jevSnapshots: [...snapshots],
        hashes: {
          thresholds: sha256(cfg.thresholdsPath),
          returnsPolicy: sha256(path.join(cfg.policiesDir, "returns-policy.md")),
          complaintsPolicy: sha256(path.join(cfg.policiesDir, "complaints-policy.md")),
        },
        ledgerTotalUsd: ledgerTotal(process.env.COST_LEDGER_FILE!) - ledgerStart,
        subsetIds: only.length > 0 ? only : null,
      },
    };
    const dir = path.join(appRoot, "eval", "reports");
    fs.mkdirSync(dir, { recursive: true });
    const base = path.join(dir, stamp(new Date()));
    fs.writeFileSync(`${base}.json`, renderJson(input));
    fs.writeFileSync(`${base}.md`, renderMarkdown(input));
    console.log(`[eval] raport: ${base}.md`);
    const summary = gateFailureSummary(gates);
    if (summary) throw new Error(summary);
  } finally {
    try {
      deps?.reader.close();
      deps?.repo.close();
      db?.cleanup();
      if (uploads) fs.rmSync(uploads, { recursive: true, force: true });
    } catch {
      /* temp files are cleaned by the OS */
    }
  }
});
