import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

const script = path.resolve(__dirname, "../../../scripts/test-preflight.mjs");

describe("scripts/test-preflight.mjs", () => {
  it("exits 1 within 10 s without OPENROUTER_API_KEY and prints the Polish message", () => {
    const env = { ...process.env };
    delete env.OPENROUTER_API_KEY;
    const started = Date.now();
    const r = spawnSync(process.execPath, [script], { env, encoding: "utf8", timeout: 10_000 });
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).toContain("Brak OPENROUTER_API_KEY – testy wymagają prawdziwych endpointów");
  });

  it("treats a blank key as missing", () => {
    const r = spawnSync(process.execPath, [script], {
      env: { ...process.env, OPENROUTER_API_KEY: "  " },
      encoding: "utf8",
      timeout: 10_000,
    });
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).toContain("Brak OPENROUTER_API_KEY");
  });
});
