import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { handleOverrideStats } from "@/app/api/stats/overrides/handler";
import { createCaseRepository, type CaseRepository } from "@/server/db/case-repository";
import { openReader } from "@/server/db/connections";
import { createTestDb } from "../../support/db-template";

type StatsResponse = {
  totals: { closedCases: number; overridden: number; percentage: number };
  byType: Group[];
  byReasonCategory: Group[];
  byProduct: Group[];
  bySupplier: Group[];
};

type Group = { key: string; closedCases: number; overridden: number; percentage: number };
type TestProduct = { id: number; name: string; supplier: string };

let testDb: { path: string; cleanup(): void };
let repo: CaseRepository;

beforeEach(() => {
  testDb = createTestDb();
  repo = createCaseRepository(testDb.path);
});

afterEach(() => {
  repo.close();
  testDb.cleanup();
});

function dateOffset(date: string, days: number): string {
  const shifted = new Date(`${date}T00:00:00.000Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

function createClosedCase(input: {
  type: "complaint" | "return";
  reasonCategory: string;
  productId: number | null;
  action: "confirm" | "override";
}): void {
  const caseId = repo.createCase({
    type: input.type,
    orderId: null,
    orderVerified: false,
    productId: input.productId,
    category: "headphones",
    modelName: "Synthetic test model",
    purchaseDateForm: "2026-06-01",
    purchaseDateEffective: "2026-06-01",
    purchaseDateSource: "form",
    reasonCategory: input.reasonCategory,
    description: "Synthetic test case",
    businessDate: "2026-07-01",
  });
  const { assessmentId } = repo.startAssessment(caseId, { trigger: "initial", photoId: null });
  repo.saveStage(assessmentId, "agent", {
    proposal: { decision: "accept", rationale: "synthetic" },
    model: "test-model",
    cost: 0,
    dossier: {},
  });
  repo.finishAssessment(assessmentId, {
    routingStatus: input.action === "confirm" ? "ready_to_confirm" : "requires_human",
    routingReasons: [],
    flags: [],
  });

  if (input.action === "confirm") {
    repo.decide(caseId, { action: "confirm" });
  } else {
    repo.decide(caseId, { action: "override", decision: "reject", note: "Synthetic override note" });
  }
}

function productsFromDifferentSuppliers(): [TestProduct, TestProduct] {
  const db = openReader(testDb.path);
  try {
    const products = db.prepare(
      "SELECT id, name, supplier FROM products WHERE supplier IS NOT NULL ORDER BY id",
    ).all() as TestProduct[];
    const first = products[0];
    const second = products.find((product) => product.supplier !== first?.supplier);
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    return [first!, second!];
  } finally {
    db.close();
  }
}

function requestStats(params: URLSearchParams) {
  const db = openReader(testDb.path);
  try {
    return handleOverrideStats(db, params);
  } finally {
    db.close();
  }
}

describe("GET /api/stats/overrides", () => {
  it("returns totals and splits by type, reason, product, and supplier for the inclusive date range", async () => {
    const [productA, productB] = productsFromDifferentSuppliers();
    const today = new Date().toISOString().slice(0, 10);
    const from = dateOffset(today, -1);
    const to = dateOffset(today, 1);

    createClosedCase({ type: "complaint", reasonCategory: "battery issue", productId: productA.id, action: "confirm" });
    createClosedCase({ type: "complaint", reasonCategory: "screen defect", productId: productB.id, action: "override" });
    createClosedCase({ type: "return", reasonCategory: "changed mind", productId: productA.id, action: "override" });
    createClosedCase({ type: "return", reasonCategory: "performance issues", productId: null, action: "confirm" });
    createClosedCase({ type: "return", reasonCategory: "battery issue", productId: productA.id, action: "confirm" });
    createClosedCase({ type: "return", reasonCategory: "battery issue", productId: productA.id, action: "override" });

    const result = await requestStats(new URLSearchParams({ from, to }));

    expect(result.status).toBe(200);
    const json = result.json as StatsResponse;
    expect(json.totals).toEqual({ closedCases: 6, overridden: 3, percentage: 50 });
    expect(json.byType).toEqual(expect.arrayContaining([
      { key: "complaint", closedCases: 2, overridden: 1, percentage: 50 },
      { key: "return", closedCases: 4, overridden: 2, percentage: 50 },
    ]));
    expect(json.byReasonCategory).toHaveLength(4);
    expect(json.byReasonCategory).toEqual(expect.arrayContaining([
      { key: "battery issue", closedCases: 3, overridden: 1, percentage: 33.3 },
      { key: "screen defect", closedCases: 1, overridden: 1, percentage: 100 },
      { key: "changed mind", closedCases: 1, overridden: 1, percentage: 100 },
      { key: "performance issues", closedCases: 1, overridden: 0, percentage: 0 },
    ]));
    expect(json.byProduct).toHaveLength(3);
    expect(json.byProduct.map((group) => group.key)).toContain("Nieznany produkt");
    expect(json.byProduct.find((group) => group.key === "Nieznany produkt")).toMatchObject({
      closedCases: 1,
      overridden: 0,
      percentage: 0,
    });
    expect(json.bySupplier).toHaveLength(3);
    expect(json.bySupplier.map((group) => group.key)).toContain("Nieznany dostawca");
    expect(json.bySupplier.find((group) => group.key === "Nieznany dostawca")).toMatchObject({
      closedCases: 1,
      overridden: 0,
      percentage: 0,
    });
    expect(json.byProduct.filter((group) => group.key !== "Nieznany produkt")).toHaveLength(2);
    expect(json.bySupplier.filter((group) => group.key !== "Nieznany dostawca")).toHaveLength(2);
    expect(json.byProduct.find((group) => group.key === productA.name)).toMatchObject({
      closedCases: 4,
      overridden: 2,
      percentage: 50,
    });
    expect(json.byProduct.find((group) => group.key === productB.name)).toMatchObject({
      closedCases: 1,
      overridden: 1,
      percentage: 100,
    });
    expect(json.bySupplier.find((group) => group.key === productA.supplier)).toMatchObject({
      closedCases: 4,
      overridden: 2,
      percentage: 50,
    });
    expect(json.bySupplier.find((group) => group.key === productB.supplier)).toMatchObject({
      closedCases: 1,
      overridden: 1,
      percentage: 100,
    });
  });

  it("returns zero totals and empty groups when the date range excludes every decision", async () => {
    createClosedCase({ type: "complaint", reasonCategory: "battery issue", productId: null, action: "override" });

    const result = await requestStats(new URLSearchParams({ from: "2000-01-01", to: "2000-01-31" }));

    expect(result.status).toBe(200);
    expect(result.json).toEqual({
      totals: { closedCases: 0, overridden: 0, percentage: 0 },
      byType: [],
      byReasonCategory: [],
      byProduct: [],
      bySupplier: [],
    });
  });

  it.each([
    ["inverted date range", { from: "2026-12-05", to: "2026-12-04" }],
    ["malformed date", { from: "2026-02-30", to: "2026-03-01" }],
  ])("returns 400 VALIDATION for a %s", async (_description, range) => {
    const result = await requestStats(new URLSearchParams(range));

    expect(result.status).toBe(400);
    expect(result.json).toMatchObject({ error: { code: "VALIDATION", message: expect.any(String) } });
  });
});

describe("override statistic semantics (R4, PRD 4.12 / AC-54): final decision differs from the AI proposal", () => {
  type Decision = "accept" | "reject" | "partial_refund";

  function closeCase(input: { proposal: Decision | null; override?: Decision }): string {
    const caseId = repo.createCase({
      type: "complaint",
      orderId: null,
      orderVerified: false,
      productId: null,
      category: "headphones",
      modelName: "Synthetic test model",
      purchaseDateForm: "2026-06-01",
      purchaseDateEffective: "2026-06-01",
      purchaseDateSource: "form",
      reasonCategory: "battery issue",
      description: "Synthetic test case",
      businessDate: "2026-07-01",
    });
    const { assessmentId } = repo.startAssessment(caseId, { trigger: "initial", photoId: null });
    if (input.proposal) {
      repo.saveStage(assessmentId, "agent", { proposal: { decision: input.proposal, rationale: "synthetic" }, model: "test-model", cost: 0, dossier: {} });
    }
    repo.finishAssessment(assessmentId, {
      routingStatus: input.override ? "requires_human" : "ready_to_confirm",
      routingReasons: [],
      flags: [],
    });
    if (input.override) repo.decide(caseId, { action: "override", decision: input.override, note: "Synthetic override note" });
    else repo.decide(caseId, { action: "confirm" });
    return caseId;
  }

  const today = () => new Date().toISOString().slice(0, 10);
  const wide = () => new URLSearchParams({ from: dateOffset(today(), -1), to: dateOffset(today(), 1) });

  it("an override that keeps the proposed decision is closed but not overridden", async () => {
    closeCase({ proposal: "accept", override: "accept" });
    const json = (await requestStats(wide())).json as StatsResponse;
    expect(json.totals).toEqual({ closedCases: 1, overridden: 0, percentage: 0 });
  });

  it("an override that changes the proposed decision is overridden", async () => {
    closeCase({ proposal: "accept", override: "reject" });
    const json = (await requestStats(wide())).json as StatsResponse;
    expect(json.totals).toEqual({ closedCases: 1, overridden: 1, percentage: 100 });
    expect(json.byType).toEqual([{ key: "complaint", closedCases: 1, overridden: 1, percentage: 100 }]);
  });

  it("a closed case without an AI proposal counts as closed and never as overridden", async () => {
    closeCase({ proposal: null, override: "accept" });
    const json = (await requestStats(wide())).json as StatsResponse;
    expect(json.totals).toEqual({ closedCases: 1, overridden: 0, percentage: 0 });
    expect(json.byReasonCategory).toEqual([{ key: "battery issue", closedCases: 1, overridden: 0, percentage: 0 }]);
  });
});

describe("date range uses Europe/Warsaw calendar days (M5)", () => {
  function setCreatedAt(caseId: string, iso: string): void {
    const writer = new DatabaseSync(testDb.path);
    try {
      writer.prepare("UPDATE decisions SET created_at = ? WHERE case_id = ?").run(iso, caseId);
    } finally {
      writer.close();
    }
  }

  function closedAt(iso: string): void {
    createClosedCase({ type: "complaint", reasonCategory: "battery issue", productId: null, action: "confirm" });
    const db = openReader(testDb.path);
    const { id } = db.prepare("SELECT case_id AS id FROM decisions ORDER BY rowid DESC LIMIT 1").get() as { id: string };
    db.close();
    setCreatedAt(id, iso);
  }

  const closedIn = async (from: string, to: string) =>
    ((await requestStats(new URLSearchParams({ from, to }))).json as StatsResponse).totals.closedCases;

  it("winter: 2026-11-30T23:30Z is 2026-12-01 in Warsaw", async () => {
    closedAt("2026-11-30T23:30:00.000Z");
    expect(await closedIn("2026-12-01", "2026-12-01")).toBe(1);
    expect(await closedIn("2026-11-30", "2026-11-30")).toBe(0);
  });

  it("summer (DST): 2026-06-30T22:30Z is 2026-07-01, and 21:59Z is still 2026-06-30", async () => {
    closedAt("2026-06-30T22:30:00.000Z");
    closedAt("2026-06-30T21:59:00.000Z");
    expect(await closedIn("2026-07-01", "2026-07-01")).toBe(1);
    expect(await closedIn("2026-06-30", "2026-06-30")).toBe(1);
  });

  it("the end day is inclusive up to Warsaw midnight, across the spring DST change", async () => {
    closedAt("2026-03-28T22:59:59.999Z"); // 23:59:59 on 03-28 (UTC+1)
    closedAt("2026-03-28T23:00:00.000Z"); // 00:00 on 03-29
    closedAt("2026-03-29T21:59:59.999Z"); // 23:59:59 on 03-29 (UTC+2)
    closedAt("2026-03-29T22:00:00.000Z"); // 00:00 on 03-30
    expect(await closedIn("2026-03-29", "2026-03-29")).toBe(2);
    expect(await closedIn("2026-03-28", "2026-03-28")).toBe(1);
    expect(await closedIn("2026-03-30", "2026-03-30")).toBe(1);
    expect(await closedIn("2026-03-28", "2026-03-30")).toBe(4);
  });
});
