// Applies pending forward-only SQL migrations (ADR-003 section 3.2).
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function listMigrations(migrationsDir) {
  return fs
    .readdirSync(migrationsDir)
    .map((file) => {
      const m = /^(\d+)_(.+)\.sql$/.exec(file);
      return m ? { version: Number(m[1]), name: m[2], file } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.version - b.version);
}

/** Applies every migration newer than schema_migrations; returns applied versions. */
export function migrate(dbPath, migrationsDir) {
  const db = new DatabaseSync(dbPath);
  const applied = [];
  try {
    db.exec("PRAGMA foreign_keys = ON");
    db.exec(
      "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)",
    );
    const done = new Set(db.prepare("SELECT version FROM schema_migrations").all().map((r) => r.version));
    for (const m of listMigrations(migrationsDir)) {
      if (done.has(m.version)) continue;
      const sql = fs.readFileSync(path.join(migrationsDir, m.file), "utf-8");
      db.exec("BEGIN");
      try {
        db.exec(sql);
        db.prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)").run(
          m.version,
          m.name,
          new Date().toISOString(),
        );
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw new Error(`Migracja ${m.file} nie powiodła się: ${err.message}`);
      }
      applied.push(m.version);
    }
  } finally {
    db.close();
  }
  return applied;
}

export function defaultDbPath() {
  return path.resolve(appRoot, process.env.DATABASE_PATH || "data/lab.db");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const dbPath = defaultDbPath();
  if (!fs.existsSync(dbPath)) {
    console.error("Brak bazy danych. Uruchom npm run db:setup");
    process.exit(1);
  }
  const applied = migrate(dbPath, path.join(appRoot, "db", "migrations"));
  console.log(applied.length ? `Zastosowano migracje: ${applied.join(", ")}` : "Baza jest aktualna.");
}
