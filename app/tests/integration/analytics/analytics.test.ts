import { readUIMessageStream, type UIMessage, type UIMessageChunk } from "ai";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseConfig } from "@/server/config/parse";
import { createCaseRepository, type CaseRepository } from "@/server/db/case-repository";
import { openReader } from "@/server/db/connections";
import type { DatabaseSync } from "node:sqlite";
import { handleAnalyticsChat, type AnalyticsDeps } from "@/server/analytics/core";
import { createAnalyticsTools } from "@/server/analytics/tool";
import { createModels } from "@/server/llm/provider/core";
import { modelFetch } from "../../support/recorder";
import { createTestDb } from "../../support/db-template";

const cfg = parseConfig({ ...process.env, OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY ?? "replay", BUSINESS_DATE: "2026-07-01" });

let testDb: { path: string; cleanup(): void };
let repo: CaseRepository;
let reader: DatabaseSync;

beforeEach(() => {
  testDb = createTestDb();
  repo = createCaseRepository(testDb.path);
  reader = openReader(testDb.path);
});

afterEach(() => {
  reader.close();
  repo.close();
  testDb.cleanup();
});

function depsFor(scenario: string): { deps: AnalyticsDeps; done(): Promise<void>; fetchCalls(): number } {
  const mf = modelFetch(scenario);
  let calls = 0;
  const counting = ((...args: Parameters<typeof fetch>) => {
    calls++;
    return mf.fetch(...args);
  }) as typeof fetch;
  return {
    deps: {
      cfg: {
        businessDate: cfg.businessDate,
        databasePath: testDb.path,
        analyticsRowLimit: cfg.analyticsRowLimit,
        analyticsQueryTimeoutMs: cfg.analyticsQueryTimeoutMs,
      },
      repo,
      reader,
      models: createModels(cfg, { fetch: counting }),
    },
    done: mf.done,
    fetchCalls: () => calls,
  };
}

const userMessage = (id: string, text: string) => ({ id, role: "user" as const, parts: [{ type: "text", text }] });

async function readChat(res: Response): Promise<{ message: UIMessage }> {
  expect(res.status).toBe(200);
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
  expect(message).toBeDefined();
  return { message: message! };
}

const textOf = (m: UIMessage) => m.parts.filter((p) => p.type === "text").map((p) => (p as { text: string }).text).join("");
type RunSqlPart = { type: "tool-runSql"; state: string; input: { sql: string; purpose: string }; output?: { status: string } };
const runSqlParts = (m: UIMessage) => m.parts.filter((p) => p.type === "tool-runSql") as unknown as RunSqlPart[];
const collapse = (s: string) => s.replace(/\s+/g, " ").trim();
const audit = (sessionId: string) => repo.getAnalyticsAudit(sessionId);

describe("analytics chat (recorded)", () => {
  it("analytics-clarify: an ambiguous period gets a clarifying question and no query (AC-47)", async () => {
    const t = depsFor("analytics-clarify");
    const res = await handleAnalyticsChat(t.deps, {
      id: "s-clarify",
      message: userMessage("u1", "Jakie produkty ostatnio miały najwięcej reklamacji?"),
    });
    const { message } = await readChat(res);
    await t.done();
    expect(runSqlParts(message)).toHaveLength(0);
    expect(textOf(message)).toContain("?");
    expect(audit("s-clarify")).toHaveLength(0);
  });

  it("analytics-answer: one runSql call, one ok audit row, the answer contains the SQL-checked number", async () => {
    const expected = (reader.prepare("SELECT COUNT(DISTINCT supplier) AS n FROM products").get() as { n: number }).n;
    const t = depsFor("analytics-answer");
    const res = await handleAnalyticsChat(t.deps, { id: "s-answer", message: userMessage("u1", "Ilu dostawców ma produkty w bazie?") });
    const { message } = await readChat(res);
    await t.done();
    const parts = runSqlParts(message);
    expect(parts).toHaveLength(1);
    expect(parts[0]!.state).toBe("output-available");
    expect(parts[0]!.output!.status).toBe("ok");
    const rows = audit("s-answer");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ attempt: 1, status: "ok" });
    expect(textOf(message)).toContain(String(expected));
    // The UI renders the runSql rows as the result table (PRD 9.4); the text is the summary only (QA T29: table shown twice).
    expect(textOf(message)).not.toMatch(/^\s*\|.*\|\s*$/m);
  });

  it("analytics-correction: an SQL error is followed by a corrected attempt, audited as attempts 1..n", async () => {
    // The question names a column that does not exist (orders has `status`, not `order_status`) to force the error.
    const t = depsFor("analytics-correction");
    const res = await handleAnalyticsChat(t.deps, {
      id: "s-corr",
      message: userMessage("u1", "Wykonaj zapytanie SELECT order_status, COUNT(*) FROM orders GROUP BY order_status i podaj wynik."),
    });
    const { message } = await readChat(res);
    await t.done();
    const rows = audit("s-corr");
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.length).toBeLessThanOrEqual(3);
    expect(rows.map((r) => r.attempt)).toEqual(rows.map((_, i) => i + 1));
    expect(rows[0]!.status).not.toBe("ok");
    expect(rows[rows.length - 1]!.status).toBe("ok");
    expect(runSqlParts(message).length).toBe(rows.length);
  });

  it("analytics-show-sql: a follow-up 'pokaż SQL' shows the exact executed statement (AC-48)", async () => {
    const t = depsFor("analytics-show-sql");
    const first = await readChat(await handleAnalyticsChat(t.deps, { id: "s-show", message: userMessage("u1", "Ilu dostawców ma produkty w bazie?") }));
    const sql = runSqlParts(first.message)[0]!.input.sql;
    const second = await readChat(await handleAnalyticsChat(t.deps, { id: "s-show", message: userMessage("u2", "pokaż SQL") }));
    await t.done();
    expect(collapse(textOf(second.message))).toContain(collapse(sql));
    expect(audit("s-show")).toHaveLength(1);
    // History comes from analytics_messages: user, assistant, user, assistant.
    const stored = reader.prepare("SELECT role FROM analytics_messages WHERE session_id = ? ORDER BY seq").all("s-show") as { role: string }[];
    expect(stored.map((r) => r.role)).toEqual(["user", "assistant", "user", "assistant"]);
  });
});

