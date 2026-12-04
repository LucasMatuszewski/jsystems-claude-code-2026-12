// Case chat handler without `server-only` so integration tests can import it. ADR-001 §3.4, §3.6.
import fs from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import path from "node:path";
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
import type { CaseType } from "@/lib/schemas";
import type { AppConfig } from "@/server/config/parse";
import { uuidv7 } from "@/server/db/ids";
import type { CaseRepository, UIMessageLike } from "@/server/db/case-repository";
import { chatMessageIdTaken, getCaseDetail, type CaseDetail } from "@/server/db/read-queries";
import { decodeDataUrl, ImageError, processImage, storePhoto } from "@/server/images/core";
import type { Kb } from "@/server/kb/core";
import { isRetryOfLastUserMessage } from "@/server/llm/retry";
import { chatPrompt } from "@/server/llm/prompts/chat-case";
import type { Models } from "@/server/llm/provider/core";
import { createCaseTools } from "@/server/llm/tools/core";
import type { Policies } from "@/server/policies/core";

export type ChatDeps = {
  cfg: Pick<AppConfig, "uploadsDir">;
  repo: CaseRepository;
  reader: DatabaseSync;
  kb: Kb;
  policies: Policies;
  models: Models;
};

const BodySchema = z.object({
  id: z.string().min(1),
  message: z.object({
    id: z.string().min(1).max(200),
    role: z.literal("user"),
    // Only text and file parts: tool, data and reasoning parts must never come from the client (PR #2 review).
    parts: z
      .array(
        z.discriminatedUnion("type", [
          z.object({ type: z.literal("text"), text: z.string() }),
          z.object({ type: z.literal("file"), mediaType: z.string(), url: z.string(), filename: z.string().optional() }),
        ]),
      )
      .min(1)
      .max(20),
    metadata: z.unknown().optional(),
  }),
});

const STEP_TIMEOUT_MS = 60_000;
const photoRef = (caseId: string, photoId: string) => `/api/cases/${caseId}/photos/${photoId}?variant=model`;
const PHOTO_REF_RE = /^\/api\/cases\/[^/]+\/photos\/([A-Za-z0-9_-]+)\?variant=model$/;

const fail = (status: number, code: string, message: string) => Response.json(apiError(code, message), { status });

type Part = { type: string; [k: string]: unknown };

/** Removes reasoning parts so they are never stored (TAC-001-04). */
export function stripReasoning<M extends { parts: unknown[] }>(messages: M[]): M[] {
  return messages.map((m) => ({ ...m, parts: m.parts.filter((p) => (p as Part).type !== "reasoning") }));
}

function instructionsFor(caseType: CaseType, detail: CaseDetail, kb: Kb, policies: Policies): string {
  const c = detail.case;
  const policy = caseType === "return" ? policies.returns : policies.complaints;
  const card = caseType === "complaint" && c.productId !== null ? kb.cardMarkdown(c.productId) : null;
  const current = detail.assessments.find((a) => a.id === c.currentAssessmentId);
  const dossier = current?.dossier ? JSON.stringify(current.dossier) : null;
  return (
    chatPrompt(caseType) +
    "\n\n# Polityka (wiążące zasady)\n" +
    policy +
    (card ? "\n\n# Karta produktu\n" + card : "") +
    "\n\nDossier bieżącej oceny (JSON):\n" +
    (dossier ?? "brak ukończonej oceny tej sprawy")
  );
}

/** Replaces stored photo references (relative URLs) by the compressed JPEG as a data URL, for the model only. */
function inlinePhotos(messages: UIMessage[], detail: CaseDetail, uploadsDir: string): UIMessage[] {
  const modelPath = new Map(detail.photos.map((p) => [p.id, p.modelPath]));
  return messages.map((m) => ({
    ...m,
    parts: m.parts.map((part) => {
      if (part.type !== "file") return part;
      const match = PHOTO_REF_RE.exec(part.url);
      const rel = match ? modelPath.get(match[1]!) : undefined;
      if (!rel) return part;
      const jpeg = fs.readFileSync(path.join(uploadsDir, rel));
      return { ...part, mediaType: "image/jpeg", url: `data:image/jpeg;base64,${jpeg.toString("base64")}` };
    }),
  })) as UIMessage[];
}

