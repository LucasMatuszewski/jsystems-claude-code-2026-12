import { describe, expect, it } from "vitest";
import { MAX_SQL_LENGTH, checkStatic } from "@/server/sql-guard/checks";

describe("sql-guard static checks (ADR-003 3.4 checks 1-3)", () => {
  it("rejects empty and whitespace-only input", () => {
    expect(checkStatic("")).toMatchObject({ ok: false, reasonCode: "EMPTY" });
    expect(checkStatic("  \n\t ")).toMatchObject({ ok: false, reasonCode: "EMPTY" });
    expect(checkStatic(";")).toMatchObject({ ok: false, reasonCode: "EMPTY" });
  });

  it("rejects input longer than 5,000 characters", () => {
    expect(MAX_SQL_LENGTH).toBe(5000);
    expect(checkStatic("SELECT 1 " + "x".repeat(6000))).toMatchObject({ ok: false, reasonCode: "TOO_LONG" });
    expect(checkStatic("SELECT '" + "x".repeat(4980) + "'").ok).toBe(true);
  });

  it("rejects a second statement", () => {
    expect(checkStatic("SELECT 1; DROP TABLE orders")).toMatchObject({ ok: false, reasonCode: "MULTIPLE_STATEMENTS" });
    expect(checkStatic("SELECT 1;;")).toMatchObject({ ok: false, reasonCode: "MULTIPLE_STATEMENTS" });
  });

  it("rejects statements that do not start with SELECT or WITH", () => {
    expect(checkStatic("DROP TABLE orders")).toMatchObject({ ok: false, reasonCode: "NOT_SELECT" });
    expect(checkStatic("-- only a comment")).toMatchObject({ ok: false, reasonCode: "NOT_SELECT" });
    expect(checkStatic("SELECTED 1")).toMatchObject({ ok: false, reasonCode: "NOT_SELECT" });
    expect(checkStatic("/* unterminated")).toMatchObject({ ok: false, reasonCode: "NOT_SELECT" });
  });

  it("allows a leading comment, any keyword case and WITH", () => {
    expect(checkStatic("/* c */ SELECT 1").ok).toBe(true);
    expect(checkStatic("-- c\nselect 1").ok).toBe(true);
    expect(checkStatic("with x as (select 1) select * from x").ok).toBe(true);
    expect(checkStatic("WITH x AS (SELECT 1) DELETE FROM products").ok).toBe(true); // caught later by the authorizer
  });

  it("ignores semicolons inside literals and comments", () => {
    expect(checkStatic("select * from products -- ;drop").ok).toBe(true);
    expect(checkStatic("SELECT 'a;b'").ok).toBe(true);
    expect(checkStatic("SELECT 'it''s;'").ok).toBe(true);
    expect(checkStatic('SELECT 1 AS "a;b"').ok).toBe(true);
    expect(checkStatic("SELECT /* ; */ 1").ok).toBe(true);
    expect(checkStatic("SELECT 1 -- trailing comment ;").ok).toBe(true);
  });

  it("allows one trailing semicolon and returns the statement without it", () => {
    expect(checkStatic("SELECT 1;")).toEqual({ ok: true, sql: "SELECT 1" });
    expect(checkStatic("  SELECT 1 ;  \n")).toEqual({ ok: true, sql: "SELECT 1" });
  });

  it("treats a semicolon after an unterminated literal as part of the literal", () => {
    expect(checkStatic("SELECT 'abc; DROP").ok).toBe(true);
  });
});
