// Recreates the dedicated E2E database and empties the E2E uploads directory.
// Runs inside the Playwright webServer command, i.e. before `next build` / `next start`.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setup } from "../../scripts/db-setup.mjs";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const dbPath = path.resolve(appRoot, process.env.DATABASE_PATH ?? "data/e2e.db");
const uploads = path.resolve(appRoot, process.env.UPLOADS_DIR ?? "data/e2e-uploads");

for (const suffix of ["", "-wal", "-shm", "-journal"]) fs.rmSync(`${dbPath}${suffix}`, { force: true });
fs.rmSync(uploads, { recursive: true, force: true });
fs.mkdirSync(uploads, { recursive: true });
setup(dbPath, { quiet: true });
console.log(`E2E: baza ${dbPath} odtworzona, katalog ${uploads} pusty`);
