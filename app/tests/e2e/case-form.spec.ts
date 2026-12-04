import { expect, test, type Page } from "@playwright/test";

// Wait for hydration: input typed before React attaches its handlers is lost.
async function openForm(page: Page) {
  await page.goto("/cases/new");
  await page.waitForLoadState("networkidle");
}

// Real stack, no model calls: only client validation, order lookup and the item picker are exercised.
test.describe("Formularz nowej sprawy", () => {
  test("pusty formularz reklamacji pokazuje polskie błędy wymaganych pól i zdjęcia", async ({ page }) => {
    await openForm(page);
    await expect(page.getByRole("heading", { name: "Nowa sprawa", level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "Analizuj sprawę" }).click();
    await expect(page.getByText("Podaj model sprzętu")).toBeVisible();
    await expect(page.getByText("Opis przyczyny jest wymagany dla reklamacji")).toBeVisible();
    await expect(page.getByText("Wybierz kategorię przyczyny")).toBeVisible();
    await expect(page.getByText("Dodaj zdjęcie sprzętu")).toBeVisible();
    await expect(page).toHaveURL(/\/cases\/new$/);
  });

  test("data zakupu późniejsza niż data biznesowa jest błędem", async ({ page }) => {
    await openForm(page);
    const date = page.getByLabel("Data zakupu");
    await expect(date).toHaveAttribute("max", "2026-07-01");
    await date.fill("2026-12-31");
    await date.blur();
    await expect(page.getByText(/Data zakupu nie może być późniejsza niż data biznesowa/)).toBeVisible();
  });

  test("nieznany numer zamówienia blokuje wysłanie", async ({ page }) => {
    await openForm(page);
    const order = page.getByLabel("Numer zamówienia");
    await order.fill("99999999");
    await order.blur();
    await expect(page.getByText("Nie znaleziono zamówienia o tym numerze")).toBeVisible();
    await expect(page.getByRole("button", { name: "Analizuj sprawę" })).toBeDisabled();
  });

  test("zamówienie z wieloma pozycjami pokazuje wybór produktu", async ({ page }) => {
    await openForm(page);
    const order = page.getByLabel("Numer zamówienia");
    await order.fill("2");
    await order.blur();
    const group = page.getByRole("radiogroup", { name: "Produkt z zamówienia" });
    await expect(group).toBeVisible();
    expect(await group.getByRole("radio").count()).toBeGreaterThan(1);
    await group.getByRole("radio").first().click();
    await expect(page.getByLabel("Model")).not.toHaveValue("");
  });
});
