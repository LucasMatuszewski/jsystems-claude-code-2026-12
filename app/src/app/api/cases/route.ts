import { getPipelineDeps } from "@/server/pipeline/deps";
import { handleCreateCase, handleListCases } from "@/server/pipeline/handlers";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: Request): Promise<Response> {
  return handleCreateCase(getPipelineDeps(), req);
}

export async function GET(req: Request): Promise<Response> {
  return handleListCases(getPipelineDeps(), new URL(req.url));
}
