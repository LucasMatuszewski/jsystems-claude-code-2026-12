// Preflight for `npm test` / `npm run test:capture` (ADR-006 §3.2, §5).
// Key present -> live auth (GET /api/v1/key) -> remaining credit >= cap -> fresh cost ledger.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

const key = (process.env.OPENROUTER_API_KEY ?? "").trim();
if (!key) {
  console.error("Brak OPENROUTER_API_KEY – testy wymagają prawdziwych endpointów");
  process.exit(1);
}

const capRaw = process.env.TEST_COST_CAP_USD;
const cap = capRaw === undefined || capRaw.trim() === "" ? 1 : Number(capRaw);
if (!Number.isFinite(cap) || cap <= 0) {
  console.error(`Nieprawidłowe TEST_COST_CAP_USD: ${capRaw}`);
  process.exit(1);
}

let res;
try {
  res = await fetch("https://openrouter.ai/api/v1/key", {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(15_000),
  });
} catch (err) {
  console.error(`Nie udało się sprawdzić klucza OpenRouter: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
if (res.status !== 200) {
  console.error(`OpenRouter odrzucił klucz (GET /api/v1/key: HTTP ${res.status})`);
  process.exit(1);
}

const info = await res.json().catch(() => ({}));
const remaining = info?.data?.limit_remaining;
if (typeof remaining === "number" && remaining < cap) {
  console.error(`Pozostały kredyt klucza (${remaining} USD) jest niższy niż limit testów (${cap} USD)`);
  process.exit(1);
}

const ledgerFile = path.join(os.tmpdir(), "decision-copilot-ledger.json");
fs.writeFileSync(
  ledgerFile,
  JSON.stringify({ runId: randomUUID(), capUsd: cap, createdAt: new Date().toISOString(), entries: [] }, null, 2),
);
console.log(`Preflight OK. Limit kosztu testów: ${cap} USD. Rejestr kosztów: ${ledgerFile}`);