describe("analytics chat (no model call)", () => {
  it("correction cap (AC-53): first attempt + 2 corrections run; a fourth call after three failures returns limit", async () => {
    const tools = createAnalyticsTools({
      sessionId: "s-cap",
      repo,
      guard: { dbPath: testDb.path, rowLimit: cfg.analyticsRowLimit, timeoutMs: cfg.analyticsQueryTimeoutMs },
    });
    const call = (sql: string) =>
      (tools.runSql.execute as unknown as (i: unknown, o: unknown) => Promise<{ status: string; error?: string }>)(
        { sql, purpose: "test" },
        { toolCallId: "c", messages: [], context: undefined },
      );
    expect((await call("SELECT nope FROM orders")).status).toBe("error");
    expect((await call("SELECT nope2 FROM orders")).status).toBe("error");
    expect((await call("SELECT nope3 FROM orders")).status).toBe("error");
    const fourth = await call("SELECT COUNT(*) AS n FROM orders");
    expect(fourth).toMatchObject({ status: "limit", error: "Limit poprawek wyczerpany" });
    const rows = audit("s-cap");
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.attempt)).toEqual([1, 2, 3]);
  });

  const toolsFor = (sessionId: string) =>
    createAnalyticsTools({
      sessionId,
      repo,
      guard: { dbPath: testDb.path, rowLimit: cfg.analyticsRowLimit, timeoutMs: cfg.analyticsQueryTimeoutMs },
    });
  type ToolOut = { status: string; error?: string };
  const exec = (tools: ReturnType<typeof toolsFor>, sql: string) =>
    (tools.runSql.execute as unknown as (i: unknown, o: unknown) => Promise<ToolOut>)(
      { sql, purpose: "test" },
      { toolCallId: "c", messages: [], context: undefined },
    );

  it("R1: six concurrent failing calls run at most three queries; the rest return limit without executing", async () => {
    const tools = toolsFor("s-parallel");
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => exec(tools, `SELECT nope${i} FROM orders`)));
    expect(results.filter((r) => r.status === "limit")).toHaveLength(3);
    expect(results.filter((r) => r.status === "error")).toHaveLength(3);
    const rows = audit("s-parallel");
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.attempt).sort()).toEqual([1, 2, 3]); // row order follows completion order
  });

  it("R1: the cap counts every executed query, also successful ones", async () => {
    const tools = toolsFor("s-parallel-ok");
    const results = await Promise.all(Array.from({ length: 5 }, () => exec(tools, "SELECT 1 AS a")));
    expect(results.filter((r) => r.status === "ok")).toHaveLength(3);
    expect(results.filter((r) => r.status === "limit")).toHaveLength(2);
    expect(audit("s-parallel-ok")).toHaveLength(3);
  });

  it("M6: the input schema lets a too-long query through so the guard audits it as TOO_LONG", async () => {
    const tools = toolsFor("s-long");
    const sql = "SELECT 1 AS a" + " ".repeat(6000);
    const schema = tools.runSql.inputSchema as unknown as { safeParse(v: unknown): { success: boolean } };
    expect(schema.safeParse({ sql, purpose: "test" }).success).toBe(true);
    expect((await exec(tools, sql)).status).toBe("rejected");
    const rows = audit("s-long");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "rejected", reasonCode: "TOO_LONG" });
  });

  it("M6: an empty query is audited as EMPTY", async () => {
    const tools = toolsFor("s-empty");
    const schema = tools.runSql.inputSchema as unknown as { safeParse(v: unknown): { success: boolean } };
    expect(schema.safeParse({ sql: "", purpose: "test" }).success).toBe(true);
    await exec(tools, "");
    expect(audit("s-empty")[0]).toMatchObject({ status: "rejected", reasonCode: "EMPTY" });
  });

  it("M7: only text parts are accepted in the incoming user message", async () => {
    const t = depsFor("analytics-parts-unused");
    const bad: unknown[] = [
      [{ type: "file", mediaType: "image/png", url: "data:image/png;base64,AAAA" }],
      [{ type: "text", text: "x" }, { type: "reasoning", text: "y" }],
      [{ type: "tool-runSql", toolCallId: "c", state: "input-available", input: {} }],
    ];
    for (const parts of bad) {
      const res = await handleAnalyticsChat(t.deps, { id: "s-parts", message: { id: "u1", role: "user", parts } });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("VALIDATION");
    }
    expect(t.fetchCalls()).toBe(0);
    expect(reader.prepare("SELECT COUNT(*) AS n FROM analytics_messages").get()).toEqual({ n: 0 });
  });

  it("PR #2 review: a message id stored in another session returns 400 VALIDATION, not a UNIQUE-constraint error", async () => {
    const t = depsFor("analytics-dup-other-session-unused");
    repo.appendAnalyticsMessages("s-other-a", [{ id: "shared-id", role: "user", parts: [{ type: "text", text: "pierwsze" }] }]);
    const res = await handleAnalyticsChat(t.deps, { id: "s-other-b", message: userMessage("shared-id", "pierwsze") });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("VALIDATION");
    expect(t.fetchCalls()).toBe(0);
    expect(reader.prepare("SELECT COUNT(*) AS n FROM analytics_messages WHERE session_id = 's-other-b'").get()).toEqual({ n: 0 });
  });

  it("R2: a stored message id is a duplicate (400) unless it is the last stored user message with the same text", async () => {
    const t = depsFor("analytics-dup-unused");
    repo.appendAnalyticsMessages("s-dup", [
      { id: "u1", role: "user", parts: [{ type: "text", text: "pierwsze" }] },
      { id: "a1", role: "assistant", parts: [{ type: "text", text: "odpowiedź" }] },
      { id: "u2", role: "user", parts: [{ type: "text", text: "drugie" }] },
    ]);
    const send = (message: unknown) => handleAnalyticsChat(t.deps, { id: "s-dup", message });
    // Not the last stored message.
    expect((await send(userMessage("u1", "pierwsze"))).status).toBe(400);
    // Role mismatch: the id of a stored assistant message.
    expect((await send(userMessage("a1", "odpowiedź"))).status).toBe(400);
    // Last message but different content.
    expect((await send(userMessage("u2", "zupełnie inne"))).status).toBe(400);
    expect(t.fetchCalls()).toBe(0);
    expect((reader.prepare("SELECT COUNT(*) AS n FROM analytics_messages WHERE session_id = 's-dup'").get() as { n: number }).n).toBe(3);
  });

  it("R2: regenerate (same id and text as the last stored user message) is a retry, not a 400, and is not stored twice", async () => {
    repo.appendAnalyticsMessages("s-retry", [{ id: "u1", role: "user", parts: [{ type: "text", text: "Ilu jest zamówień?" }] }]);
    // A fetch that throws: it proves the handler reached the model call without a recording or any cost.
    let calls = 0;
    const throwing = (() => {
      calls++;
      throw new Error("blocked in test");
    }) as unknown as typeof fetch;
    const deps: AnalyticsDeps = {
      cfg: {
        businessDate: cfg.businessDate,
        databasePath: testDb.path,
        analyticsRowLimit: cfg.analyticsRowLimit,
        analyticsQueryTimeoutMs: cfg.analyticsQueryTimeoutMs,
      },
      repo,
      reader,
      models: createModels(cfg, { fetch: throwing }),
    };
    const res = await handleAnalyticsChat(deps, { id: "s-retry", message: userMessage("u1", "Ilu jest zamówień?") });
    expect(res.status).not.toBe(400);
    await res.text();
    for (let i = 0; i < 50 && calls < 1; i++) await new Promise((r) => setTimeout(r, 50));
    expect(calls).toBeGreaterThanOrEqual(1);
    const users = reader.prepare("SELECT id FROM analytics_messages WHERE session_id = 's-retry' AND role = 'user'").all();
    expect(users).toEqual([{ id: "u1" }]);
  });

  it("invalid bodies return 400 VALIDATION and make no model call", async () => {
    const t = depsFor("analytics-invalid-unused");
    const bodies: unknown[] = [
      { message: userMessage("u1", "x") },
      { id: "", message: userMessage("u1", "x") },
      { id: "a".repeat(101), message: userMessage("u1", "x") },
      { id: "s1" },
      { id: "s1", message: { id: "u1", role: "assistant", parts: [{ type: "text", text: "x" }] } },
      { id: "s1", message: { id: "u1", role: "user", parts: [] } },
    ];
    for (const body of bodies) {
      const res = await handleAnalyticsChat(t.deps, body);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("VALIDATION");
    }
    expect(t.fetchCalls()).toBe(0);
  });
});
