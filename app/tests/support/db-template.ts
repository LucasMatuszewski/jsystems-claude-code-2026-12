import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setup } from "../../scripts/db-setup.mjs";

const appRoot = path.resolve(__dirname, "..", "..");
const repoRoot = path.resolve(appRoot, "..");
const inputs = [
  ...fs
    .readdirSync(path.join(appRoot, "db", "migrations"))
    .sort()
    .map((f) => path.join(appRoot, "db", "migrations", f)),
  path.join(repoRoot, "course-materials", "exercise-data", "schema.sql"),
  ...["products", "customers", "orders", "order_items", "complaints"].map((t) =>
    path.join(repoRoot, "course-materials", "exercise-data", "csv", `${t}.csv`),
  ),
];

function templatePath(): string {
  const h = crypto.createHash("sha256");
  for (const f of inputs) h.update(path.basename(f)).update(fs.readFileSync(f));
  return path.join(os.tmpdir(), `lab-template-${h.digest("hex").slice(0, 16)}.db`);
}

function ensureTemplate(): string {
  const target = templatePath();
  if (fs.existsSync(target)) return target;
  // Build in a unique temp dir, then atomically rename (safe for parallel workers).
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "lab-template-build-"));
  try {
    const built = path.join(work, "lab.db");
    setup(built, { quiet: true });
    try {
      fs.renameSync(built, target);
    } catch (err) {
      if (!fs.existsSync(target)) throw err; // another worker won the race
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  return target;
}

/** Copies the (once-built) migrated template DB to a unique file. */
export function createTestDb(): { path: string; cleanup(): void } {
  const template = ensureTemplate();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lab-test-"));
  const file = path.join(dir, "lab.db");
  fs.copyFileSync(template, file);
  return {
    path: file,
    cleanup() {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
