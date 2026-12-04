// Retry detection for useChat `regenerate()`: it resends the last user message with the same id (ADR-001 section 3.6).
type StoredLike = { id: string; role: string; parts: unknown };
type Part = { type?: unknown; text?: unknown };

// Chat photo messages store this marker text next to the file reference; the client never sends it.
const PHOTO_MARKER = /^\[Zdjęcie dodane: /;

const textsOf = (parts: unknown): string[] =>
  (Array.isArray(parts) ? parts : [])
    .filter((p): p is { type: "text"; text: string } => (p as Part).type === "text" && typeof (p as Part).text === "string")
    .map((p) => p.text)
    .filter((t) => !PHOTO_MARKER.test(t));

/**
 * True only when the incoming user message is the LAST stored message, that one is a user message and the text parts are
 * identical. Any other stored id (older message, other role, other content) stays a duplicate and must be refused.
 */
export function isRetryOfLastUserMessage(stored: StoredLike[], incoming: StoredLike): boolean {
  const last = stored[stored.length - 1];
  if (!last || last.id !== incoming.id || last.role !== "user" || incoming.role !== "user") return false;
  const a = textsOf(last.parts);
  const b = textsOf(incoming.parts);
  return a.length === b.length && a.every((t, i) => t === b[i]);
}
