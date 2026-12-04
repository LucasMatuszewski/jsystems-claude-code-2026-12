import { spawn } from "node:child_process";
import type { CaseRepository } from "@/server/db/case-repository";
import { checkStatic } from "./checks";
import { WORKER_SOURCE } from "./worker-source";

export { WORKER_SOURCE } from "./worker-source";
export { MAX_SQL_LENGTH, checkStatic } from "./checks";

/** Default cap on the serialized size of a result (JSON length of the rows). */
export const MAX_RESULT_BYTES = 200_000;
/** Text cells longer than this are cut and end with an ellipsis (must match the worker program). */
export const MAX_CELL_CHARS = 2000;

/** Why a result was cut: row limit, total size, or a single oversized text cell. */
export type SqlGuardTruncatedReason = "rows" | "bytes" | "cell";

/** Environment for the query process: no inherited Node flags and no secrets (the program needs none). */
export function childEnv(source: Record<string, string | undefined> = process.env): Record<string, string | undefined> {
  const env = { ...source };
  delete env.NODE_OPTIONS;
  delete env.OPENROUTER_API_KEY;
  return env;
}

export type SqlGuardReasonCode = "EMPTY" | "TOO_LONG" | "MULTIPLE_STATEMENTS" | "NOT_SELECT" | "AUTHORIZER_DENIED" | "SQL_ERROR" | "TIMEOUT";

/** One result row: column name to value. Column order is in `columns`. */
export type SqlGuardRow = Record<string, unknown>;

export type SqlGuardResult = {
  status: "ok" | "rejected" | "error" | "timeout";
  columns: string[];
  rows: SqlGuardRow[];
  truncated: boolean;
  truncatedReason?: SqlGuardTruncatedReason;
  rowCount: number;
  reasonCode?: SqlGuardReasonCode;
  error?: string;
  durationMs: number;
};

export type SqlGuardContext = { sessionId: string; attempt: number };
export type SqlGuardDeps = { dbPath: string; rowLimit: number; timeoutMs: number;
  /** Cap on the serialized result size; defaults to MAX_RESULT_BYTES. */
  maxResultBytes?: number;
  repo: Pick<CaseRepository, "appendAnalyticsAudit">;
  /** Test hook: receives the pid of the query process. */
  onSpawn?: (pid: number) => void;
};

type WorkerReply =
  | { ok: true; columns: string[]; rows: SqlGuardRow[]; truncated: boolean; truncatedReason?: SqlGuardTruncatedReason }
  | { ok: false; code: "MULTIPLE_STATEMENTS" | "AUTHORIZER_DENIED" | "SQL_ERROR"; message: string };

type Outcome = Omit<SqlGuardResult, "durationMs">;

const empty = { columns: [] as string[], rows: [] as SqlGuardRow[], truncated: false, rowCount: 0 };

/** Checks 4-6 in a child process that is killed on timeout (node:sqlite cannot interrupt a running step). */
function execute(sql: string, deps: SqlGuardDeps): Promise<Outcome> {
  return new Promise((resolve) => {
    let settled = false;
    let stderr = "";
    const child = spawn(process.execPath, ["-e", WORKER_SOURCE], { stdio: ["ignore", "ignore", "pipe", "ipc"], windowsHide: true, env: childEnv() as NodeJS.ProcessEnv });
    const finish = (outcome: Outcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      resolve(outcome);
    };
    const timer = setTimeout(
      () => finish({ status: "timeout", ...empty, reasonCode: "TIMEOUT", error: `Przekroczono limit czasu ${deps.timeoutMs} ms` }),
      deps.timeoutMs,
    );
    if (child.pid !== undefined) deps.onSpawn?.(child.pid);
    child.stderr?.on("data", (d: Buffer) => (stderr = (stderr + d.toString()).slice(-500)));
    child.on("message", (m: WorkerReply) => {
      if (m.ok) {
        finish({ status: "ok", columns: m.columns, rows: m.rows, truncated: m.truncated, ...(m.truncatedReason ? { truncatedReason: m.truncatedReason } : {}), rowCount: m.rows.length });
      } else if (m.code === "SQL_ERROR") {
        finish({ status: "error", ...empty, reasonCode: "SQL_ERROR", error: m.message });
      } else {
        finish({ status: "rejected", ...empty, reasonCode: m.code, error: m.message });
      }
    });
    child.on("error", (err) => finish({ status: "error", ...empty, reasonCode: "SQL_ERROR", error: err.message }));
    child.on("exit", () => finish({ status: "error", ...empty, reasonCode: "SQL_ERROR", error: stderr.trim() || "Proces zapytania zakończył się nieoczekiwanie" }));
    child.send({ dbPath: deps.dbPath, sql, rowLimit: deps.rowLimit, maxBytes: deps.maxResultBytes ?? MAX_RESULT_BYTES });
  });
}

/** Runs one model-generated statement through the guard (ADR-003 section 3.4). Never throws; always audits. */
export async function runSqlGuard(sql: string, ctx: SqlGuardContext, deps: SqlGuardDeps): Promise<SqlGuardResult> {
  const started = performance.now();
  let outcome: Outcome;
  try {
    const checked = checkStatic(sql);
    outcome = checked.ok
      ? await execute(checked.sql, deps)
      : { status: "rejected", ...empty, reasonCode: checked.reasonCode, error: checked.message };
  } catch (err) {
    outcome = { status: "error", ...empty, reasonCode: "SQL_ERROR", error: err instanceof Error ? err.message : String(err) };
  }
  const result: SqlGuardResult = { ...outcome, durationMs: Math.round(performance.now() - started) };
  try {
    deps.repo.appendAnalyticsAudit({
      sessionId: ctx.sessionId,
      attempt: ctx.attempt,
      sqlText: sql,
      status: result.status,
      reasonCode: result.reasonCode ?? null,
      errorMessage: result.error ?? null,
      rowCount: result.status === "ok" ? result.rowCount : null,
      truncated: result.truncated,
      durationMs: result.durationMs,
    });
  } catch (err) {
    // An audit failure must not break the caller, but it must not pass unnoticed either (no SQL values in the log).
    console.error("analytics audit write failed:", err instanceof Error ? err.message : String(err));
  }
  return result;
}

export const sqlGuard = { run: runSqlGuard };
