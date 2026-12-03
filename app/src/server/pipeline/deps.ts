// Pipeline dependencies without `server-only` so tests can import them. ADR-000 §6, D-02.
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { withCostLedger } from "@/server/cost-ledger";
import { loadThresholds, parseConfig, type AppConfig, type Thresholds } from "@/server/config/parse";
import { createCaseRepository, getCaseRepository, type CaseRepository } from "@/server/db/case-repository";
import { getReader, openReader } from "@/server/db/connections";
import { loadKb, type Kb } from "@/server/kb/core";
import { createModels, type Models } from "@/server/llm/provider/core";
import { loadPolicies, type Policies } from "@/server/policies/core";

export type PipelineDeps = {
  cfg: AppConfig;
  repo: CaseRepository;
  reader: DatabaseSync;
  kb: Kb;
  policies: Policies;
  models: Models;
  /** One injected fetch serves the provider and Jev (the recorder seam). */
  jevFetch: typeof fetch;
  thresholds: () => Thresholds;
  now?: () => Date;
};

/** Builds every dependency from config. `fetch` is used for both the model provider and Jev. */
export function createPipelineDeps(
  cfg: AppConfig,
  opts: { fetch?: typeof fetch; repo?: CaseRepository; reader?: DatabaseSync; now?: () => Date } = {},
): PipelineDeps {
  const fetchImpl = opts.fetch ?? globalThis.fetch.bind(globalThis);
  return {
    cfg,
    repo: opts.repo ?? createCaseRepository(path.resolve(cfg.databasePath)),
    reader: opts.reader ?? openReader(path.resolve(cfg.databasePath)),
    kb: loadKb(cfg.kbDir, cfg.knownIssuesPath),
    policies: loadPolicies(cfg.policiesDir),
    models: createModels(cfg, { fetch: fetchImpl }),
    jevFetch: fetchImpl,
    thresholds: () => loadThresholds(cfg.thresholdsPath),
    ...(opts.now ? { now: opts.now } : {}),
  };
}

const globalKey = "__decisionCopilotPipelineDeps";

/** Memoised for the app. The default fetch is charged to the test cost ledger when COST_LEDGER_FILE is set. */
export function getPipelineDeps(): PipelineDeps {
  const g = globalThis as unknown as Record<string, PipelineDeps | undefined>;
  const existing = g[globalKey];
  if (existing) return existing;
  const cfg = parseConfig(process.env);
  const base = globalThis.fetch.bind(globalThis) as typeof fetch;
  const fetchImpl = process.env.COST_LEDGER_FILE ? withCostLedger(base) : base;
  const deps = createPipelineDeps(cfg, { fetch: fetchImpl, repo: getCaseRepository(), reader: getReader() });
  g[globalKey] = deps;
  return deps;
}
