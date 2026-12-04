import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, type Locator, type Page } from "@playwright/test";

export const BUSINESS_DATE = "2026-07-01";
export const EXAMPLE_IMAGES = path.resolve(__dirname, "..", "..", "..", "assets", "example-images");
export const photo = (name: string) => path.join(EXAMPLE_IMAGES, name);
export const E2E_DB = path.resolve(__dirname, "..", "..", "data", "e2e.db");

/** Calendar days between two YYYY-MM-DD strings (test arithmetic only). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function countComplaints(): number {
  const db = new DatabaseSync(E2E_DB, { readOnly: true });
  try {
    return (db.prepare("SELECT COUNT(*) AS n FROM complaints").get() as { n: number }).n;
  } finally {
    db.close();
  }
}

/** Opens /cases/new and waits for hydration (input typed before React attaches its handlers is lost). */
export async function openNewCase(page: Page): Promise<void> {
  await page.goto("/cases/new");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { name: "Nowa sprawa", level: 1 })).toBeVisible();
}

/** Fills the order number and waits until the order lookup has filled the form. */
export async function fillOrder(page: Page, orderId: string, model: string): Promise<void> {
  const order = page.getByLabel("Numer zamówienia");
  await order.fill(orderId);
  await order.blur();
  await expect(page.getByLabel("Model")).toHaveValue(model);
}

/** Submits the form, waits for the pipeline to finish and returns the case id from the URL. */
export async function submitAndWaitForCase(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Analizuj sprawę" }).click();
  await expect(page.getByRole("region", { name: "Postęp analizy" })).toBeVisible();
  await expect(page.locator("[data-stage]")).toHaveCount(4);
  await expect(page).toHaveURL(/\/cases\/(?!new$)[^/]+$/, { timeout: 170_000 });
  return new URL(page.url()).pathname.split("/").pop() as string;
}

export const chatRegion = (page: Page): Locator => page.getByRole("region", { name: "Czat ze sprawą" });
export const decisionPanel = (page: Page): Locator => page.getByRole("complementary", { name: "Panel decyzji" });

/** Sends a chat message and waits for the streamed answer to finish. */
export async function sendChat(page: Page, text: string): Promise<void> {
  const chat = chatRegion(page);
  const box = page.getByRole("textbox", { name: "Wiadomość do agenta" });
  await expect(box).toBeEnabled();
  await box.fill(text);
  await page.getByRole("button", { name: "Wyślij" }).click();
  await expect(chat.getByText(text, { exact: false }).first()).toBeVisible();
  await expect(chat.locator("[aria-busy]")).toHaveAttribute("aria-busy", "false", { timeout: 150_000 });
  await expect(page.getByText("Agent analizuje…")).toHaveCount(0);
}

export type AuditRow = { id: number; session_id: string; attempt: number; sql_text: string; status: string; reason_code: string | null };

/** analytics_audit_log rows with id above `afterId` (read-only connection to the E2E database). */
export function analyticsAuditRows(afterId = 0): AuditRow[] {
  const db = new DatabaseSync(E2E_DB, { readOnly: true });
  try {
    return db
      .prepare("SELECT id, session_id, attempt, sql_text, status, reason_code FROM analytics_audit_log WHERE id > ? ORDER BY id")
      .all(afterId) as AuditRow[];
  } finally {
    db.close();
  }
}

export const lastAuditId = (): number => analyticsAuditRows().at(-1)?.id ?? 0;

/** Number of distinct suppliers in products, read from the E2E database (expected value for AC happy path). */
export function countSuppliers(): number {
  const db = new DatabaseSync(E2E_DB, { readOnly: true });
  try {
    return (db.prepare("SELECT COUNT(DISTINCT supplier) AS n FROM products").get() as { n: number }).n;
  } finally {
    db.close();
  }
}

/** Opens /analytics and waits for hydration. */
export async function openAnalytics(page: Page): Promise<void> {
  await page.goto("/analytics");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { name: "Analityka", level: 1 })).toBeVisible();
}

/** Types a question into the analytics chat, sends it and waits until the streamed answer finished. */
export async function askAnalytics(page: Page, text: string): Promise<void> {
  const box = page.getByRole("textbox", { name: "Pytanie do analityka" });
  await expect(box).toBeEnabled();
  await box.fill(text);
  await page.getByRole("button", { name: "Wyślij" }).click();
  await expect(page.getByText(text, { exact: false }).first()).toBeVisible();
  await expect(page.locator("[aria-busy]").first()).toHaveAttribute("aria-busy", "false", { timeout: 150_000 });
  await expect(page.getByText("Agent analizuje…")).toHaveCount(0);
}
