import { getPipelineDeps } from "@/server/pipeline/deps";
import { handleGetCase } from "@/server/pipeline/handlers";

export const runtime = "nodejs";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await ctx.params;
  return handleGetCase(getPipelineDeps(), id);
}
