import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DatabaseSync, constants } from "node:sqlite";
import { readOnlyAuthorizer } from "@/server/db/connections";
import { createCaseRepository, type CaseRepository } from "@/server/db/case-repository";
import { MAX_CELL_CHARS, MAX_RESULT_BYTES, WORKER_SOURCE, childEnv, runSqlGuard } from "@/server/sql-guard";
import { createTestDb } from "../../support/db-template";

let tmp: ReturnType<typeof createTestDb>;
let repo: CaseRepository;
const deps = (over: Partial<{ rowLimit: number; timeoutMs: number; maxResultBytes: number }> = {}) => ({
  dbPath: tmp.path,
  rowLimit: 200,
  timeoutMs: 5000,
  repo,
  ...over,
});
const ctx = (attempt = 1, sessionId = "s-main") => ({ sessionId, attempt });
const SLOW =
  "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 30000000) SELECT COUNT(*) AS n FROM c";

beforeAll(() => {
  tmp = createTestDb();
  repo = createCaseRepository(tmp.path);
});
afterAll(async () => {
  repo.close();
  // Short retry: Windows may still hold the WAL files for a moment.
  for (let i = 0; i < 10; i++) {
    try {
      tmp.cleanup();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
});

describe("sqlGuard.run: guard decisions", () => {
  it.each([
    ["SELECT 1; DROP TABLE orders", "MULTIPLE_STATEMENTS"],
    ["DROP TABLE orders", "NOT_SELECT"],
    ["", "EMPTY"],
    ["SELECT 1 " + "x".repeat(6000), "TOO_LONG"],
  ])("rejects %s before the worker starts", async (sql, code) => {
    const r = await runSqlGuard(sql, ctx(), deps());
    expect(r).toMatchObject({ status: "rejected", reasonCode: code, rows: [], columns: [], truncated: false, rowCount: 0 });
    expect(typeof r.durationMs).toBe("number");
  });

  it("accepts comments, literals with ';' and a trailing ';'", async () => {
    for (const sql of ["/* c */ SELECT 1 AS a", "select name from products -- ;drop", "SELECT 'a;b' AS v", "SELECT 1 AS a;"]) {
      const r = await runSqlGuard(sql, ctx(), deps());
      expect(r.status, sql).toBe("ok");
    }
    const r = await runSqlGuard("SELECT 'a;b' AS v", ctx(), deps());
    expect(r).toMatchObject({ columns: ["v"], rows: [{ v: "a;b" }], rowCount: 1, truncated: false });
  });

  it("rejects WITH ... DELETE (authorizer, defence in depth)", async () => {
    const r = await runSqlGuard("WITH x AS (SELECT 1) DELETE FROM products", ctx(), deps());
    expect(r.status).toBe("rejected");
    expect(["NOT_SELECT", "AUTHORIZER_DENIED"]).toContain(r.reasonCode);
    const count = await runSqlGuard("SELECT COUNT(*) AS n FROM products", ctx(), deps());
    expect(count.rows).toEqual([{ n: 60 }]);
  });

  it("denies denied functions through the authorizer", async () => {
    const r = await runSqlGuard("SELECT load_extension('x')", ctx(), deps());
    expect(r).toMatchObject({ status: "rejected", reasonCode: "AUTHORIZER_DENIED" });
  });

  it("returns SQL_ERROR with the SQLite message for an unknown column", async () => {
    const r = await runSqlGuard("SELECT nope FROM products", ctx(), deps());
    expect(r).toMatchObject({ status: "error", reasonCode: "SQL_ERROR" });
    expect(r.error).toContain("no such column: nope");
  });

  it("an empty result keeps the column names", async () => {
    const r = await runSqlGuard("SELECT id, name FROM products WHERE id < 0", ctx(), deps());
    expect(r).toMatchObject({ status: "ok", columns: ["id", "name"], rows: [], rowCount: 0, truncated: false });
  });

  it("survives a trailing line comment inside the row-limit wrapper", async () => {
    const r = await runSqlGuard("SELECT id FROM products -- note", ctx(), deps({ rowLimit: 5 }));
    expect(r).toMatchObject({ status: "ok", rowCount: 5, truncated: true });
  });

  it("the worker authorizer matches readOnlyAuthorizer for every action code", () => {
    const m = /const readOnlyAuthorizer = (\([\s\S]*?\n\});/.exec(WORKER_SOURCE);
    expect(m).not.toBeNull();
    const make = new Function("constants", "DENIED_FUNCTIONS", `return ${m![1]};`);
    const workerAuth = make(constants, new Set(["load_extension", "readfile", "writefile", "edit", "fts3_tokenizer"]));
    for (let code = 0; code <= 45; code++) {
      for (const p2 of [null, "load_extension", "READFILE", "count"]) {
        expect(workerAuth(code, null, p2), `${code}/${p2}`).toBe(readOnlyAuthorizer(code, null, p2));
      }
    }
  });
});

describe("sqlGuard.run: row limit", () => {
  it("truncates at the limit", async () => {
    const r = await runSqlGuard("SELECT * FROM orders", ctx(), deps());
    expect(r).toMatchObject({ status: "ok", rowCount: 200, truncated: true });
    expect(r.rows).toHaveLength(200);
  });

  it("exactly the limit is not truncated", async () => {
    const r = await runSqlGuard("SELECT * FROM orders LIMIT 200", ctx(), deps());
    expect(r).toMatchObject({ status: "ok", rowCount: 200, truncated: false });
  });
});

describe("sqlGuard.run: byte cap (R3)", () => {
  const payload = (r: { rows: unknown[] }) => JSON.stringify(r.rows).length;

  it("a 100 MB text cell comes back cut to the cell cap, marked truncated, well under the byte cap", async () => {
    const r = await runSqlGuard("SELECT printf('%.*c', 100000000, 'x') AS big", ctx(), deps());
    expect(r).toMatchObject({ status: "ok", truncated: true, truncatedReason: "cell", rowCount: 1 });
    const cell = r.rows[0]!.big as string;
    expect(cell.length).toBe(MAX_CELL_CHARS + 1);
    expect(cell.endsWith("…")).toBe(true);
    expect(payload(r)).toBeLessThan(MAX_RESULT_BYTES);
  });

  it("stops at the total byte cap with truncatedReason 'bytes' and keeps only whole rows", async () => {
    const wide = "SELECT printf('%.*c', 1900, 'x') AS a, printf('%.*c', 1900, 'y') AS b FROM orders";
    const r = await runSqlGuard(wide, ctx(), deps());
    expect(r).toMatchObject({ status: "ok", truncated: true, truncatedReason: "bytes" });
    expect(r.rows.length).toBeGreaterThan(0);
    expect(r.rows.length).toBeLessThan(200);
    expect(r.rowCount).toBe(r.rows.length);
    expect(payload(r)).toBeLessThanOrEqual(MAX_RESULT_BYTES);
  });

  it("the byte cap is configurable through deps", async () => {
    const r = await runSqlGuard("SELECT id, name FROM products", ctx(), deps({ maxResultBytes: 300 }));
    expect(r).toMatchObject({ status: "ok", truncated: true, truncatedReason: "bytes" });
    expect(payload(r)).toBeLessThanOrEqual(300);
  });

  it("the row limit reports truncatedReason 'rows'", async () => {
    const r = await runSqlGuard("SELECT * FROM orders", ctx(), deps());
    expect(r).toMatchObject({ truncated: true, truncatedReason: "rows", rowCount: 200 });
  });

  it("a normal 200-row query is unchanged: not truncated, no reason", async () => {
    const r = await runSqlGuard("SELECT id, status FROM orders LIMIT 200", ctx(), deps());
    expect(r).toMatchObject({ status: "ok", truncated: false, rowCount: 200 });
    expect(r.truncatedReason).toBeUndefined();
    expect(r.rows[0]).toEqual({ id: expect.any(Number), status: expect.any(String) });
  });
});

describe("sqlGuard.run: worker check 4 (M8)", () => {
  it("a second statement hidden behind a bracketed identifier with a quote is MULTIPLE_STATEMENTS", async () => {
    const r = await runSqlGuard("SELECT 1 AS [x'] ; SELECT 2 --']", ctx(), deps());
    expect(r).toMatchObject({ status: "rejected", reasonCode: "MULTIPLE_STATEMENTS" });
  });
});

describe("sqlGuard.run: child environment (M12)", () => {
  it("copies process.env without NODE_OPTIONS and OPENROUTER_API_KEY", () => {
    const env = childEnv({ PATH: "p", NODE_OPTIONS: "--inspect", OPENROUTER_API_KEY: "secret", OTHER: "1" });
    expect(env).toEqual({ PATH: "p", OTHER: "1" });
    expect("NODE_OPTIONS" in env).toBe(false);
    expect("OPENROUTER_API_KEY" in env).toBe(false);
  });

  it("defaults to process.env and does not mutate it", () => {
    process.env.NODE_OPTIONS_TEST_MARK = "1";
    const before = process.env.OPENROUTER_API_KEY;
    const env = childEnv();
    expect(env.NODE_OPTIONS_TEST_MARK).toBe("1");
    expect(process.env.OPENROUTER_API_KEY).toBe(before);
    delete process.env.NODE_OPTIONS_TEST_MARK;
  });
});

describe("sqlGuard.run: timeout", () => {
  it("returns TIMEOUT within 1,500 ms while the main thread stays responsive", async () => {
    let ticks = 0;
    const timer = setInterval(() => ticks++, 50);
    const t0 = Date.now();
    const r = await runSqlGuard(SLOW, ctx(), deps({ timeoutMs: 1000 }));
    const elapsed = Date.now() - t0;
    clearInterval(timer);
    expect(r).toMatchObject({ status: "timeout", reasonCode: "TIMEOUT" });
    expect(elapsed).toBeLessThan(1500);
    expect(ticks).toBeGreaterThanOrEqual(10);
  });
});

describe("sqlGuard.run: runaway query", () => {
  it("an endless recursive CTE returns TIMEOUT and its process is gone afterwards", async () => {
    let pid: number | undefined;
    const t0 = Date.now();
    const r = await runSqlGuard(
      "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c) SELECT count(*) FROM c",
      ctx(1, "s-endless"),
      { ...deps({ timeoutMs: 1000 }), onSpawn: (p: number) => (pid = p) },
    );
    expect(r).toMatchObject({ status: "timeout", reasonCode: "TIMEOUT" });
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(pid).toBeTypeOf("number");
    let gone = false;
    for (let i = 0; i < 40 && !gone; i++) {
      try {
        process.kill(pid!, 0);
        await new Promise((res) => setTimeout(res, 50));
      } catch (err) {
        gone = (err as NodeJS.ErrnoException).code === "ESRCH";
      }
    }
    expect(gone).toBe(true);
  });
});

describe("sqlGuard.run: audit", () => {
  it("writes one audit row per attempt (error, rejected, ok)", async () => {
    const sid = "s-audit";
    await runSqlGuard("SELECT nope FROM products", ctx(1, sid), deps());
    await runSqlGuard("DROP TABLE orders", ctx(2, sid), deps());
    await runSqlGuard("SELECT id FROM products", ctx(3, sid), deps({ rowLimit: 10 }));
    await runSqlGuard("SELECT 1", ctx(1, "other-session"), deps());
    const rows = repo.getAnalyticsAudit(sid);
    expect(rows.map((r) => [r.attempt, r.status, r.reasonCode, r.sessionId])).toEqual([
      [1, "error", "SQL_ERROR", sid],
      [2, "rejected", "NOT_SELECT", sid],
      [3, "ok", null, sid],
    ]);
    expect(rows[0]!.errorMessage).toContain("no such column");
    expect(rows[1]!.sqlText).toBe("DROP TABLE orders");
    expect(rows[2]).toMatchObject({ rowCount: 10, truncated: true });
    expect(rows.every((r) => typeof r.durationMs === "number" && r.createdAt.length > 0)).toBe(true);
  });

  it("audits a timeout", async () => {
    await runSqlGuard(SLOW, ctx(1, "s-timeout"), deps({ timeoutMs: 300 }));
    expect(repo.getAnalyticsAudit("s-timeout")[0]).toMatchObject({ status: "timeout", reasonCode: "TIMEOUT" });
  });

  it("never throws, even when the audit write or the database path fails", async () => {
    const badRepo = {
      ...repo,
      appendAnalyticsAudit: () => {
        throw new Error("disk full");
      },
    } as unknown as CaseRepository;
    const r = await runSqlGuard("SELECT 1", ctx(), { ...deps(), repo: badRepo });
    expect(r.status).toBe("ok");
    const r2 = await runSqlGuard("SELECT 1", ctx(), { ...deps(), dbPath: tmp.path + ".missing" });
    expect(r2).toMatchObject({ status: "error", reasonCode: "SQL_ERROR" });
  });
});

describe("migration 003", () => {
  it("creates the analytics tables, stores messages and ix_orders_date serves date filters", () => {
    repo.appendAnalyticsMessages("s-msg", [{ id: "m1", role: "user", parts: [{ type: "text", text: "hej" }] }]);
    repo.appendAnalyticsMessages("s-msg", [
      { id: "m1", role: "user", parts: [] },
      { id: "m2", role: "assistant", parts: [] },
    ]);
    const db = new DatabaseSync(tmp.path, { readOnly: true });
    try {
      const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name);
      expect(tables).toEqual(expect.arrayContaining(["analytics_messages", "analytics_audit_log"]));
      const n = db.prepare("SELECT COUNT(*) AS n FROM analytics_messages WHERE session_id = 's-msg'").get() as { n: number };
      expect(n.n).toBe(2);
      const plan = (db.prepare("EXPLAIN QUERY PLAN SELECT COUNT(*) FROM orders WHERE order_date >= ?").all("2026-01-01") as { detail: string }[])
        .map((r) => r.detail)
        .join("\n");
      expect(plan).toContain("ix_orders_date");
    } finally {
      db.close();
    }
  });
});
