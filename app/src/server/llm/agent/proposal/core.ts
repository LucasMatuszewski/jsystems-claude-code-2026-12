// Decision agent proposal without `server-only` so tests can import it. ADR-001 §3.3, ADR-002 §3.5.
import { generateText, Output } from "ai";
import { ProposalSchema, type Proposal } from "@/lib/schemas/proposal";
import type { CaseDossier } from "@/server/dossier";
import { AGENT_COMPLAINT_INSTRUCTIONS } from "@/server/llm/prompts/agent-complaint";
import { AGENT_RETURN_INSTRUCTIONS } from "@/server/llm/prompts/agent-return";
import { costOf, type Models } from "@/server/llm/provider/core";
import { checkProposal, type ProposalContext, type Violation } from "@/server/routing";

export class AgentError extends Error {
  code = "AGENT_FAILED" as const;
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "AgentError";
  }
}

const TIMEOUT_MS = 60_000;

export type ProposeContext = { policyMarkdown: string; cardMarkdown: string | null; violations?: Violation[] };

export function buildInstructions(d: CaseDossier, ctx: Pick<ProposeContext, "policyMarkdown" | "cardMarkdown">): string {
  const base = d.case.type === "complaint" ? AGENT_COMPLAINT_INSTRUCTIONS : AGENT_RETURN_INSTRUCTIONS;
  return (
    base +
    "\n\n# Polityka (wiążące zasady)\n" +
    ctx.policyMarkdown +
    (ctx.cardMarkdown ? "\n\n# Karta produktu\n" + ctx.cardMarkdown : "")
  );
}

export async function proposeDecision(
  models: Models,
  d: CaseDossier,
  ctx: ProposeContext,
  opts?: { abortSignal?: AbortSignal },
): Promise<{ proposal: Proposal; modelId: string; costUsd: number; latencyMs: number }> {
  const started = Date.now();
  const signals = [AbortSignal.timeout(TIMEOUT_MS), ...(opts?.abortSignal ? [opts.abortSignal] : [])];
  const violationText =
    ctx.violations && ctx.violations.length > 0
      ? "\n\nPoprzednia odpowiedź naruszyła zasady: " + ctx.violations.map((v) => `${v.code} (${v.detail})`).join("; ")
      : "";
  let result;
  try {
    result = await generateText({
      model: models.agent,
      instructions: buildInstructions(d, ctx),
      messages: [
        {
          role: "user",
          content: [{ type: "text", text: "Dossier sprawy (JSON):\n" + JSON.stringify(d) + violationText }],
        },
      ],
      output: Output.object({ schema: ProposalSchema }),
      providerOptions: { openrouter: { reasoning: { effort: models.agentReasoningEffort, exclude: true } } },
      maxRetries: 2,
      abortSignal: AbortSignal.any(signals),
    });
  } catch (err) {
    console.error("[agent] provider error:", err instanceof Error ? err.message : String(err));
    throw new AgentError("Agent nie przygotował propozycji", { cause: err });
  }
  const parsed = ProposalSchema.safeParse(result.output);
  if (!parsed.success) {
    console.error("[agent] invalid structured output:", parsed.error.issues[0]?.message ?? "");
    throw new AgentError("Agent nie przygotował propozycji: nieprawidłowy wynik", { cause: parsed.error });
  }
  return { proposal: parsed.data, modelId: models.ids.agent, costUsd: costOf(result), latencyMs: Date.now() - started };
}

export async function proposeWithCheck(
  models: Models,
  d: CaseDossier,
  ctx: { policyMarkdown: string; cardMarkdown: string | null; checkContext: ProposalContext },
  opts?: { abortSignal?: AbortSignal },
): Promise<{
  proposal: Proposal;
  check: { ok: boolean; violations: Violation[]; regenerated: boolean };
  calls: number;
  modelId: string;
  costUsd: number;
  latencyMs: number;
}> {
  const base = { policyMarkdown: ctx.policyMarkdown, cardMarkdown: ctx.cardMarkdown };
  const first = await proposeDecision(models, d, base, opts);
  let calls = 1;
  let last = first;
  let check = checkProposal(first.proposal, ctx.checkContext);
  let regenerated = false;
  const onlyDeclaredJevConflict = check.violations.every((v) => v.code === "DECISION_VS_JEV");
  if (!check.ok && !onlyDeclaredJevConflict) {
    const second = await proposeDecision(models, d, { ...base, violations: check.violations }, opts);
    calls = 2;
    regenerated = true;
    last = second;
    check = checkProposal(second.proposal, ctx.checkContext);
  }
  return {
    proposal: last.proposal,
    check: { ok: check.ok, violations: check.violations, regenerated },
    calls,
    modelId: last.modelId,
    costUsd: first.costUsd + (calls === 2 ? last.costUsd : 0),
    latencyMs: first.latencyMs + (calls === 2 ? last.latencyMs : 0),
  };
}

export function proposalMessage(
  p: Proposal,
  meta: { id: string; assessmentId: string; seq: number },
): {
  id: string;
  role: "assistant";
  parts: [{ type: "text"; text: string }];
  metadata: { kind: "proposal"; assessmentId: string; proposalNumber: number };
} {
  return {
    id: meta.id,
    role: "assistant",
    parts: [{ type: "text", text: p.message_markdown_pl }],
    metadata: { kind: "proposal", assessmentId: meta.assessmentId, proposalNumber: meta.seq },
  };
}
