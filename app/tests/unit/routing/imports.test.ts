import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = path.resolve(__dirname, "../../../src/server/routing");
const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));

describe("routing purity (TAC-04)", () => {
  it("has source files", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files)("%s has no forbidden imports or fetch(", (file) => {
    const src = readFileSync(path.join(dir, file), "utf8");
    const specifiers = [...src.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((m) => m[1]);
    for (const s of specifiers) {
      expect(s, `${file} imports ${s}`).not.toMatch(/^(ai|@ai-sdk\/.*|next(\/.*)?|node:sqlite|server-only|node:fs|fs)$/);
    }
    expect(src).not.toMatch(/\bfetch\s*\(/);
    expect(src).not.toMatch(/Date\.now\(|new Date\(\s*\)/);
  });
});
