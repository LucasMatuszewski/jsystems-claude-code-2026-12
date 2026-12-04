// Analytics chat history read from `analytics_messages` through the reader connection.
import type { DatabaseSync } from "node:sqlite";
import type { UIMessageLike } from "@/server/db/case-repository";

export function loadAnalyticsMessages(reader: DatabaseSync, sessionId: string): UIMessageLike[] {
  const rows = reader
    .prepare("SELECT id, role, parts_json FROM analytics_messages WHERE session_id = ? ORDER BY seq")
    .all(sessionId) as { id: string; role: string; parts_json: string }[];
  return rows.map((r) => ({ id: r.id, role: r.role, parts: JSON.parse(r.parts_json) as unknown[] }));
}

/** Message ids are the table's primary key, so an id stored in any session is taken (PR #2 review). */
export function analyticsMessageIdTaken(reader: DatabaseSync, id: string): boolean {
  return reader.prepare("SELECT 1 FROM analytics_messages WHERE id = ?").get(id) !== undefined;
}
