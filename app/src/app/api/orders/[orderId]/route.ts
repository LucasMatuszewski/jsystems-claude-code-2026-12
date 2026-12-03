import { getPipelineDeps } from "@/server/pipeline/deps";
import { handleGetOrder } from "@/server/pipeline/handlers";

export const runtime = "nodejs";

export async function GET(_req: Request, ctx: { params: Promise<{ orderId: string }> }): Promise<Response> {
  const { orderId } = await ctx.params;
  return handleGetOrder(getPipelineDeps(), orderId);
}
