import path from "node:path";
import { expect, test } from "@playwright/test";
import { createCaseRepository, type CaseRepository } from "../../src/server/db/case-repository";

// Seeds cases directly through the repository (no model calls). The server under test uses the same DATABASE_PATH,
// prepared beforehand with `npm run db:setup` (the server needs the database file when it starts).
const DB_PATH = path.resolve(process.env.DATABASE_PATH ?? "data/e2e-t19.db");

const PROPOSAL_TEXT = "Proponuję uznać reklamację ze względu na wadę fabryczną.";
const SECOND_TEXT = "Dopowiedzenie agenta do sprawy.";

const ENGLISH_CODES = ["requires_human", "ready_to_confirm", "partial_refund", "analysis_error", "COVERED_DEFECT", "WARRANTY.", "RETURN_WINDOW."];

let repo: CaseRepository;
const ids: { human: string; ready: string; closed: string } = { human: "", ready: "", closed: "" };

function seedCase(routing: "ready_to_confirm" | "requires_human"): string {
  const caseId = repo.createCase({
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
  const { assessmentId, seq } = repo.startAssessment(caseId, { trigger: "initial", photoId: null });
  repo.saveStage(assessmentId, "image", {
    description: {
      schema_version: 1,
      photo_usable: true,
      shows_device: true,
      summary_pl: "Opis zdjęcia testowego.",
      confidence_note_pl: "",
      complaint: null,
      return: null,
    },
    visionModel: "test-model",
  });
  repo.saveStage(assessmentId, "rules", {
    results: [
      { ruleCode: "WARRANTY", resultCode: "valid", values: { warrantyEndDate: "2028-03-01", daysLeft: 609, months: 24 }, hardOutcome: null },
      {
        ruleCode: "KNOWN_ISSUE",
        resultCode: "covered_defect",
        values: { issueText: "Znana wada testowa.", cardFile: "x.md", knownIssueRequired: true },
        hardOutcome: null,
      },
    ],
  });
  repo.saveStage(assessmentId, "jev", {
    state: {},
    response: {},
    modelSnapshot: null,
    cost: 0,
    latencyMs: 1,
    judgments: [
      { questionKey: "signs_of_use", questionType: "boolean", value: "yes", probability: 0.734, threshold: 0.8, status: "low_confidence" },
    ],
  });
  repo.saveStage(assessmentId, "agent", {
    proposal: { decision: "accept", message_markdown_pl: PROPOSAL_TEXT },
    model: "test-model",
    cost: 0,
    dossier: {},
  });
  repo.finishAssessment(assessmentId, {
    routingStatus: routing,
    routingReasons: routing === "requires_human" ? [{ code: "JEV_LOW_CONFIDENCE", questionKey: "signs_of_use" }] : [],
    flags: [],
  });
  repo.appendMessages(caseId, [
    {
      id: `m-${assessmentId}`,
      role: "assistant",
      parts: [{ type: "text", text: PROPOSAL_TEXT }],
      metadata: { kind: "proposal", assessmentId, proposalNumber: seq },
    },
    { id: `u-${assessmentId}`, role: "user", parts: [{ type: "text", text: "Dlaczego taka decyzja?" }] },
    { id: `a-${assessmentId}`, role: "assistant", parts: [{ type: "text", text: SECOND_TEXT }] },
  ]);
  return caseId;
}

test.beforeAll(() => {
  repo = createCaseRepository(DB_PATH);
  ids.human = seedCase("requires_human");
  ids.ready = seedCase("ready_to_confirm");
  const toClose = seedCase("ready_to_confirm");
  repo.decide(toClose, { action: "override", decision: "reject", note: "Odrzucenie po weryfikacji ręcznej." });
  ids.closed = toClose;
});

test.afterAll(() => repo.close());

test.describe("Widok sprawy", () => {
  test("sprawa wymagająca człowieka: brak Zatwierdź, jest Zmień decyzję", async ({ page }) => {
    await page.goto(`/cases/${ids.human}`);
    await expect(page.getByRole("button", { name: "Zmień decyzję" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Zatwierdź" })).toHaveCount(0);
    await expect(page.getByText("Propozycja decyzji #1")).toBeVisible();
    await expect(page.getByText("Niska pewność oceny Jev: Ślady użytkowania")).toBeVisible();
  });

  test("sprawa gotowa do zatwierdzenia: jest Zatwierdź", async ({ page }) => {
    await page.goto(`/cases/${ids.ready}`);
    await expect(page.getByRole("button", { name: "Zatwierdź" })).toBeVisible();
  });

  test("HTML z serwera zawiera pierwszą wiadomość (TAC-004-02)", async ({ request }) => {
    const res = await request.get(`/cases/${ids.human}`);
    expect(res.status()).toBe(200);
    expect(await res.text()).toContain(PROPOSAL_TEXT);
  });

  test("zamknięta sprawa: pole czatu wyłączone, brak przycisków decyzji", async ({ page }) => {
    await page.goto(`/cases/${ids.closed}`);
    await expect(page.getByRole("textbox", { name: "Wiadomość do agenta" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Zatwierdź" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Zmień decyzję" })).toHaveCount(0);
    await expect(page.getByText("Odrzucenie po weryfikacji ręcznej.")).toBeVisible();
    await expect(page.getByText("człowiek", { exact: true })).toBeVisible();
  });

  test("brak angielskich kodów w widocznym tekście (TAC-004-04)", async ({ page }) => {
    for (const id of [ids.human, ids.ready, ids.closed]) {
      await page.goto(`/cases/${id}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const text = await page.locator("body").innerText();
      for (const code of ENGLISH_CODES) expect(text).not.toContain(code);
    }
  });

  test("nieistniejąca sprawa pokazuje stronę Nie znaleziono sprawy", async ({ request }) => {
    const res = await request.get("/cases/nie-ma-takiej-sprawy");
    expect(await res.text()).toContain("Nie znaleziono sprawy");
  });
});
