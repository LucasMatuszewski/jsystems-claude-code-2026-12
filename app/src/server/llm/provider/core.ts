// Provider factory without `server-only` so tests can import it. ADR-001 §3.1.
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { LanguageModel } from "ai";
import type { AppConfig } from "@/server/config/parse";

export type Models = {
  vision: LanguageModel;
  agent: LanguageModel;
  ids: { vision: string; agent: string };
  agentReasoningEffort: AppConfig["agentReasoningEffort"];
};

export function createModels(
  cfg: Pick<AppConfig, "openrouterApiKey" | "visionModel" | "agentModel" | "agentReasoningEffort">,
  opts?: { fetch?: typeof fetch },
): Models {
  const openrouter = createOpenRouter({
    apiKey: cfg.openrouterApiKey,
    compatibility: "strict",
    appName: "Hardware Service Decision Copilot",
    ...(opts?.fetch ? { fetch: opts.fetch } : {}),
  });
  const settings = { usage: { include: true } };
  return {
    vision: openrouter(cfg.visionModel, settings),
    agent: openrouter(cfg.agentModel, settings),
    ids: { vision: cfg.visionModel, agent: cfg.agentModel },
    agentReasoningEffort: cfg.agentReasoningEffort,
  };
}

/**
 * Cost in USD of one generateText/streamText result. BYOK keys report usage.cost = 0 and the real
 * price in cost_details.upstream_inference_cost (the provider exposes it as costDetails.upstreamInferenceCost;
 * it does not expose is_byok, so a non-positive cost falls back to the upstream cost).
 */
export function costOf(result: { providerMetadata?: unknown }): number {
  const usage = (result.providerMetadata as { openrouter?: { usage?: Record<string, unknown> } } | undefined)?.openrouter?.usage;
  if (!usage) return 0;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const cost = num(usage.cost);
  if (cost !== undefined && cost > 0) return cost;
  const upstream = num((usage.costDetails as { upstreamInferenceCost?: unknown } | undefined)?.upstreamInferenceCost);
  return upstream ?? cost ?? 0;
}
