// Prints the cost ledger total and entry counts per kind/model at the end of `npm test`.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const file = process.env.COST_LEDGER_FILE || path.join(os.tmpdir(), "decision-copilot-ledger.json");
if (!fs.existsSync(file)) {
  console.log(`Brak rejestru kosztów (${file}).`);
  process.exit(0);
}
const ledger = JSON.parse(fs.readFileSync(file, "utf8"));
const groups = new Map();
let total = 0;
for (const e of ledger.entries) {
  total += e.costUsd;
  const k = `${e.kind} ${e.model || "(nieznany model)"}`;
  const g = groups.get(k) ?? { count: 0, cost: 0, unknown: 0 };
  g.count++;
  g.cost += e.costUsd;
  if (e.costUnknown) g.unknown++;
  groups.set(k, g);
}
console.log(`Koszt testów: ${total.toFixed(6)} USD z limitu ${ledger.capUsd} USD, wpisów: ${ledger.entries.length} (run ${ledger.runId})`);
for (const [k, g] of groups) {
  console.log(`  ${k}: ${g.count} wywołań, ${g.cost.toFixed(6)} USD${g.unknown ? `, ${g.unknown} bez kosztu` : ""}`);
}
