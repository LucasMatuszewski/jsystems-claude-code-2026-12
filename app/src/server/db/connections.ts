import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, constants } from "node:sqlite";
import { parseConfig, type AppConfig } from "@/server/config/parse";

const DENIED_FUNCTIONS = new Set(["load_extension", "readfile", "writefile", "edit", "fts3_tokenizer"]);

/** Allows only SELECT-type actions (ADR-003 section 3.3). Everything else is denied at prepare time. */
export function readOnlyAuthorizer(actionCode: number, _p1: string | null, p2: string | null): number {
  switch (actionCode) {
    case constants.SQLITE_SELECT:
    case constants.SQLITE_READ:
    case constants.SQLITE_RECURSIVE:
      return constants.SQLITE_OK;
    case constants.SQLITE_FUNCTION:
      return p2 && DENIED_FUNCTIONS.has(p2.toLowerCase()) ? constants.SQLITE_DENY : constants.SQLITE_OK;
    default:
      return constants.SQLITE_DENY;
  }
}

/** Read-write connection. May be imported only by `case-repository` (TAC-05). */
export function openWriter(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  db.enableDefensive(true);
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA busy_timeout = 5000");
  return db;
}

/** Read-only connection: readOnly flag + query_only + authorizer. */
export function openReader(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec("PRAGMA query_only = ON");
  db.setAuthorizer(readOnlyAuthorizer);
  return db;
}

export function highestMigrationVersion(migrationsDir: string): number {
  const versions = fs
    .readdirSync(migrationsDir)
    .map((f) => /^(\d+)_.+\.sql$/.exec(f)?.[1])
    .filter((v): v is string => v !== undefined)
    .map(Number);
  return versions.length ? Math.max(...versions) : 0;
}

/** Refuses to run against a database that is behind the migration files. */
export function assertMigrationsCurrent(db: DatabaseSync, migrationsDir: string): void {
  const expected = highestMigrationVersion(migrationsDir);
  let current = 0;
  try {
    const row = db.prepare("SELECT MAX(version) AS v FROM schema_migrations").get() as { v: number | null } | undefined;
    current = row?.v ?? 0;
  } catch {
    current = 0;
  }
  if (current !== expected) {
    throw new Error(`Baza danych jest w wersji ${current}, oczekiwana ${expected}. Uruchom npm run db:migrate`);
  }
}

let cachedConfig: AppConfig | undefined;
/** Memoised config. Uses parseConfig directly so these modules stay importable from Vitest (no `server-only`). */
export function dbConfig(): AppConfig {
  cachedConfig ??= parseConfig(process.env);
  return cachedConfig;
}

let reader: DatabaseSync | undefined;
/** Memoised reader on the configured database; verifies migrations on first use. */
export function getReader(): DatabaseSync {
  if (!reader) {
    const cfg = dbConfig();
    const db = openReader(path.resolve(cfg.databasePath));
    try {
      assertMigrationsCurrent(db, cfg.migrationsDir);
    } catch (err) {
      db.close();
      throw err;
    }
    reader = db;
  }
  return reader;
}
