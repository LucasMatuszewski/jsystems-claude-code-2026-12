import { apiError } from "@/lib/schemas/api-error";
import { handleCaseChat } from "@/server/llm/agent/chat";
import { getPipelineDeps } from "@/server/pipeline/deps";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await ctx.params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json(apiError("BAD_JSON", "Nieprawidłowe żądanie"), { status: 400 });
  }

  return handleCaseChat(getPipelineDeps(), id, body);
}
