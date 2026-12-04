import { describe, expect, it } from "vitest";
import { evaluateRules, type KnownIssueInput, type RulesInput } from "@/server/rules";

const BUSINESS = "2026-07-01";

const ITEM = { productId: 7, name: "Nexon X15", category: "laptop" };

function order(over: Partial<NonNullable<RulesInput["order"]>> = {}): NonNullable<RulesInput["order"]> {
  return { id: 100, status: "completed", orderDate: "2026-06-20", items: [ITEM], ...over };
}

function input(over: Partial<RulesInput> = {}): RulesInput {
  return {
    businessDate: BUSINESS,
    caseType: "return",
    reasonCategory: "changed mind",
    form: { purchaseDate: "2026-06-20", category: "laptop", modelName: "Nexon X15" },
    productId: 7,
    order: null,
    knownIssue: null,
    ...over,
  };
}

const card = (over: Partial<KnownIssueInput> = {}): KnownIssueInput => ({
  classification: "covered_defect",
  cardFile: "nexon-x15.md",
  issueTextPl: "Awaria baterii",
  batchWindow: null,
  ...over,
});

function rule(out: ReturnType<typeof evaluateRules>, code: string) {
  const r = out.results.find((x) => x.code === code);
  if (!r) throw new Error(`no result ${code}`);
  return r;
}

describe("RETURN_WINDOW", () => {
  it.each([
    ["2026-06-17", 14, "within", null],
    ["2026-06-16", 15, "expired", "reject"],
    ["2026-07-01", 0, "within", null],
    ["2026-06-30", 1, "within", null],
  ] as const)("purchase %s -> day %i %s", (purchase, days, result, hard) => {
    const out = evaluateRules(input({ form: { purchaseDate: purchase, category: "laptop", modelName: "x" } }));
    const r = rule(out, "RETURN_WINDOW");
    expect(r.result).toBe(result);
    expect(r.hardOutcome).toBe(hard);
    expect(r.values.days).toBe(days);
    expect(r.values.limit).toBe(14);
    expect(out.hardOutcome).toBe(hard);
    expect(out.hardRule).toBe(hard ? "RETURN_WINDOW" : null);
    expect(rule(out, "DAYS_SINCE_PURCHASE").values).toEqual({ days });
  });

  it("reports deadline and days left", () => {
    const out = evaluateRules(input({ form: { purchaseDate: "2026-06-17", category: "laptop", modelName: "x" } }));
    expect(rule(out, "RETURN_WINDOW").values).toMatchObject({ deadline: "2026-07-01", daysLeft: 0 });
    expect(out.dates).toMatchObject({
      businessDate: BUSINESS,
      purchaseDateEffective: "2026-06-17",
      purchaseDateForm: "2026-06-17",
      daysSincePurchase: 14,
      returnDeadline: "2026-07-01",
      returnDaysLeft: 0,
    });
  });

  it("has no WARRANTY or KNOWN_ISSUE for returns", () => {
    const out = evaluateRules(input());
    expect(out.results.map((r) => r.code)).toEqual(["ORDER_CHECK", "PURCHASE_DATE", "DAYS_SINCE_PURCHASE", "RETURN_WINDOW"]);
  });
});

describe("WARRANTY", () => {
  const complaint = (purchase: string, business = BUSINESS) =>
    evaluateRules(
      input({
        businessDate: business,
        caseType: "complaint",
        reasonCategory: "manufacturing defect",
        form: { purchaseDate: purchase, category: "laptop", modelName: "x" },
      }),
    );

  it("valid on the last day", () => {
    const out = complaint("2024-07-01");
    const r = rule(out, "WARRANTY");
    expect(r.result).toBe("valid");
    expect(r.values).toEqual({ warrantyEndDate: "2026-07-01", daysLeft: 0, months: 24 });
    expect(r.hardOutcome).toBeNull();
    expect(out.hardOutcome).toBeNull();
    expect(out.dates.warrantyEndDate).toBe("2026-07-01");
    expect(out.dates.warrantyDaysLeft).toBe(0);
  });

  it("expired one day later", () => {
    const out = complaint("2024-06-30");
    expect(rule(out, "WARRANTY").result).toBe("expired");
    expect(out.hardOutcome).toBe("reject");
    expect(out.hardRule).toBe("WARRANTY");
  });

  it("leap day purchase ends 2026-02-28", () => {
    expect(rule(complaint("2024-02-29", "2026-02-28"), "WARRANTY").result).toBe("valid");
    const late = complaint("2024-02-29", "2026-03-01");
    expect(rule(late, "WARRANTY").result).toBe("expired");
    expect(rule(late, "WARRANTY").values.warrantyEndDate).toBe("2026-02-28");
  });

  it("has no RETURN_WINDOW and orders results", () => {
    const out = complaint("2025-01-01");
    expect(out.results.map((r) => r.code)).toEqual([
      "ORDER_CHECK",
      "PURCHASE_DATE",
      "DAYS_SINCE_PURCHASE",
      "WARRANTY",
      "KNOWN_ISSUE",
    ]);
  });
});

