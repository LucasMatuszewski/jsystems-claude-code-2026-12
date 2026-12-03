import { expect, test } from "@playwright/test";

test.describe("Lista spraw", () => {
  test("/ przekierowuje na /cases", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/cases$/);
    await expect(page.getByRole("heading", { name: "Sprawy" })).toBeVisible();
  });

  test("pusta baza pokazuje stan pusty i przycisk Nowa sprawa", async ({ page }) => {
    await page.goto("/cases");
    await expect(page.getByText("Brak spraw. Utwórz pierwszą sprawę.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Nowa sprawa" }).first()).toBeVisible();
  });

  test("nagłówek pokazuje datę biznesową", async ({ page }) => {
    await page.goto("/cases");
    await expect(page.getByText("Data biznesowa: 2026-07-01")).toBeVisible();
  });
});
