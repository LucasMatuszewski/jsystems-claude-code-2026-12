import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseConfig, type AppConfig } from "@/server/config/parse";
import { createTestDb } from "../../support/db-template";

export const REPO_ROOT = path.resolve(__dirname, "../../../..");
export const BUSINESS_DATE = "2026-07-01";
/** Completed single-item order of Nexon X15 (product 1), order date 2025-11-22, customer 197. */
export const ORDER_ID = 3586;
export const ORDER_DATE = "2025-11-22";

export function photoBytes(name = "laptop-2.webp"): Buffer {
  return fs.readFileSync(path.join(REPO_ROOT, "assets", "example-images", name));
}

export function testConfig(dbPath: string, uploadsDir: string, extra: Record<string, string> = {}): AppConfig {
  return parseConfig({
    ...process.env,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY ?? "replay",
    BUSINESS_DATE,
    DATABASE_PATH: dbPath,
    UPLOADS_DIR: uploadsDir,
    ...extra,
  });
}

export function setupEnv() {
  const db = createTestDb();
  const uploads = fs.mkdtempSync(path.join(os.tmpdir(), "lab-uploads-"));
  return {
    db,
    uploads,
    cfg: (extra: Record<string, string> = {}) => testConfig(db.path, uploads, extra),
    cleanup() {
      db.cleanup();
      fs.rmSync(uploads, { recursive: true, force: true });
    },
  };
}

export type FormFields = Record<string, string | undefined>;

export function validFields(over: FormFields = {}): FormFields {
  return {
    type: "complaint",
    orderId: String(ORDER_ID),
    category: "laptop",
    modelName: "Nexon X15",
    purchaseDate: ORDER_DATE,
    reasonCategory: "battery issue",
    description: "Laptop wyłącza się nagle przy 25% baterii.",
    ...over,
  };
}

export function makeForm(fields: FormFields, photo?: { bytes: Buffer; name: string; type: string } | null): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) fd.set(k, v);
  const p = photo === undefined ? { bytes: photoBytes(), name: "laptop-2.webp", type: "image/webp" } : photo;
  if (p) fd.set("photo", new File([new Uint8Array(p.bytes)], p.name, { type: p.type }));
  return fd;
}
