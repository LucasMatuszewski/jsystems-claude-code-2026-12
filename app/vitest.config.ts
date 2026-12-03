import { defineConfig } from "vitest/config";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Cost ledger created by `npm run test:preflight`; used only while younger than 6 h (ADR-006 §3.2).
const ledgerFile = path.join(os.tmpdir(), "decision-copilot-ledger.json");
if (fs.existsSync(ledgerFile) && Date.now() - fs.statSync(ledgerFile).mtimeMs < 6 * 3600_000) {
  process.env.COST_LEDGER_FILE = ledgerFile;
} else {
  delete process.env.COST_LEDGER_FILE;
}

const capture = process.env.RECORD_MODE === "capture";
const requireLedger = path.resolve(__dirname, "tests/support/cost-ledger/require-ledger.ts");

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    // Root-only option in Vitest 5. Needed while the eval project has no files (T21).
    passWithNoTests: true,
    projects: [
      {
        extends: true,
        test: { name: "unit", include: ["tests/unit/**/*.test.ts"], environment: "node" },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          environment: "node",
          testTimeout: capture ? 180_000 : 30_000,
          setupFiles: capture ? [requireLedger] : [],
        },
      },
      {
        extends: true,
        test: {
          name: "eval",
          include: ["tests/eval/**/*.test.ts"],
          environment: "node",
          testTimeout: 180_000,
          maxConcurrency: 4,
          fileParallelism: false,
          setupFiles: [requireLedger],
        },
      },
    ],
  },
});
