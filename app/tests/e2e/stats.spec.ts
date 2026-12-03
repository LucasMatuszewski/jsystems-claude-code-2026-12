import path from "node:path";
import { createCaseRepository } from "../../src/server/db/case-repository";
import { expect, test } from "./fixtures";

// Statistics of overrides (PRD AC-50…). The case is seeded through the repository (no model cost, as case-view.spec does);
// the decision itself is made through the real UI flow and the real /api/cases/:id/decision endpoint.
const DB_PATH = path.resolve(process.env.DATABASE_PATH ?? "data/e2e.db");

test("statystyki nadpisań: pusty zakres z przeszłości, a po zamknięciu sprawy bieżący miesiąc pokazuje ≥ 1", async ({ page }) => {
  await page.goto("/stats/overrides?from=2026-01-01&to=2026-01-31");
  await expect(page.getByRole("heading", { name: "Statystyki nadpisań", level: 1 })).toBeVisible();
  await expect(page.getByText("Brak zamkniętych spraw w wybranym okresie")).toBeVisible();

  const repo = createCaseRepository(DB_PATH);
  let caseId: string;
  try {
    caseId = repo.createCase({
      type: "complaint",
      orderId: null,
      orderVerified: false,
      productId: null,
      category: "headphones",
      modelName: "Model testowy",
      purchaseDateForm: "2026-03-01",
      purchaseDateEffective: "2026-03-01",
      purchaseDateSource: "form",
      reasonCategory: "manufacturing defect",
      description: "Słuchawki przestały działać.",
      businessDate: "2026-07-01",
    });
    const { assessmentId } = repo.startAssessment(caseId, { trigger: "initial", photoId: null });
    repo.finishAssessment(assessmentId, { routingStatus: "requires_human", routingReasons: [], flags: [] });
  } finally {
    repo.close();
  }

  await page.goto(`/cases/${caseId}`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Zmień decyzję" }).click();
  await page.getByRole("radio").first().check();
  await page.getByLabel("Notatka (wymagana)").fill("Odrzucenie po weryfikacji ręcznej w teście E2E.");
  await page.getByRole("button", { name: "Zapisz decyzję" }).click();
  await expect(page.getByRole("region", { name: "Decyzja końcowa" })).toBeVisible();

  await page.goto("/stats/overrides");
  const summary = page.getByRole("region", { name: "Podsumowanie" });
  const closed = summary.locator("div", { hasText: "Zamknięte sprawy" }).locator("p").last();
  await expect(closed).toBeVisible();
  expect(Number((await closed.innerText()).trim())).toBeGreaterThanOrEqual(1);
  await expect(page.getByText("Brak zamkniętych spraw w wybranym okresie")).toHaveCount(0);
});
