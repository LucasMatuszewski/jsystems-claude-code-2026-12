import { describe, expect, it } from "vitest";
import { addDays, addMonthsClamped, compareIso, daysBetween, isIsoDate } from "@/server/rules/dates";

describe("isIsoDate", () => {
  it.each([
    ["2026-07-01", true],
    ["2024-02-29", true],
    ["2026-02-29", false],
    ["2026-13-01", false],
    ["2026-00-10", false],
    ["2026-04-31", false],
    ["2026-7-1", false],
    ["2026-07-01T00:00:00Z", false],
    ["", false],
  ])("%s -> %s", (s, expected) => {
    expect(isIsoDate(s)).toBe(expected);
  });
});

describe("daysBetween", () => {
  it.each([
    ["2026-07-01", "2026-07-01", 0],
    ["2026-06-17", "2026-07-01", 14],
    ["2026-07-01", "2026-06-17", -14],
    ["2024-02-28", "2024-03-01", 2],
    ["2025-02-28", "2025-03-01", 1],
    ["2025-12-31", "2026-01-01", 1],
  ])("%s -> %s = %i", (from, to, n) => {
    expect(daysBetween(from, to)).toBe(n);
  });
});

describe("addDays", () => {
  it.each([
    ["2026-06-17", 14, "2026-07-01"],
    ["2026-07-01", -14, "2026-06-17"],
    ["2024-02-28", 1, "2024-02-29"],
    ["2025-12-31", 1, "2026-01-01"],
    ["2026-07-01", 0, "2026-07-01"],
  ])("%s + %i = %s", (d, n, expected) => {
    expect(addDays(d, n)).toBe(expected);
  });
});

describe("addMonthsClamped", () => {
  it.each([
    ["2024-02-29", 24, "2026-02-28"],
    ["2024-01-31", 1, "2024-02-29"],
    ["2025-01-31", 1, "2025-02-28"],
    ["2024-07-01", 24, "2026-07-01"],
    ["2024-06-30", 24, "2026-06-30"],
    ["2025-11-15", 3, "2026-02-15"],
    ["2026-03-31", -1, "2026-02-28"],
    ["2026-03-31", 0, "2026-03-31"],
    ["2024-12-31", 12, "2025-12-31"],
  ])("%s + %i months = %s", (d, n, expected) => {
    expect(addMonthsClamped(d, n)).toBe(expected);
  });
});

describe("compareIso", () => {
  it("orders", () => {
    expect(compareIso("2026-01-01", "2026-01-02")).toBeLessThan(0);
    expect(compareIso("2026-01-02", "2026-01-01")).toBeGreaterThan(0);
    expect(compareIso("2026-01-01", "2026-01-01")).toBe(0);
  });
});
