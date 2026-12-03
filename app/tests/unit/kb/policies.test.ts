import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadPolicies, policyExcerptFrom } from "@/server/policies/core";

const dir = path.resolve(process.cwd(), "..", "docs", "policies");

describe("loadPolicies", () => {
  it("loads both files with sha256 hashes", () => {
    const p = loadPolicies(dir);
    expect(p.returns).toContain("Ostatnia zmiana: 2026-12-03");
    expect(p.complaints).toContain("Ostatnia zmiana: 2026-12-03");
    expect(p.hashes.returns).toMatch(/^[0-9a-f]{64}$/);
    expect(p.hashes.complaints).toMatch(/^[0-9a-f]{64}$/);
    expect(p.hashes.returns).not.toBe(p.hashes.complaints);
  });

  it("throws a Polish error naming the missing file", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pol-"));
    fs.writeFileSync(path.join(tmp, "returns-policy.md"), "x");
    expect(() => loadPolicies(tmp)).toThrow(/complaints-policy\.md/);
    expect(() => loadPolicies(tmp)).toThrow(/Brak pliku polityki/);
  });

  it("keeps each policy within about one page", () => {
    const p = loadPolicies(dir);
    for (const t of [p.returns, p.complaints]) expect(t.split("\n").length).toBeLessThanOrEqual(70);
  });
});

describe("policyExcerptFrom", () => {
  it("returns 3-6 bullet sentences for both case types", () => {
    const p = loadPolicies(dir);
    for (const type of ["return", "complaint"] as const) {
      const ex = policyExcerptFrom(p, type);
      expect(ex.length).toBeGreaterThanOrEqual(3);
      expect(ex.length).toBeLessThanOrEqual(6);
      for (const s of ex) expect(s.startsWith("-")).toBe(false);
    }
  });
});
