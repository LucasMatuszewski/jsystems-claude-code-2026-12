import { describe, expect, it } from "vitest";
import { formatCell, NOT_ALLOWED_MESSAGE as NOT_ALLOWED, pickResult } from "@/components/analytics/pick-result";

const ok = (sql: string, rows: Record<string, unknown>[], truncated = false) => ({
  type: "tool-runSql",
  state: "output-available",
  input: { sql, purpose: "x" },
  output: { status: "ok", columns: Object.keys(rows[0] ?? {}), rows, truncated },
});
const bad = (status: string, error?: string) => ({
  type: "tool-runSql",
  state: "output-available",
  input: { sql: "BAD", purpose: "x" },
  output: { status, columns: [], rows: [], truncated: false, error },
});

describe("pickResult", () => {
  it("returns empty result without tool parts", () => {
    expect(pickResult([{ type: "text", text: "Cześć" }])).toEqual({ table: null, sql: null, failures: [], limitReached: false, failed: false });
  });
  it("picks the last ok result and summarises earlier failures", () => {
    const r = pickResult([bad("error", "no such column"), ok("SELECT 1", [{ a: 1 }]), ok("SELECT 2", [{ b: 2 }])]);
    expect(r.sql).toBe("SELECT 2");
    expect(r.table?.columns).toEqual(["b"]);
    expect(r.failures).toEqual(["Poprawiono zapytanie"]);
    expect(r.failed).toBe(false);
  });
  it("shows a fixed 'not allowed' message for a rejected query", () => {
    const r = pickResult([bad("rejected", "Dozwolone są tylko zapytania SELECT")]);
    expect(r.table).toBeNull();
    expect(r.failures).toEqual([NOT_ALLOWED]);
    expect(r.failed).toBe(true);
  });
  it("keeps the 'not allowed' message even when a later query succeeds", () => {
    const r = pickResult([bad("rejected", "x"), bad("error", "no such column"), ok("SELECT 1", [{ a: 1 }])]);
    expect(r.failures).toEqual([NOT_ALLOWED, "Poprawiono zapytanie"]);
  });
  it("reports failure with error text when no ok result", () => {
    const r = pickResult([bad("error", "no such column")]);
    expect(r.table).toBeNull();
    expect(r.failures).toEqual(["no such column"]);
    expect(r.failed).toBe(true);
  });
  it("flags limit status", () => {
    const r = pickResult([bad("limit")]);
    expect(r.limitReached).toBe(true);
    expect(r.failed).toBe(true);
  });
  it("ignores in-flight tool calls", () => {
    const r = pickResult([{ type: "tool-runSql", state: "input-available", input: { sql: "S", purpose: "x" } }]);
    expect(r.failed).toBe(false);
    expect(r.table).toBeNull();
  });
});

describe("formatCell", () => {
  it("formats numbers, nulls and text", () => {
    expect(formatCell(null)).toBe("—");
    expect(formatCell(undefined)).toBe("—");
    expect(formatCell("abc")).toBe("abc");
    expect(formatCell(1234.5)).toBe((1234.5).toLocaleString("pl-PL"));
  });
});
