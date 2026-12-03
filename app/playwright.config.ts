import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Real stack (ADR-006 §3.4): production build, dedicated E2E database and uploads dir, real models.
const PORT = 3100;
const DATABASE_PATH = "data/e2e.db";
const UPLOADS_DIR = "data/e2e-uploads";
const BUSINESS_DATE = "2026-07-01";

// Test workers (case-view.spec seeds through the repository) must use the same database as the server.
process.env.DATABASE_PATH = DATABASE_PATH;

// Cost ledger created by `npm run test:preflight`; used only while younger than 6 h (same rule as vitest.config.ts),
// so app-side real calls count against the cost cap.
const ledgerFile = path.join(os.tmpdir(), "decision-copilot-ledger.json");
const ledgerActive = fs.existsSync(ledgerFile) && Date.now() - fs.statSync(ledgerFile).mtimeMs < 6 * 3600_000;

const serverEnv: Record<string, string> = {
  DATABASE_PATH,
  UPLOADS_DIR,
  BUSINESS_DATE,
  ...(ledgerActive ? { COST_LEDGER_FILE: ledgerFile } : {}),
};

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "test-results",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: "list",
  timeout: 180_000,
  expect: { timeout: 30_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1440, height: 900 },
    locale: "pl-PL",
    timezoneId: "Europe/Warsaw",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    // The empty-database assertion must run before any spec creates cases.
    { name: "empty-db", testMatch: "cases-list.spec.ts", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    {
      name: "chromium",
      testIgnore: "cases-list.spec.ts",
      dependencies: ["empty-db"],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: {
    // reset-db.mjs recreates data/e2e.db and empties the uploads dir before the server starts.
    command: `node tests/e2e/reset-db.mjs && npm run build && npm run start -- -p ${PORT}`,
    url: `http://localhost:${PORT}/cases`,
    reuseExistingServer: false,
    timeout: 300_000,
    env: serverEnv,
    stdout: "ignore",
    stderr: "pipe",
  },
});
