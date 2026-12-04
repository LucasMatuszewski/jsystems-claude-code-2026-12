// Analytics chat handler without `server-only` so integration tests can import it. ADR-001 §3.5, §3.6.
import type { DatabaseSync } from "node:sqlite";
import {
  convertToModelMessages,
  createIdGenerator,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  validateUIMessages,
  type UIMessage,
} from "ai";
import { z } from "zod";
import { apiError } from "@/lib/schemas/api-error";
import type { AppConfig } from "@/server/config/parse";
import type { CaseRepository, UIMessageLike } from "@/server/db/case-repository";
import { analyticsPrompt } from "@/server/llm/prompts/analytics-agent";
import type { Models } from "@/server/llm/provider/core";
import { isRetryOfLastUserMessage } from "@/server/llm/retry";
import { analyticsMessageIdTaken, loadAnalyticsMessages } from "./history";
import { createAnalyticsTools } from "./tool";

export type AnalyticsDeps = {
  cfg: Pick<AppConfig, "businessDate" | "databasePath" | "analyticsRowLimit" | "analyticsQueryTimeoutMs">;
  repo: CaseRepository;
  reader: DatabaseSync;
  models: Models;
};

const BodySchema = z.object({
  id: z.string().min(1).max(100),
  message: z.object({
    id: z.string().min(1).max(200),
    role: z.literal("user"),
    // Only text parts: the analytics chat has no attachments, and tool/reasoning parts must never come from the client.
    parts: z.array(z.looseObject({ type: z.literal("text"), text: z.string() })).min(1).max(20),
    metadata: z.unknown().optional(),
  }),
});

const STEP_TIMEOUT_MS = 60_000;

const fail = (status: number, code: string, message: string) => Response.json(apiError(code, message), { status });

type Part = { type: string };
const withoutReasoning = (messages: UIMessage[]): UIMessageLike[] =>
  messages.map((m) => ({ id: m.id, role: m.role, parts: m.parts.filter((p) => (p as Part).type !== "reasoning"), ...(m.metadata != null ? { metadata: m.metadata } : {}) }));

export async function handleAnalyticsChat(deps: AnalyticsDeps, body: unknown): Promise<Response> {
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) return fail(400, "VALIDATION", "Nieprawidłowa wiadomość");
  const sessionId = parsed.data.id;
  const incoming = parsed.data.message;

  const history = loadAnalyticsMessages(deps.reader, sessionId);
  // regenerate() resends the last user message with its id: a retry. Any other stored id is a duplicate (T25 F4).
  const isRetry = isRetryOfLastUserMessage(history, incoming);
  if (!isRetry && (history.some((m) => m.id === incoming.id) || analyticsMessageIdTaken(deps.reader, incoming.id))) {
    return fail(400, "VALIDATION", "Nieprawidłowa wiadomość");
  }

  const userMessage: UIMessageLike = {
    id: incoming.id,
    role: "user",
    parts: incoming.parts,
    ...(incoming.metadata !== undefined ? { metadata: incoming.metadata } : {}),
  };
  const tools = createAnalyticsTools({
    sessionId,
    repo: deps.repo,
    guard: { dbPath: deps.cfg.databasePath, rowLimit: deps.cfg.analyticsRowLimit, timeoutMs: deps.cfg.analyticsQueryTimeoutMs },
  });

  let validated: UIMessage[];
  try {
    validated = await validateUIMessages<UIMessage>({ messages: isRetry ? history : [...history, userMessage], tools });
  } catch (err) {
    console.error("[analytics] message validation failed:", err instanceof Error ? err.message : String(err));
    return fail(400, "VALIDATION", "Nieprawidłowa wiadomość");
  }

  if (!isRetry) deps.repo.appendAnalyticsMessages(sessionId, [userMessage]);

  const modelMessages = await convertToModelMessages(validated, { tools });

  const result = streamText({
    model: deps.models.agent,
    instructions: analyticsPrompt(deps.cfg.businessDate, deps.cfg.analyticsRowLimit),
    messages: modelMessages,
    tools,
    stopWhen: isStepCount(4),
    providerOptions: { openrouter: { reasoning: { effort: "low", exclude: true } } },
    abortSignal: AbortSignal.timeout(STEP_TIMEOUT_MS),
    maxRetries: 2,
    // Sequential tool calls: the attempt cap (tool.ts) must not depend on concurrency.
    toolCallConcurrency: 1,
  });

  // Consume the stream on the server (no await) so onEnd runs and the reply is stored even if the client disconnects.
  void result.consumeStream();

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      tools,
      originalMessages: validated,
      generateMessageId: createIdGenerator({ prefix: "msg", size: 16 }),
      sendReasoning: false,
      onError: (err) => {
        console.error("[analytics] provider error:", err instanceof Error ? err.message : String(err));
        return "Nie udało się uzyskać odpowiedzi asystenta. Spróbuj ponownie.";
      },
      onEnd: ({ messages }) => {
        deps.repo.appendAnalyticsMessages(sessionId, withoutReasoning(messages));
      },
    }),
  });
}
