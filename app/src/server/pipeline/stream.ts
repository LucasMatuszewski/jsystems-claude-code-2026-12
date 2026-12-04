// NDJSON response for pipeline events. ADR-000 §6: the pipeline is not tied to the client connection.
import type { PipelineEvent } from "@/lib/schemas/pipeline-event";

export function ndjsonResponse(start: (emit: (e: PipelineEvent) => void) => Promise<unknown>): Response {
  const encoder = new TextEncoder();
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const emit = (e: PipelineEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
        } catch {
          closed = true;
        }
      };
      // The promise is deliberately not awaited by the stream: it finishes even when the client is gone.
      void start(emit)
        .catch((err: unknown) => {
          console.error("[pipeline] stream error:", err instanceof Error ? err.message : String(err));
          emit({ type: "error", stage: null, code: "PIPELINE_FAILED", message: "Analiza nie powiodła się" });
        })
        .finally(() => {
          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {
              /* already closed */
            }
          }
        });
    },
    cancel() {
      closed = true;
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
