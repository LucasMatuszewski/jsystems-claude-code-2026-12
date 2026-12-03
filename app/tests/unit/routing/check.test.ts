import { describe, expect, it } from "vitest";
import { PROPOSAL_CLOSING_SENTENCE } from "@/lib/schemas";
import { checkProposal, violationsToReasons, type ProposalContext, type Violation } from "@/server/routing";
import { choice, jev, proposal, returnRules, rules } from "./fixtures";

const msg = (body: string) => `${body}\n\n${PROPOSAL_CLOSING_SENTENCE}`;
const ctx = (over: Partial<ProposalContext> = {}): ProposalContext => ({
  caseType: "complaint",
  rules: rules(),
  jev: jev(),
  historyDates: [],
  ...over,
});
const codes = (p: Parameters<typeof checkProposal>[0], c: ProposalContext) => checkProposal(p, c).violations.map((v) => v.code);
const ITEM = { productId: 7, name: "Nexon X15", category: "laptop" };
const form = (purchaseDate: string) => ({ purchaseDate, category: "laptop" as const, modelName: "Nexon X15" });

describe("checkProposal", () => {
  it("accepts a consistent proposal", () => {
    expect(checkProposal(proposal(), ctx())).toEqual({ ok: true, violations: [] });
  });

  it("accept vs hard reject", () => {
    const hard = rules({ order: { id: 1, status: "cancelled", orderDate: "2026-03-01", items: [ITEM] } });
    expect(hard.hardOutcome).toBe("reject");
    expect(codes(proposal({ decision: "accept" }), ctx({ rules: hard, jev: null }))).toEqual(["DECISION_VS_HARD_RULE"]);
    expect(codes(proposal({ decision: "reject" }), ctx({ rules: hard, jev: null }))).toEqual([]);
  });

  it("hard rule suppresses the Jev conflict check", () => {
    const hard = rules({ form: form("2024-01-01"), order: null });
    expect(hard.hardOutcome).toBe("reject");
    expect(codes(proposal({ decision: "accept" }), ctx({ rules: hard }))).toEqual(["DECISION_VS_HARD_RULE"]);
  });

  describe("Jev recommended decision", () => {
    const rej = jev(choice("recommended_decision", "reject", 0.9));
    it("undeclared conflict", () => {
      expect(codes(proposal(), ctx({ jev: rej }))).toEqual(["DECISION_VS_JEV_NO_CONFLICT"]);
    });
    it("declared conflict", () => {
      const p = proposal({ conflict: { exists: true, description_pl: "Jev sugeruje odrzucenie" } });
      expect(codes(p, ctx({ jev: rej }))).toEqual(["DECISION_VS_JEV"]);
    });
    it("agreement is fine", () => {
      expect(codes(proposal({ decision: "reject" }), ctx({ jev: rej }))).toEqual([]);
    });
    it("low-confidence recommendation is ignored", () => {
      expect(codes(proposal(), ctx({ jev: jev(choice("recommended_decision", "reject", 0.5)) }))).toEqual([]);
    });
    it("missing recommended_decision judgment or no Jev is ignored", () => {
      expect(codes(proposal(), ctx({ jev: jev().filter((j) => j.key !== "recommended_decision") }))).toEqual([]);
      expect(codes(proposal(), ctx({ jev: null }))).toEqual([]);
    });
  });

  describe("cited rules", () => {
    it("empty", () => {
      expect(codes(proposal({ cited_rules: [] }), ctx())).toEqual(["CITED_RULES_EMPTY"]);
    });
    it("unknown code (PRODUCT_MATCH absent without an order)", () => {
      const r = rules({ order: null });
      const v = checkProposal(proposal({ cited_rules: ["WARRANTY", "PRODUCT_MATCH"] }), ctx({ rules: r })).violations;
      expect(v.map((x) => x.code)).toEqual(["CITED_RULE_UNKNOWN"]);
      expect(v[0]?.detail).toContain("PRODUCT_MATCH");
    });
  });

  describe("dates in the message", () => {
    const r = rules();
    it.each([
      ["businessDate", r.dates.businessDate],
      ["purchase effective", r.dates.purchaseDateEffective],
      ["warranty end", r.dates.warrantyEndDate],
      ["return deadline", r.dates.returnDeadline],
    ])("allows %s", (_n, d) => {
      expect(codes(proposal({ message_markdown_pl: msg(`Data ${d}.`) }), ctx({ rules: r }))).toEqual([]);
    });
    it("allows the form purchase date", () => {
      const m = rules({ form: form("2026-03-02") });
      expect(m.dates.purchaseDateForm).toBe("2026-03-02");
      expect(codes(proposal({ message_markdown_pl: msg("Formularz: 2026-03-02.") }), ctx({ rules: m }))).toEqual([]);
    });
    it("rejects a foreign date once per distinct date", () => {
      const v = checkProposal(proposal({ message_markdown_pl: msg("Zakup 2026-01-15, naprawa 2026-01-15.") }), ctx()).violations;
      expect(v.map((x) => x.code)).toEqual(["FOREIGN_DATE"]);
      expect(v[0]?.detail).toContain("2026-01-15");
    });
    it("allows a history date", () => {
      const p = proposal({ message_markdown_pl: msg("Poprzednie zgłoszenie: 2025-12-24.") });
      expect(codes(p, ctx({ historyDates: ["2025-12-24"] }))).toEqual([]);
      expect(codes(p, ctx())).toEqual(["FOREIGN_DATE"]);
    });
    it("allows the known-issue batch window dates the agent is told to quote", () => {
      const p = proposal({ message_markdown_pl: msg("Partia od 2025-10-01 do 2026-02-28 jest objęta znaną wadą.") });
      expect(codes(p, ctx({ knownIssueDates: ["2025-10-01", "2026-02-28"] }))).toEqual([]);
      expect(codes(p, ctx())).toEqual(["FOREIGN_DATE", "FOREIGN_DATE"]);
    });
  });

  const rproposal = (over: Partial<Parameters<typeof proposal>[0]> = {}) =>
    proposal({ cited_rules: ["RETURN_WINDOW"], cited_known_issue: null, ...over });

  describe("day counts", () => {
    const r = returnRules({ form: form("2026-06-17"), order: null });
    const rc = ctx({ caseType: "return", rules: r, jev: null });
    it("14 dni ok when days = 14", () => {
      expect(r.dates.daysSincePurchase).toBe(14);
      expect(codes(rproposal({ message_markdown_pl: msg("Minęło 14 dni.") }), rc)).toEqual([]);
    });
    it("15 dni wrong when days = 14", () => {
      const v = checkProposal(rproposal({ message_markdown_pl: msg("Minęło 15 dni.") }), rc).violations;
      expect(v.map((x) => x.code)).toEqual(["WRONG_NUMBER"]);
      expect(v[0]?.detail).toContain("15");
    });
    it.each(["14 dni", "14 dnia", "14 dzień", "14 dzien", "24 miesiące", "24 miesięcy", "24 miesiąca", "14dni"])(
      "allowed %s",
      (t) => {
        expect(codes(rproposal({ message_markdown_pl: msg(`Okres ${t}.`) }), rc)).toEqual([]);
      },
    );
    it.each(["13 miesięcy", "3 miesiące", "7 dnia", "9 dzień"])("wrong %s", (t) => {
      expect(codes(rproposal({ message_markdown_pl: msg(`Okres ${t}.`) }), rc)).toEqual(["WRONG_NUMBER"]);
    });
    describe("units are checked (14 only as days, 24 only as months)", () => {
      const r12 = returnRules({ form: form("2026-06-19"), order: null });
      const c12 = ctx({ caseType: "return", rules: r12, jev: null });
      it("days since purchase is 12 in this fixture", () => {
        expect(r12.dates.daysSincePurchase).toBe(12);
      });
      it.each([
        ["zakup 24 dni temu", ["WRONG_NUMBER"]],
        ["24 miesiące gwarancji", []],
        ["okres 14 dni", []],
        ["okres 14 miesięcy", ["WRONG_NUMBER"]],
        ["zakup 12 dni temu", []],
        ["zakup 12 miesięcy temu", ["WRONG_NUMBER"]],
      ])("%s", (t, expected) => {
        expect(codes(rproposal({ message_markdown_pl: msg(t) }), c12)).toEqual(expected);
      });
    });
    it("allows return days left >= 0 and not a negative one", () => {
      const inWindow = returnRules({ form: form("2026-06-25"), order: null });
      expect(inWindow.dates.returnDaysLeft).toBe(8);
      const c = ctx({ caseType: "return", rules: inWindow, jev: null });
      expect(codes(rproposal({ message_markdown_pl: msg("Zostało 8 dni.") }), c)).toEqual([]);
      expect(codes(rproposal({ message_markdown_pl: msg("Zostało 5 dni.") }), c)).toEqual(["WRONG_NUMBER"]);
      const expired = returnRules({ form: form("2026-06-16"), order: null });
      expect(expired.dates.returnDaysLeft).toBe(-1);
      const ce = ctx({ caseType: "return", rules: expired, jev: null });
      expect(codes(rproposal({ decision: "reject", message_markdown_pl: msg("Zostało 1 dni.") }), ce)).toEqual(["WRONG_NUMBER"]);
    });
    it("allows warranty days left >= 0 and not a negative one", () => {
      const w = rules();
      const left = w.dates.warrantyDaysLeft;
      expect(left).toBeGreaterThan(0);
      expect(codes(proposal({ message_markdown_pl: msg(`Gwarancja jeszcze ${left} dni.`) }), ctx({ rules: w }))).toEqual([]);
      const exp = rules({ form: form("2024-01-01"), order: null });
      expect(exp.dates.warrantyDaysLeft).toBeLessThan(0);
      const neg = -exp.dates.warrantyDaysLeft;
      expect(exp.dates.daysSincePurchase).not.toBe(neg);
      const c = ctx({ rules: exp, jev: null });
      expect(codes(proposal({ decision: "reject", message_markdown_pl: msg(`Minęło ${neg} dni.`) }), c)).toEqual(["WRONG_NUMBER"]);
    });
    it("ignores numbers not followed by a unit and digits inside dates", () => {
      const p = rproposal({ message_markdown_pl: msg("Zamówienie 77 z 2026-07-01, dniowy.") });
      expect(codes(p, rc)).toEqual([]);
    });
  });

  describe("known issue citation", () => {
    it("covered defect without citation", () => {
      expect(codes(proposal({ cited_known_issue: null }), ctx())).toEqual(["KNOWN_ISSUE_NOT_CITED"]);
    });
    it("excluded without citation", () => {
      const r = rules({ knownIssue: { classification: "excluded", cardFile: "c.md", issueTextPl: "x", batchWindow: null } });
      expect(codes(proposal({ cited_known_issue: null }), ctx({ rules: r }))).toEqual(["KNOWN_ISSUE_NOT_CITED"]);
    });
    it("no_known_issues, no card, or non-complaint need no citation", () => {
      const none = rules({ knownIssue: { classification: "no_known_issues", cardFile: "c.md", issueTextPl: null, batchWindow: null } });
      expect(codes(proposal({ cited_known_issue: null }), ctx({ rules: none }))).toEqual([]);
      expect(codes(proposal({ cited_known_issue: null }), ctx({ rules: rules({ knownIssue: null }) }))).toEqual([]);
      expect(codes(proposal({ cited_rules: ["RETURN_WINDOW"], cited_known_issue: null }), ctx({ caseType: "return", rules: returnRules(), jev: null }))).toEqual([]);
    });
  });

  describe("closing sentence", () => {
    it("missing", () => {
      expect(codes(proposal({ message_markdown_pl: "Tylko treść." }), ctx())).toEqual(["MISSING_CLOSING_SENTENCE"]);
    });
    it("trailing whitespace is trimmed", () => {
      expect(codes(proposal({ message_markdown_pl: `Treść.\n${PROPOSAL_CLOSING_SENTENCE}  \n` }), ctx())).toEqual([]);
    });
  });

  it("lists several violations at once, ok=false", () => {
    const r = checkProposal(proposal({ cited_rules: [], message_markdown_pl: "Brak." }), ctx());
    expect(r.ok).toBe(false);
    expect(r.violations.map((v) => v.code)).toEqual(["CITED_RULES_EMPTY", "MISSING_CLOSING_SENTENCE"]);
  });
});

describe("violationsToReasons", () => {
  const v = (code: Violation["code"]): Violation => ({ code, detail: "" });
  it("maps hard-rule and Jev conflicts without regeneration", () => {
    expect(violationsToReasons([v("DECISION_VS_HARD_RULE"), v("DECISION_VS_JEV")], false)).toEqual([
      { code: "AGENT_CONFLICT_HARD_RULE" },
      { code: "AGENT_CONFLICT_JEV" },
    ]);
  });
  it("other violations only count after regeneration, once", () => {
    const others = [v("FOREIGN_DATE"), v("WRONG_NUMBER"), v("DECISION_VS_JEV_NO_CONFLICT")];
    expect(violationsToReasons(others, false)).toEqual([]);
    expect(violationsToReasons(others, true)).toEqual([{ code: "AGENT_INCONSISTENT" }]);
  });
  it("combines conflict and inconsistency", () => {
    expect(violationsToReasons([v("MISSING_CLOSING_SENTENCE"), v("DECISION_VS_JEV")], true)).toEqual([
      { code: "AGENT_CONFLICT_JEV" },
      { code: "AGENT_INCONSISTENT" },
    ]);
  });
  it("empty", () => {
    expect(violationsToReasons([], true)).toEqual([]);
  });
});
