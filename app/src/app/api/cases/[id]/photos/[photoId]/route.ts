import { getPipelineDeps } from "@/server/pipeline/deps";
import { handlePhoto } from "@/server/pipeline/handlers";

export const runtime = "nodejs";

export async function GET(req: Request, ctx: { params: Promise<{ id: string; photoId: string }> }): Promise<Response> {
  const { id, photoId } = await ctx.params;
  return handlePhoto(getPipelineDeps(), id, photoId, new URL(req.url).searchParams.get("variant"));
}
