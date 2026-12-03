import { PipelineEventSchema, type PipelineEvent } from "@/lib/schemas/pipeline-event";

/** Reads an NDJSON pipeline response line by line and calls `onEvent` for every valid event. */
export async function readPipelineStream(res: Response, onEvent: (e: PipelineEvent) => void): Promise<void> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const flush = (line: string) => {
    if (!line.trim()) return;
    try {
      const parsed = PipelineEventSchema.safeParse(JSON.parse(line));
      if (parsed.success) onEvent(parsed.data);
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
