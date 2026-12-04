// Setup file for projects that make real calls (eval, integration in capture mode).
if (!process.env.COST_LEDGER_FILE) {
  throw new Error("Brak świeżego rejestru kosztów testów. Uruchom npm run test:preflight");
}
