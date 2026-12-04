import { expect, test } from "./fixtures";
import { BUSINESS_DATE, daysBetween, decisionPanel, fillOrder, openNewCase, photo, submitAndWaitForCase } from "./helpers";

// E2E-2 (ADR-006 §3.4): order 4918 (Quantix Ultra 11, completed, single item) bought 2026-06-21 = 10 days before the
// business date (found with a read-only query on data/lab.db).
const ORDER_ID = "4918";
const ORDER_DATE = "2026-06-21";

test("E2E-2 zwrot: okno zwrotu 10/14, propozycja, zmiana decyzji, źródło człowiek", async ({ page }) => {
  const days = daysBetween(ORDER_DATE, BUSINESS_DATE);
  expect(days).toBe(10);

  await openNewCase(page);
  await page.locator("label", { hasText: "Zwrot" }).click();
  await expect(page.getByRole("radio", { name: "Zwrot" })).toBeChecked();
  await fillOrder(page, ORDER_ID, "Quantix Ultra 11");
  await page.getByLabel("Kategoria przyczyny").selectOption({ label: "zmiana zdania" });
  await page.getByLabel("Zdjęcie").setInputFiles(photo("phone-1.jpg"));

  const caseId = await submitAndWaitForCase(page);
  await page.waitForLoadState("networkidle");

  const panel = decisionPanel(page);
  const rule = panel.getByRole("listitem").filter({ hasText: "Okno zwrotu" });
  await expect(rule).toContainText("w terminie");
  await expect(rule).toContainText(`${days} / 14 dni`);
  await expect(page.getByText("Propozycja decyzji #1")).toBeVisible();
  await expect(panel.getByText("Proponowana decyzja")).toBeVisible();

  await page.getByRole("button", { name: "Zmień decyzję" }).click();
  await page.getByRole("radio", { name: "Odrzucenie" }).check();
  await page.getByLabel("Notatka (wymagana)").fill("Odrzucenie zwrotu po ręcznej weryfikacji.");
  await page.getByRole("button", { name: "Zapisz decyzję" }).click();
  await expect(page.getByRole("region", { name: "Decyzja końcowa" })).toBeVisible();

  await page.goto("/cases");
  await page.waitForLoadState("networkidle");
  const row = page.getByRole("row").filter({ has: page.locator(`a[href="/cases/${caseId}"]`) });
  await expect(row).toContainText("Odrzucenie (człowiek)");
});
