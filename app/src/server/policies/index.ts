import "server-only";
import { getConfig } from "@/server/config";
import type { CaseType } from "@/lib/schemas/enums";
import { loadPolicies, policyExcerptFrom, type Policies } from "./core";

export * from "./core";

let cached: Policies | undefined;

/** Memoised policies from the configured directory; throws when a file is missing. */
export function getPolicies(): Policies {
  cached ??= loadPolicies(getConfig().policiesDir);
  return cached;
}

/** 3-6 bullet sentences for Jev state.policy_excerpt. */
export function policyExcerpt(type: CaseType): string[] {
  return policyExcerptFrom(getPolicies(), type);
}
