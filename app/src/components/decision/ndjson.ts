import type { PipelineEvent } from "@/lib/schemas/pipeline-event";

export type AssessmentOutcome = { ok: true } | { ok: false; message: string };

/** Reads an NDJSON pipeline stream and calls `onEvent` for every complete line. */
async function readNdjson(res: Response, onEvent: (e: PipelineEvent) => void): Promise<void> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const flush = (line: string) => {
    if (!line.trim()) return;
    try {
      onEvent(JSON.parse(line) as PipelineEvent);
    } catch {
      /* ignore a malformed line */
    }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    lines.forEach(flush);
  }
  flush(buffer + decoder.decode());
}

/** POST /api/cases/{id}/assessments, reporting progress events; resolves when the stream ends. */
export async function runAssessment(
  caseId: string,
  mode: "reassess" | "retry",
  onEvent: (e: PipelineEvent) => void,
): Promise<AssessmentOutcome> {
  let res: Response;
  try {
    res = await fetch(`/api/cases/${caseId}/assessments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode }),
    });
  } catch {
    return { ok: false, message: "Brak połączenia z serwerem" };
  }
  if (!res.ok) {
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      return { ok: false, message: body.error?.message ?? "Nie udało się uruchomić analizy" };
    } catch {
      return { ok: false, message: "Nie udało się uruchomić analizy" };
    }
  }
  let failure: string | null = null;
  let finished = false;
  await readNdjson(res, (e) => {
    onEvent(e);
    if (e.type === "error") failure = e.message;
    if (e.type === "done") finished = true;
  });
  if (failure) return { ok: false, message: failure };
  return finished ? { ok: true } : { ok: false, message: "Analiza została przerwana" };
}
