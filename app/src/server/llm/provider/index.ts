import "server-only";
import { getConfig } from "@/server/config";
import { withCostLedger } from "@/server/cost-ledger";
import { createModels, type Models } from "./core";

export * from "./core";

let cached: Models | undefined;

/** Memoised models from process config. Test runs (COST_LEDGER_FILE set) charge real calls to the ledger. */
export function getModels(): Models {
  if (!cached) {
    const fetchImpl = process.env.COST_LEDGER_FILE ? withCostLedger(globalThis.fetch) : globalThis.fetch;
    cached = createModels(getConfig(), { fetch: fetchImpl });
  }
  return cached;
}
