// Deletes the database and uploaded photos, then rebuilds (ADR-003 section 3.1).
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { setup } from "./db-setup.mjs";
import { defaultDbPath } from "./db-migrate.mjs";

export function reset(dbPath) {
  for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(dbPath + suffix, { force: true });
  fs.rmSync(path.join(path.dirname(dbPath), "uploads"), { recursive: true, force: true });
  return setup(dbPath);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  console.warn("UWAGA: usuwam bazę danych i wgrane zdjęcia – wszystkie zgłoszenia zostaną utracone.");
  reset(defaultDbPath());
}
