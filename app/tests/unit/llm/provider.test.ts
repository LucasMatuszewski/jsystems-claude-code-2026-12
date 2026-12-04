import { describe, expect, it } from "vitest";
import { costOf, createModels } from "@/server/llm/provider/core";

describe("costOf", () => {
  const o = (usage: unknown) => ({ providerMetadata: { openrouter: { usage } } });
  it("reads usage.cost", () => expect(costOf(o({ cost: 0.0123 }))).toBe(0.0123));
  it("falls back to upstream inference cost when cost is 0 (BYOK)", () =>
    expect(costOf(o({ cost: 0, costDetails: { upstreamInferenceCost: 0.004 } }))).toBe(0.004));
  it("returns 0 when nothing is exposed", () => {
    expect(costOf({})).toBe(0);
    expect(costOf({ providerMetadata: { openrouter: {} } })).toBe(0);
  });
});

describe("createModels", () => {
  it("exposes configured ids", () => {
    const m = createModels({ openrouterApiKey: "k", visionModel: "a/v", agentModel: "a/g", agentReasoningEffort: "low" });
    expect(m.ids).toEqual({ vision: "a/v", agent: "a/g" });
    expect(m.agentReasoningEffort).toBe("low");
  });
});
