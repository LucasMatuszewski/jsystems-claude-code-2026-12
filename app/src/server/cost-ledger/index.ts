// Cost ledger for real model calls (ADR-006 §3.2). Plain TS, no `server-only`: used by the app
// server (via COST_LEDGER_FILE, set only in test runs) and by tests/scripts.
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export type LedgerKind = "llm" | "jev";

export interface LedgerEntry {
  at: string;
  kind: LedgerKind;
  url: string;
  model: string;
  costUsd: number;
  costUnknown?: true;
}

export interface Ledger {
  runId: string;
  capUsd: number;
  createdAt: string;
  entries: LedgerEntry[];
}

export interface CostResult {
  costUsd: number;
  model: string;
  costUnknown?: true;
}

export function createLedger(file: string, capUsd: number, runId: string = randomUUID()): Ledger {
  const ledger: Ledger = { runId, capUsd, createdAt: new Date().toISOString(), entries: [] };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(ledger, null, 2));
  return ledger;
}

export function readLedger(file: string): Ledger {
  return JSON.parse(fs.readFileSync(file, "utf8")) as Ledger;
}

export function ledgerTotal(file: string): number {
  return readLedger(file).entries.reduce((sum, e) => sum + e.costUsd, 0);
}

function isJevUrl(url: string): boolean {
  return /\/decisions(\/|\?|$)/.test(url);
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function costFromObject(url: string, obj: unknown): { cost?: number; model?: string } {
  if (!obj || typeof obj !== "object") return {};
  const o = obj as { model?: unknown; usage?: Record<string, unknown> };
  const model = typeof o.model === "string" ? o.model : undefined;
  const usage = o.usage;
  if (!usage || typeof usage !== "object") return { model };
  // BYOK (seen on Jev and on real chat completions): usage.cost is 0, the real price is upstream.
  if (usage.is_byok === true) {
    const details = usage.cost_details as Record<string, unknown> | undefined;
    return { model, cost: num(details?.upstream_inference_cost) };
  }
  return { model, cost: num(usage.cost) };
}

/** Cost of one response: OpenRouter chat JSON or SSE text, or Jev Decisions JSON. */
export function costFromResponse(url: string, bodyText: string): CostResult {
  let cost: number | undefined;
  let model = "";
  try {
    const r = costFromObject(url, JSON.parse(bodyText));
    cost = r.cost;
    model = r.model ?? "";
  } catch {
    for (const line of bodyText.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const r = costFromObject(url, JSON.parse(payload));
        if (r.model) model = r.model;
        if (r.cost !== undefined) cost = r.cost;
      } catch {
        /* ignore non-JSON event */
      }
    }
  }
  return cost === undefined ? { costUsd: 0, model, costUnknown: true } : { costUsd: cost, model };
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

// In-process queue plus a lock file for cross-process appends (Playwright web server + test runner).
let queue: Promise<unknown> = Promise.resolve();
const pending = new Set<Promise<unknown>>();

async function withFileLock<T>(file: string, fn: () => T | Promise<T>): Promise<T> {
  const lock = `${file}.lock`;
  for (let attempt = 0; ; attempt++) {
    try {
      fs.closeSync(fs.openSync(lock, "wx"));
      break;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "EEXIST" && code !== "EBUSY" && code !== "EPERM") throw err;
      try {
        if (Date.now() - fs.statSync(lock).mtimeMs > 10_000) fs.rmSync(lock, { force: true });
      } catch {
        /* lock vanished */
      }
      if (attempt > 400) throw new Error("kosztorys testów: nie można zablokować pliku " + file);
      await sleep(10 + Math.random() * 20);
    }
  }
  try {
    return await fn();
  } finally {
    fs.rmSync(lock, { force: true });
  }
}

async function renameWithRetry(from: string, to: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if ((code !== "EBUSY" && code !== "EPERM" && code !== "EACCES") || attempt > 50) throw err;
      await sleep(10 + attempt * 5);
    }
  }
}

function appendEntry(file: string, entry: LedgerEntry): Promise<void> {
  const task: Promise<void> = queue.then(() =>
    withFileLock(file, async (): Promise<void> => {
      const ledger = readLedger(file);
      ledger.entries.push(entry);
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(ledger, null, 2));
      await renameWithRetry(tmp, file);
    }),
  );
  queue = task.catch(() => undefined);
  return task;
}

/** Waits for all background cost reads and ledger writes started by `withCostLedger`. */
export async function flushCostLedger(): Promise<void> {
  while (pending.size > 0) await Promise.allSettled([...pending]);
  await queue;
}

function isBilledUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.hostname !== "openrouter.ai" && !u.hostname.endsWith(".openrouter.ai")) return false;
  return !/\/api\/v1\/key\/?$/.test(u.pathname);
}

function urlOf(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/**
 * Wraps a fetch so real OpenRouter calls are charged to the ledger and refused once the cap is
 * reached. Active only with `opts.file` or env COST_LEDGER_FILE; otherwise a pass-through.
 */
export function withCostLedger(fetchImpl: typeof fetch, opts: { file?: string } = {}): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const file = opts.file ?? process.env.COST_LEDGER_FILE;
    const url = urlOf(input);
    if (!file || !isBilledUrl(url)) return fetchImpl(input, init);

    const ledger = readLedger(file);
    const total = ledger.entries.reduce((s, e) => s + e.costUsd, 0);
    if (total >= ledger.capUsd) {
      throw new Error(`przekroczono limit kosztu testów (${ledger.capUsd} USD)`);
    }

    const response = await fetchImpl(input, init);
    const copy = response.clone();
    const job: Promise<unknown> = (async () => {
      const text = await copy.text();
      const r = costFromResponse(url, text);
      await appendEntry(file, {
        at: new Date().toISOString(),
        kind: isJevUrl(url) ? "jev" : "llm",
        url,
        model: r.model,
        costUsd: r.costUsd,
        ...(r.costUnknown ? { costUnknown: true as const } : {}),
      });
    })().catch(() => undefined);
    pending.add(job);
    void job.finally(() => pending.delete(job));
    return response;
  }) as typeof fetch;
}
