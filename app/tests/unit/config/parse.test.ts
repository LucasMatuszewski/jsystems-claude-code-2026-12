import { describe, it, expect } from "vitest";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { parseConfig, ConfigError, loadThresholds } from "@/server/config/parse";

const KEY = { OPENROUTER_API_KEY: "test-key" };
const root = path.resolve("/tmp/app-root");

describe("parseConfig", () => {
  it("throws when the key is missing", () => {
    expect(() => parseConfig({})).toThrow(ConfigError);
    expect(() => parseConfig({})).toThrow("Brak OPENROUTER_API_KEY");
    expect(() => parseConfig({ OPENROUTER_API_KEY: "" })).toThrow("Brak OPENROUTER_API_KEY");
  });

  it("applies all defaults when only the key is set", () => {
    const c = parseConfig(KEY, { appRoot: root });
    expect(c.openrouterApiKey).toBe("test-key");
    expect(c.llmModel).toBe("openai/gpt-6-luna");
    expect(c.visionModel).toBe("openai/gpt-6-luna");
    expect(c.agentModel).toBe("openai/gpt-6-luna");
    expect(c.agentReasoningEffort).toBe("medium");
    expect(c.jevModel).toBe("typesafe/jev-1.14");
    expect(c.jevDecisionsUrl).toBe("https://openrouter.ai/api/alpha/decisions");
    expect(c.jevTimeoutMs).toBe(20000);
    expect(c.testCostCapUsd).toBe(1);
    expect(c.businessDate).toBe("2026-07-01");
    expect(c.databasePath).toBe(path.resolve(root, "data/lab.db"));
    expect(c.uploadsDir).toBe(path.resolve(root, "data/uploads"));
    expect(c.analyticsRowLimit).toBe(200);
    expect(c.analyticsQueryTimeoutMs).toBe(5000);
    expect(c.appRoot).toBe(root);
    expect(c.kbDir).toBe(path.resolve(root, "..", "course-materials", "exercise-data", "kb"));
    expect(c.policiesDir).toBe(path.resolve(root, "..", "docs", "policies"));
    expect(c.thresholdsPath).toBe(path.resolve(root, "config", "decision-thresholds.json"));
    expect(c.knownIssuesPath).toBe(path.resolve(root, "config", "known-issues.json"));
    expect(c.migrationsDir).toBe(path.resolve(root, "db", "migrations"));
  });

  it("falls back VISION_MODEL and AGENT_MODEL to LLM_MODEL", () => {
    const c = parseConfig({ ...KEY, LLM_MODEL: "x/y" });
    expect(c.visionModel).toBe("x/y");
    expect(c.agentModel).toBe("x/y");
    const d = parseConfig({ ...KEY, LLM_MODEL: "x/y", VISION_MODEL: "v/m", AGENT_MODEL: "a/m" });
    expect(d.visionModel).toBe("v/m");
    expect(d.agentModel).toBe("a/m");
  });

  it.each(["2026-02-30", "07/01/2026", "2026-7-1"])("rejects BUSINESS_DATE %s", (v) => {
    expect(() => parseConfig({ ...KEY, BUSINESS_DATE: v })).toThrow(/BUSINESS_DATE/);
  });

  it.each(["abc", "-1", "0", "1.5"])("rejects JEV_TIMEOUT_MS %s", (v) => {
    expect(() => parseConfig({ ...KEY, JEV_TIMEOUT_MS: v })).toThrow(/JEV_TIMEOUT_MS/);
  });

  it("rejects bad effort, url, cost cap", () => {
    expect(() => parseConfig({ ...KEY, AGENT_REASONING_EFFORT: "max" })).toThrow(/AGENT_REASONING_EFFORT/);
    expect(() => parseConfig({ ...KEY, JEV_DECISIONS_URL: "nope" })).toThrow(/JEV_DECISIONS_URL/);
    expect(() => parseConfig({ ...KEY, TEST_COST_CAP_USD: "0" })).toThrow(/TEST_COST_CAP_USD/);
  });

  it("lists every bad variable and never leaks the key", () => {
    try {
      parseConfig({ OPENROUTER_API_KEY: "secret-123", BUSINESS_DATE: "bad", JEV_TIMEOUT_MS: "x" });
      expect.unreachable();
    } catch (e) {
      const m = (e as Error).message;
      expect(m).toContain("BUSINESS_DATE");
      expect(m).toContain("JEV_TIMEOUT_MS");
      expect(m).not.toContain("secret-123");
    }
  });

  it("honours custom paths relative to appRoot", () => {
    const c = parseConfig({ ...KEY, DATABASE_PATH: "x/db.sqlite" }, { appRoot: root });
    expect(c.databasePath).toBe(path.resolve(root, "x/db.sqlite"));
  });
});

describe("loadThresholds", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thr-"));
  let n = 0;
  const write = (obj: unknown) => {
    const p = path.join(tmp, "t-" + n++ + ".json");
    fs.writeFileSync(p, JSON.stringify(obj));
    return p;
  };
  const valid = {
    noul: { yes_min: 0.7, no_max: 0.3 },
    choice: { recommended_decision: { min: 0.67 }, next_step: { min: 0.67 } },
    injection: { flag_min: 0.5 },
  };

  it("loads the committed file", () => {
    const t = loadThresholds(path.resolve("config/decision-thresholds.json"));
    expect(t).toEqual(valid);
  });

  it("rejects no_max >= yes_min", () => {
    expect(() => loadThresholds(write({ ...valid, noul: { yes_min: 0.5, no_max: 0.5 } }))).toThrow();
  });

  it("rejects values outside [0,1]", () => {
    expect(() => loadThresholds(write({ ...valid, injection: { flag_min: 1.5 } }))).toThrow();
  });

  it("reads the file on every call (no caching)", () => {
    const p = write(valid);
    expect(loadThresholds(p).injection.flag_min).toBe(0.5);
    fs.writeFileSync(p, JSON.stringify({ ...valid, injection: { flag_min: 0.6 } }));
    expect(loadThresholds(p).injection.flag_min).toBe(0.6);
  });
});
