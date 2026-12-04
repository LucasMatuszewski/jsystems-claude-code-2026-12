import { getPipelineDeps } from "@/server/pipeline/deps";
import { handleAssessment } from "@/server/pipeline/handlers";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await ctx.params;
  return handleAssessment(getPipelineDeps(), id, req);
}
