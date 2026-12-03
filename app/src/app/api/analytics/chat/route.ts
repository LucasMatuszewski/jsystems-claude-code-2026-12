import { apiError } from "@/lib/schemas/api-error";
import { handleAnalyticsChat } from "@/server/analytics";
import { getPipelineDeps } from "@/server/pipeline/deps";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json(apiError("BAD_JSON", "Nieprawidłowe żądanie"), { status: 400 });
  }

  const { cfg, repo, reader, models } = getPipelineDeps();
  return handleAnalyticsChat({ cfg, repo, reader, models }, body);
}
