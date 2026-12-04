import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// TAC-001-05: deprecated AI SDK v6 names must not appear in src/.
const SRC = path.resolve(__dirname, "../../../src");

function listFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return listFiles(p);
    return /\.tsx?$/.test(e.name) ? [p] : [];
  });
}

const RULES: { name: string; test: (src: string) => boolean }[] = [
  { name: "stepCountIs", test: (s) => /\bstepCountIs\b/.test(s) },
  { name: "maxSteps", test: (s) => /\bmaxSteps\b/.test(s) },
  { name: "generateObject", test: (s) => /\bgenerateObject\b/.test(s) },
  { name: "streamObject", test: (s) => /\bstreamObject\b/.test(s) },
  { name: "toUIMessageStreamResponse(", test: (s) => /toUIMessageStreamResponse\s*\(/.test(s) },
  // Jev Decisions asset `{ type: "image", ..., data_base64 }` is an API contract, not an AI SDK part.
  { name: "type: 'image'", test: (s) => /type:\s*['"]image['"](?![^}]*data_base64)/.test(s) },
  { name: "onFinish", test: (s) => /\bonFinish\b/.test(s) },
  // `parameters:` inside a tool({ ... }) call (the v6 name of inputSchema).
  { name: "tool({ parameters: })", test: (s) => /\btool\s*(<[^>]*>)?\s*\(\s*\{[^]*?\bparameters\s*:/.test(s) },
];

describe("AI SDK 7 naming guard (TAC-001-05)", () => {
  const files = listFiles(SRC);

  it("scans source files", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const rule of RULES) {
    it(`no file uses ${rule.name}`, () => {
      const offenders = files
        .filter((f) => rule.test(fs.readFileSync(f, "utf8")))
        .map((f) => path.relative(SRC, f));
      expect(offenders).toEqual([]);
    });
  }
});
