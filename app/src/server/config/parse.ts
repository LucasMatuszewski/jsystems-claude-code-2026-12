import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { isCalendarDate } from "@/lib/schemas/case-form";

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export type AppConfig = {
  openrouterApiKey: string;
  llmModel: string;
  visionModel: string;
  agentModel: string;
  agentReasoningEffort: "minimal" | "low" | "medium" | "high";
  jevModel: string;
  jevDecisionsUrl: string;
  jevTimeoutMs: number;
  testCostCapUsd: number;
  businessDate: string;
  databasePath: string;
  uploadsDir: string;
  analyticsRowLimit: number;
  analyticsQueryTimeoutMs: number;
  appRoot: string;
  kbDir: string;
  policiesDir: string;
  thresholdsPath: string;
  knownIssuesPath: string;
  migrationsDir: string;
};

// Empty string counts as "not set".
const blank = (v: unknown) => (v === "" || v === undefined ? undefined : v);
const posInt = (def: number) =>
  z.preprocess(blank, z.string().regex(/^\d+$/, "musi być dodatnią liczbą całkowitą").transform(Number).pipe(z.number().int().positive()).default(def));

const EnvSchema = z.object({
  OPENROUTER_API_KEY: z.string({ error: "Brak OPENROUTER_API_KEY" }).min(1, "Brak OPENROUTER_API_KEY"),
  LLM_MODEL: z.preprocess(blank, z.string().default("openai/gpt-6-luna")),
  VISION_MODEL: z.preprocess(blank, z.string().optional()),
  AGENT_MODEL: z.preprocess(blank, z.string().optional()),
  AGENT_REASONING_EFFORT: z.preprocess(
    blank,
    z.enum(["minimal", "low", "medium", "high"], { error: "musi być jedną z: minimal, low, medium, high" }).default("medium"),
  ),
  JEV_MODEL: z.preprocess(blank, z.string().default("typesafe/jev-1.14")),
  JEV_DECISIONS_URL: z.preprocess(
    blank,
    z.url({ error: "musi być poprawnym adresem URL" }).default("https://openrouter.ai/api/alpha/decisions"),
  ),
  JEV_TIMEOUT_MS: posInt(20000),
  TEST_COST_CAP_USD: z.preprocess(
    blank,
    z
      .string()
      .transform(Number)
      .pipe(z.number({ error: "musi być dodatnią liczbą" }).positive("musi być dodatnią liczbą").finite())
      .default(1),
  ),
  BUSINESS_DATE: z.preprocess(
    blank,
    z.string().refine(isCalendarDate, "musi być poprawną datą RRRR-MM-DD").default("2026-07-01"),
  ),
  DATABASE_PATH: z.preprocess(blank, z.string().default("data/lab.db")),
  UPLOADS_DIR: z.preprocess(blank, z.string().default("data/uploads")),
  ANALYTICS_ROW_LIMIT: posInt(200),
  ANALYTICS_QUERY_TIMEOUT_MS: posInt(5000),
});

export function parseConfig(
  env: Record<string, string | undefined>,
  opts?: { appRoot?: string },
): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    // Messages never contain input values, so the key cannot leak.
    const lines = parsed.error.issues.map((i) => {
      const name = String(i.path[0] ?? "");
      return i.message.includes(name) ? i.message : `${name}: ${i.message}`;
    });
    throw new ConfigError(`Nieprawidłowa konfiguracja:\n- ${lines.join("\n- ")}`);
  }
  const e = parsed.data;
  const appRoot = path.resolve(opts?.appRoot ?? process.cwd());
  return {
    openrouterApiKey: e.OPENROUTER_API_KEY,
    llmModel: e.LLM_MODEL,
    visionModel: e.VISION_MODEL ?? e.LLM_MODEL,
    agentModel: e.AGENT_MODEL ?? e.LLM_MODEL,
    agentReasoningEffort: e.AGENT_REASONING_EFFORT,
    jevModel: e.JEV_MODEL,
    jevDecisionsUrl: e.JEV_DECISIONS_URL,
    jevTimeoutMs: e.JEV_TIMEOUT_MS,
    testCostCapUsd: e.TEST_COST_CAP_USD,
    businessDate: e.BUSINESS_DATE,
    databasePath: path.resolve(appRoot, e.DATABASE_PATH),
    uploadsDir: path.resolve(appRoot, e.UPLOADS_DIR),
    analyticsRowLimit: e.ANALYTICS_ROW_LIMIT,
    analyticsQueryTimeoutMs: e.ANALYTICS_QUERY_TIMEOUT_MS,
    appRoot,
    kbDir: path.resolve(appRoot, "..", "course-materials", "exercise-data", "kb"),
    policiesDir: path.resolve(appRoot, "..", "docs", "policies"),
    thresholdsPath: path.resolve(appRoot, "config", "decision-thresholds.json"),
    knownIssuesPath: path.resolve(appRoot, "config", "known-issues.json"),
    migrationsDir: path.resolve(appRoot, "db", "migrations"),
  };
}

const unit = z.number().min(0).max(1);
export const ThresholdsSchema = z
  .object({
    noul: z.object({ yes_min: unit, no_max: unit }),
    choice: z.object({
      recommended_decision: z.object({ min: unit }),
      next_step: z.object({ min: unit }),
    }),
    injection: z.object({ flag_min: unit }),
  })
  .refine((t) => t.noul.no_max < t.noul.yes_min, {
    message: "noul.no_max musi być mniejsze niż noul.yes_min",
    path: ["noul", "no_max"],
  });
export type Thresholds = z.infer<typeof ThresholdsSchema>;

/** Reads the file on every call: thresholds are never cached across pipeline runs. */
export function loadThresholds(filePath: string): Thresholds {
  const raw: unknown = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const r = ThresholdsSchema.safeParse(raw);
  if (!r.success) {
    throw new ConfigError(
      `Nieprawidłowy plik progów ${filePath}: ${r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
    );
  }
  return r.data;
}
