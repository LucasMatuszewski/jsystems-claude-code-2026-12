import { getReader } from "@/server/db/connections";
import { handleOverrideStats } from "./handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request): Response {
  const { status, json } = handleOverrideStats(getReader(), new URL(request.url).searchParams);
  return Response.json(json, { status });
}