describe("ORDER_CHECK", () => {
  it("not_provided without order", () => {
    const r = rule(evaluateRules(input()), "ORDER_CHECK");
    expect(r.result).toBe("not_provided");
    expect(r.hardOutcome).toBeNull();
    expect(r.values).toEqual({ orderId: null, status: null });
  });

  it.each(["completed", "pending"] as const)("%s is not hard", (status) => {
    const out = evaluateRules(input({ order: order({ status }) }));
    const r = rule(out, "ORDER_CHECK");
    expect(r.result).toBe(status);
    expect(r.values).toEqual({ orderId: 100, status });
    expect(out.hardOutcome).toBeNull();
  });

  it("cancelled rejects and beats a within-window return", () => {
    const out = evaluateRules(input({ order: order({ status: "cancelled" }) }));
    expect(rule(out, "ORDER_CHECK").hardOutcome).toBe("reject");
    expect(rule(out, "RETURN_WINDOW").result).toBe("within");
    expect(out.hardOutcome).toBe("reject");
    expect(out.hardRule).toBe("ORDER_CHECK");
  });

  it("cancelled beats expired warranty but the loser keeps its own hard outcome", () => {
    const out = evaluateRules(
      input({
        caseType: "complaint",
        reasonCategory: "manufacturing defect",
        order: order({ status: "cancelled", orderDate: "2020-01-01" }),
        form: { purchaseDate: "2020-01-01", category: "laptop", modelName: "Nexon X15" },
      }),
    );
    expect(out.hardRule).toBe("ORDER_CHECK");
    expect(rule(out, "WARRANTY").hardOutcome).toBe("reject");
  });
});

describe("PURCHASE_DATE", () => {
  it("from_form without order", () => {
    const out = evaluateRules(input());
    const r = rule(out, "PURCHASE_DATE");
    expect(r.result).toBe("from_form");
    expect(r.values).toEqual({ effective: "2026-06-20", form: "2026-06-20", order: null });
    expect(out.purchaseDateSource).toBe("form");
    expect(out.mismatches).toEqual([]);
  });

  it("from_order when equal", () => {
    const out = evaluateRules(input({ order: order() }));
    expect(rule(out, "PURCHASE_DATE").result).toBe("from_order");
    expect(out.purchaseDateSource).toBe("order");
    expect(out.mismatches).toEqual([]);
  });

  it("form_mismatch uses the order date", () => {
    const out = evaluateRules(input({ order: order({ orderDate: "2026-06-25" }) }));
    expect(rule(out, "PURCHASE_DATE").result).toBe("form_mismatch");
    expect(rule(out, "PURCHASE_DATE").values).toEqual({ effective: "2026-06-25", form: "2026-06-20", order: "2026-06-25" });
    expect(out.purchaseDateEffective).toBe("2026-06-25");
    expect(out.dates.purchaseDateForm).toBe("2026-06-20");
    expect(out.dates.daysSincePurchase).toBe(6);
    expect(out.mismatches).toContainEqual({ field: "purchaseDate", formValue: "2026-06-20", orderValue: "2026-06-25" });
  });

  it("throws when the effective date is after the business date", () => {
    expect(() => evaluateRules(input({ form: { purchaseDate: "2026-07-02", category: "laptop", modelName: "x" } }))).toThrow();
  });
});