export async function handleCaseChat(deps: ChatDeps, caseId: string, body: unknown): Promise<Response> {
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success || parsed.data.id !== caseId) return fail(400, "VALIDATION", "Nieprawidłowa wiadomość");
  const incoming = parsed.data.message;

  let detail = getCaseDetail(deps.reader, caseId);
  if (!detail) return fail(404, "CASE_NOT_FOUND", "Nie znaleziono sprawy");
  if (detail.case.status === "closed") return fail(409, "CASE_CLOSED", "Sprawa jest już zamknięta");

  // regenerate() resends the last user message with its id: a retry. Any other stored id is a duplicate (T25 F4).
  const isRetry = isRetryOfLastUserMessage(detail.messages, incoming);
  if (!isRetry && (detail.messages.some((m) => m.id === incoming.id) || chatMessageIdTaken(deps.reader, incoming.id))) {
    return fail(400, "VALIDATION", "Nieprawidłowa wiadomość");
  }

  // At most one image per message; any other file part is refused.
  const parts = incoming.parts as Part[];
  const files = parts.filter((p) => p.type === "file");
  const images = files.filter((p) => typeof p.mediaType === "string" && p.mediaType.startsWith("image/"));
  if (files.length !== images.length) return fail(400, "UNSUPPORTED_ATTACHMENT", "Dozwolone są tylko zdjęcia");
  if (images.length > 1) return fail(400, "TOO_MANY_PHOTOS", "Dodaj najwyżej jedno zdjęcie w wiadomości");

  // A retry reuses the stored message (its photo is already saved): nothing is processed or stored again.
  let storedParts: Part[] = isRetry ? (detail.messages[detail.messages.length - 1]!.parts as Part[]) : parts;
  if (!isRetry && images.length === 1) {
    const decoded = typeof images[0]!.url === "string" ? decodeDataUrl(images[0]!.url) : null;
    if (!decoded) return fail(400, "VALIDATION", "Nieprawidłowe zdjęcie");
    try {
      const img = await processImage(decoded.bytes);
      const photoId = uuidv7();
      const stored = await storePhoto(path.resolve(deps.cfg.uploadsDir), caseId, photoId, img);
      deps.repo.addPhoto(caseId, {
        id: photoId,
        source: "chat",
        originalPath: stored.originalPath,
        modelPath: stored.modelPath,
        detectedFormat: img.detectedFormat,
        originalBytes: img.originalBytes,
        modelBytes: img.modelBytes,
        width: img.width,
        height: img.height,
      });
      storedParts = parts.flatMap((p) =>
        p === images[0]
          ? [
              { type: "text", text: `[Zdjęcie dodane: ${photoId}]` },
              { type: "file", mediaType: "image/jpeg", url: photoRef(caseId, photoId) },
            ]
          : [p],
      );
      detail = getCaseDetail(deps.reader, caseId) ?? detail;
    } catch (err) {
      if (err instanceof ImageError) return fail(err.httpStatus, err.code, err.messagePl);
      throw err;
    }
  }

  const userMessage: UIMessageLike = {
    id: incoming.id,
    role: "user",
    parts: storedParts,
    ...(incoming.metadata !== undefined ? { metadata: incoming.metadata } : {}),
  };
  const tools = createCaseTools({ reader: deps.reader, kb: deps.kb });

  let validated: UIMessage[];
  try {
    const history = detail.messages
      .filter((m) => m.id !== userMessage.id)
      .map((m) => ({ id: m.id, role: m.role, parts: m.parts, ...(m.metadata != null ? { metadata: m.metadata } : {}) }));
    validated = await validateUIMessages<UIMessage>({ messages: [...history, userMessage], tools });
  } catch (err) {
    console.error("[chat] message validation failed:", err instanceof Error ? err.message : String(err));
    return fail(400, "VALIDATION", "Nieprawidłowa wiadomość");
  }

  if (!isRetry) deps.repo.appendMessages(caseId, [userMessage]);

  const modelMessages = await convertToModelMessages(inlinePhotos(validated, detail, path.resolve(deps.cfg.uploadsDir)), { tools });

  const result = streamText({
    model: deps.models.agent,
    instructions: instructionsFor(detail.case.type, detail, deps.kb, deps.policies),
    messages: modelMessages,
    tools,
    stopWhen: isStepCount(5),
    providerOptions: { openrouter: { reasoning: { effort: "low", exclude: true } } },
    abortSignal: AbortSignal.timeout(STEP_TIMEOUT_MS),
    maxRetries: 2,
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
        console.error("[chat] provider error:", err instanceof Error ? err.message : String(err));
        return "Nie udało się uzyskać odpowiedzi asystenta. Spróbuj ponownie.";
      },
      onEnd: ({ messages }) => {
        deps.repo.saveMessages(caseId, stripReasoning(messages) as UIMessageLike[]);
      },
    }),
  });
}
