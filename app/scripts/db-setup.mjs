// Builds data/lab.db from the sample CSVs, then applies migrations. Idempotent (ADR-003 section 3.1).
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { migrate, defaultDbPath } from "./db-migrate.mjs";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(appRoot, "..");
const loader = path.join(repoRoot, "course-materials", "exercise-data", "load-sqlite.mjs");
const migrationsDir = path.join(appRoot, "db", "migrations");
const TABLES = ["products", "customers", "orders", "order_items", "complaints"];

/** Creates the database if absent (loader runs in a temp cwd: it deletes any lab.db in its cwd), then migrates. */
export function setup(dbPath, { quiet = false } = {}) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  fs.mkdirSync(path.join(path.dirname(dbPath), "uploads"), { recursive: true });
  if (!fs.existsSync(dbPath)) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "lab-load-"));
    try {
      const res = spawnSync(process.execPath, [loader], { cwd: tmp, encoding: "utf-8" });
      if (res.status !== 0) throw new Error(`Loader nie powiódł się: ${res.stderr || res.stdout}`);
      fs.copyFileSync(path.join(tmp, "lab.db"), dbPath);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  const applied = migrate(dbPath, migrationsDir);
  const counts = rowCounts(dbPath);
  if (!quiet) {
    for (const [t, n] of Object.entries(counts)) console.log(`${t}: ${n} rows`);
    console.log(applied.length ? `Migracje: ${applied.join(", ")}` : "Migracje: brak nowych");
    console.log(`OK -> ${dbPath}`);
  }
  return { applied, counts };
}

export function rowCounts(dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    return Object.fromEntries(TABLES.map((t) => [t, db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n]));
  } finally {
    db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  setup(defaultDbPath());
}
