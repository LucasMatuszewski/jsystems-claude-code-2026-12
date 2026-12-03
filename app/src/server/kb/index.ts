import "server-only";
import { getConfig } from "@/server/config";
import { loadKb, type Kb } from "./core";

export * from "./core";

let cached: Kb | undefined;

/** Memoised knowledge base built from the configured kb and known-issues paths. */
export function getKb(): Kb {
  if (!cached) {
    const c = getConfig();
    cached = loadKb(c.kbDir, c.knownIssuesPath);
  }
  return cached;
}
