import "server-only";
import { withCostLedger } from "@/server/cost-ledger";

export * from "./core";

/** Fetch for production use: charged to the test cost ledger only when COST_LEDGER_FILE is set. */
export function getJevFetch(): typeof fetch {
  return process.env.COST_LEDGER_FILE ? withCostLedger(fetch) : fetch;
}
