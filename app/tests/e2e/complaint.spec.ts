import { expect, test } from "./fixtures";
import {
  BUSINESS_DATE,
  chatRegion,
  daysBetween,
  decisionPanel,
  fillOrder,
  openNewCase,
  photo,
  sendChat,
  submitAndWaitForCase,
} from "./helpers";

// E2E-1 (ADR-006 §3.4): Nexon X15, order 3586 (completed, single item, 2025-11-22: inside batch window and warranty).
const ORDER_ID = "3586";
const ORDER_DATE = "2025-11-22";

test("E2E-1 reklamacja: formularz, pipeline, panel, czat, decyzja, zamknięcie", async ({ page }) => {
  await openNewCase(page);
  await page.getByRole("radio", { name: "Reklamacja" }).check();
  await fillOrder(page, ORDER_ID, "Nexon X15");
  await expect(page.getByLabel("Data zakupu")).toHaveValue(ORDER_DATE);
  await page.getByLabel("Kategoria przyczyny").selectOption({ label: "problem z baterią" });
  await page.getByLabel("Opis przyczyny").fill("Laptop nagle się wyłącza, mimo że bateria pokazuje jeszcze ponad połowę naładowania.");
  await page.getByLabel("Zdjęcie").setInputFiles(photo("laptop-2.webp"));

  const caseId = await submitAndWaitForCase(page);
  await page.waitForLoadState("networkidle");

  // First message: headings Decyzja / Uzasadnienie / Następne kroki.
  const chat = chatRegion(page);
  await expect(chat.getByText("Propozycja decyzji #1")).toBeVisible();
  // "## Decyzja: <wording>" (PRD 9.3 heading + PRD 11.5 decision in the first two lines).
  await expect.soft(chat.getByRole("heading", { name: /^Decyzja: \S/ }).first()).toBeVisible({ timeout: 5_000 });
  for (const heading of ["Uzasadnienie", "Następne kroki"]) {
    // Soft: a missing heading fails the test at the end, but the rest of the flow is still exercised.
    await expect.soft(chat.getByRole("heading", { name: heading, exact: true })).toBeVisible({ timeout: 5_000 });
  }

  // Panel: rule results with computed days, Jev rows with percentages.
  const panel = decisionPanel(page);
  const days = daysBetween(ORDER_DATE, BUSINESS_DATE);
  await expect(panel.getByText("Dni od zakupu")).toBeVisible();
  await expect(panel.getByText(`${days} dni`, { exact: true })).toBeVisible();
  await expect(panel.getByText("Gwarancja", { exact: true })).toBeVisible();
  const jevRows = panel.locator("section", { has: page.getByRole("heading", { name: "Oceny Jev" }) }).getByRole("listitem");
  expect(await jevRows.count()).toBeGreaterThanOrEqual(4);
  expect(await jevRows.filter({ hasText: /\d+,\d%/ }).count()).toBeGreaterThanOrEqual(4);

  // Chat question about earlier complaints: streamed, non-empty answer.
  const bubbles = chat.locator('[data-slot="bubble-content"]');
  const before = await bubbles.count();
  await sendChat(page, "Jakie wcześniejsze reklamacje miał ten klient?");
  expect(await bubbles.count()).toBeGreaterThanOrEqual(before + 2);
  expect((await bubbles.last().innerText()).trim().length).toBeGreaterThan(0);
  // A tool trace is asserted only when the model used a tool.
  const traces = await chat.locator('[data-slot="trace-title"]').allInnerTexts();
  for (const t of traces) expect(t).toMatch(/Sprawdz|Nie udało się sprawdzić/);

  // Decision: confirm when offered, otherwise override with a note.
  const confirm = page.getByRole("button", { name: "Zatwierdź" });
  if (await confirm.isVisible()) {
    await confirm.click();
  } else {
    await page.getByRole("button", { name: "Zmień decyzję" }).click();
    await page.getByRole("radio", { name: "Odrzucenie" }).check();
    await page.getByLabel("Notatka (wymagana)").fill("Odrzucenie po ręcznej weryfikacji sprawy.");
    await page.getByRole("button", { name: "Zapisz decyzję" }).click();
  }
  await expect(page.getByRole("region", { name: "Decyzja końcowa" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Wiadomość do agenta" })).toBeDisabled();

  // List shows the final decision.
  await page.goto("/cases");
  await page.waitForLoadState("networkidle");
  const row = page.getByRole("row").filter({ has: page.locator(`a[href="/cases/${caseId}"]`) });
  await expect(row).toContainText(/(Uznanie \/ przyjęcie|Odrzucenie|Częściowy zwrot) \((AI|człowiek)\)/);
});
