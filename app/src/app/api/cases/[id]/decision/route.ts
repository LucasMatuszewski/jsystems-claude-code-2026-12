import { apiError } from "@/lib/schemas/api-error";
import { getCaseRepository } from "@/server/db/case-repository";
import { handleDecision } from "./handler";

export const runtime = "nodejs";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await ctx.params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json(apiError("BAD_JSON", "Nieprawidłowe żądanie"), { status: 400 });
  }

  const { status, json } = await handleDecision(getCaseRepository(), id, body);
  return Response.json(json, { status });
}