describe("KNOWN_ISSUE", () => {
  const complaint = (ki: KnownIssueInput | null, purchase = "2025-10-01", reason: RulesInput["reasonCategory"] = "battery issue") =>
    evaluateRules(
      input({
        caseType: "complaint",
        reasonCategory: reason,
        form: { purchaseDate: purchase, category: "laptop", modelName: "x" },
        knownIssue: ki,
      }),
    );

  it("no_product_card", () => {
    const r = rule(complaint(null), "KNOWN_ISSUE");
    expect(r.result).toBe("no_product_card");
    expect(r.values).toMatchObject({ cardFile: null, issueText: null, batchFrom: null, batchTo: null, batchWindowMatch: null, knownIssueRequired: true });
  });

  it.each([
    ["2025-09-30", false],
    ["2025-10-01", true],
  ])("from-only window, purchase %s -> %s", (p, match) => {
    const r = rule(complaint(card({ batchWindow: { from: "2025-10-01" } }), p), "KNOWN_ISSUE");
    expect(r.result).toBe("covered_defect");
    expect(r.values).toMatchObject({ batchFrom: "2025-10-01", batchTo: null, batchWindowMatch: match, cardFile: "nexon-x15.md", issueText: "Awaria baterii" });
  });

  it.each([
    ["2024-10-31", true],
    ["2024-11-01", false],
  ])("to-only window, purchase %s -> %s", (p, match) => {
    const r = rule(complaint(card({ batchWindow: { to: "2024-10-31" } }), p), "KNOWN_ISSUE");
    expect(r.values).toMatchObject({ batchFrom: null, batchTo: "2024-10-31", batchWindowMatch: match });
  });

  it("closed window checks both ends", () => {
    const w = { from: "2025-01-01", to: "2025-03-31" };
    expect(rule(complaint(card({ batchWindow: w }), "2025-02-01"), "KNOWN_ISSUE").values.batchWindowMatch).toBe(true);
    expect(rule(complaint(card({ batchWindow: w }), "2025-04-01"), "KNOWN_ISSUE").values.batchWindowMatch).toBe(false);
    expect(rule(complaint(card({ batchWindow: w }), "2024-12-31"), "KNOWN_ISSUE").values.batchWindowMatch).toBe(false);
  });

  it("null window gives null match", () => {
    expect(rule(complaint(card()), "KNOWN_ISSUE").values.batchWindowMatch).toBeNull();
  });

  it("excluded and no_known_issues pass through", () => {
    expect(rule(complaint(card({ classification: "excluded" })), "KNOWN_ISSUE").result).toBe("excluded");
    expect(rule(complaint(card({ classification: "no_known_issues", issueTextPl: null })), "KNOWN_ISSUE").result).toBe("no_known_issues");
  });

  it.each([
    ["wrong item delivered", false],
    ["damaged in transport", false],
    ["battery issue", true],
    ["manufacturing defect", true],
  ] as const)("%s -> knownIssueRequired %s", (reason, required) => {
    expect(rule(complaint(card(), "2025-10-01", reason), "KNOWN_ISSUE").values.knownIssueRequired).toBe(required);
  });
});

describe("PRODUCT_MATCH", () => {
  it("absent without order", () => {
    expect(evaluateRules(input()).results.some((r) => r.code === "PRODUCT_MATCH")).toBe(false);
  });

  it("match, case and whitespace insensitive", () => {
    const out = evaluateRules(
      input({ order: order(), form: { purchaseDate: "2026-06-20", category: "laptop", modelName: "  nexon   x15 " } }),
    );
    expect(out.results.at(-1)).toMatchObject({ code: "PRODUCT_MATCH", result: "match" });
    expect(out.mismatches).toEqual([]);
  });

  it("not_in_order when productId is null", () => {
    const out = evaluateRules(input({ order: order(), productId: null }));
    expect(rule(out, "PRODUCT_MATCH").result).toBe("not_in_order");
    expect(out.mismatches).toEqual([{ field: "product", formValue: "Nexon X15", orderValue: "Nexon X15" }]);
  });

  it("not_in_order when productId is not among items", () => {
    const out = evaluateRules(input({ order: order(), productId: 99 }));
    expect(rule(out, "PRODUCT_MATCH").result).toBe("not_in_order");
    expect(out.mismatches.map((m) => m.field)).toEqual(["product"]);
  });

  it("category_mismatch", () => {
    const out = evaluateRules(input({ order: order(), form: { purchaseDate: "2026-06-20", category: "tablet", modelName: "Nexon X15" } }));
    expect(rule(out, "PRODUCT_MATCH").result).toBe("category_mismatch");
    expect(out.mismatches).toEqual([{ field: "category", formValue: "tablet", orderValue: "laptop" }]);
  });

  it("model_mismatch", () => {
    const out = evaluateRules(input({ order: order(), form: { purchaseDate: "2026-06-20", category: "laptop", modelName: "Other" } }));
    expect(rule(out, "PRODUCT_MATCH").result).toBe("model_mismatch");
    expect(out.mismatches).toEqual([{ field: "model", formValue: "Other", orderValue: "Nexon X15" }]);
  });

  it("reports first failing code but lists all mismatches", () => {
    const out = evaluateRules(input({ order: order(), form: { purchaseDate: "2026-06-20", category: "tablet", modelName: "Other" } }));
    expect(rule(out, "PRODUCT_MATCH").result).toBe("category_mismatch");
    expect(out.mismatches.map((m) => m.field)).toEqual(["category", "model"]);
  });

  it("collects date and product mismatches together", () => {
    const out = evaluateRules(
      input({ order: order({ orderDate: "2026-06-25" }), form: { purchaseDate: "2026-06-20", category: "laptop", modelName: "Other" } }),
    );
    expect(out.mismatches.map((m) => m.field)).toEqual(["purchaseDate", "model"]);
  });
});
