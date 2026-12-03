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
