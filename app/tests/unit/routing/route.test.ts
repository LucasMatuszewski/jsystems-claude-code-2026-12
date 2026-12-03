import { describe, expect, it } from "vitest";
import type { ImageDescription } from "@/lib/schemas";
import { route, type RoutingInput } from "@/server/routing";
import type { RoutingReason } from "@/lib/schemas";
import { GOOD_IMAGE, choice, jev, noul, proposal, returnRules, rules } from "./fixtures";

const ITEM = { productId: 7, name: "Nexon X15", category: "laptop" };
const order = (over: Record<string, unknown> = {}) => ({
  id: 100,
  status: "completed" as const,
  orderDate: "2026-03-01",
  items: [ITEM],
  ...over,
});

function input(over: Partial<RoutingInput> = {}): RoutingInput {
  return {
    caseType: "complaint",
    reasonCategory: "battery issue",
    rules: rules(),
    jev: jev(),
    image: GOOD_IMAGE,
    ...over,
  };
}

const r = (code: RoutingReason["code"], questionKey?: RoutingReason["questionKey"]): RoutingReason =>
  questionKey ? { code, questionKey } : { code };

describe("route: clean cases", () => {
  it("complaint with nothing wrong is ready_to_confirm", () => {
    expect(route(input())).toEqual({ status: "ready_to_confirm", reasons: [], flags: [], decision: null });
  });

  it("pre-agent routing has decision null, with proposal it carries proposal.decision (AC-28: never closes)", () => {
    const out = route(input({ proposal: proposal({ decision: "reject" }) }));
    expect(out.decision).toBe("reject");
    expect(out.status).toBe("ready_to_confirm");
  });

  it("return with a clean photo is ready_to_confirm", () => {
    const out = route(input({ caseType: "return", reasonCategory: "changed mind", rules: returnRules(), image: null }));
    expect(out.status).toBe("ready_to_confirm");
  });
});

describe("route: each human condition alone", () => {
  const cases: [string, Partial<RoutingInput>, RoutingReason[], string[]][] = [
    ["order pending", { rules: rules({ order: order({ status: "pending" }) }) }, [r("ORDER_PENDING")], []],
    ["order not provided", { rules: rules({ order: null }) }, [r("ORDER_NOT_PROVIDED")], ["ORDER_UNVERIFIED"]],
    [
      "purchase date mismatch",
      { rules: rules({ order: order({ orderDate: "2026-03-05" }) }) },
      [r("PURCHASE_DATE_MISMATCH")],
      ["FORM_ORDER_MISMATCH"],
    ],
    [
      "product not in order",
      { rules: rules({ productId: 99 }) },
      [r("PRODUCT_NOT_IN_ORDER")],
      ["FORM_ORDER_MISMATCH"],
    ],
    [
      "no product card for a complaint",
      { rules: rules({ knownIssue: null }) },
      [r("NO_PRODUCT_CARD")],
      [],
    ],
    [
      "Jev low confidence",
      { jev: jev(noul("known_issue_match", 0.5)) },
      [r("JEV_LOW_CONFIDENCE", "known_issue_match")],
      [],
    ],
    [
      "Jev refusal",
      { jev: jev({ key: "user_caused_damage", type: "refusal" }) },
      [r("JEV_REFUSAL", "user_caused_damage")],
      [],
    ],
    [
      "Jev refusal on description_injection (ADR-002 3.4: refusal is low confidence, never ignored)",
      { jev: jev({ key: "description_injection", type: "refusal" }) },
      [r("JEV_REFUSAL", "description_injection")],
      [],
    ],
    [
      "Jev next_step send_to_human",
      { jev: jev(choice("next_step", "send_to_human", 0.9)) },
      [r("JEV_NEXT_STEP_HUMAN")],
      [],
    ],
    ["Jev unavailable", { jev: null }, [r("JEV_UNAVAILABLE")], ["JEV_UNAVAILABLE"]],
    [
      "Jev partial refund",
      { jev: jev(choice("recommended_decision", "partial_refund", 0.9)) },
      [r("PARTIAL_REFUND_PROPOSED")],
      [],
    ],
    [
      "proposal partial refund",
      { proposal: proposal({ decision: "partial_refund" }) },
      [r("PARTIAL_REFUND_PROPOSED")],
      [],
    ],
    [
      "agent conflicts with hard rule",
      { proposalCheck: { violations: [{ code: "DECISION_VS_HARD_RULE", detail: "" }], regenerated: false } },
      [r("AGENT_CONFLICT_HARD_RULE")],
      [],
    ],
    [
      "agent declared conflict with Jev",
      { proposalCheck: { violations: [{ code: "DECISION_VS_JEV", detail: "" }], regenerated: false } },
      [r("AGENT_CONFLICT_JEV")],
      [],
    ],
    [
      "agent inconsistent after regeneration",
      { proposalCheck: { violations: [{ code: "FOREIGN_DATE", detail: "" }], regenerated: true } },
      [r("AGENT_INCONSISTENT")],
      ["AGENT_INCONSISTENT"],
    ],
    [
      "injection suspected",
      { jev: jev(noul("description_injection", 0.9)) },
      [r("INJECTION_SUSPECTED")],
      ["INJECTION_SUSPECTED"],
    ],
    [
      "photo not usable",
      { image: { ...GOOD_IMAGE, photo_usable: false } },
      [r("PHOTO_UNUSABLE_NO_INFO_REQUEST")],
      [],
    ],
    [
      "photo shows neither the device nor the reported problem (PRD 11.4)",
      { image: { ...GOOD_IMAGE, shows_device: false, complaint: { ...GOOD_IMAGE.complaint!, shows_reported_problem: false } } },
      [r("PHOTO_UNUSABLE_NO_INFO_REQUEST")],
      [],
    ],
    [
      "transport damage caused by user",
      {
        reasonCategory: "damaged in transport",
        rules: rules({ reasonCategory: "damaged in transport" }),
        jev: jev(noul("user_caused_damage", 0.9)),
      },
      [r("TRANSPORT_DAMAGE_USER_CAUSED")],
      [],
    ],
  ];

  it.each(cases)("%s", (_name, over, reasons, flags) => {
    const out = route(input(over));
    expect(out.status).toBe("requires_human");
    expect(out.reasons).toEqual(reasons);
    expect(out.flags).toEqual(flags);
  });
});

describe("route: details", () => {
  it("category or model mismatch only flags, no human reason", () => {
    const cat = route(input({ rules: rules({ form: { purchaseDate: "2026-03-01", category: "tablet", modelName: "Nexon X15" } }) }));
    expect(cat).toMatchObject({ status: "ready_to_confirm", reasons: [], flags: ["FORM_ORDER_MISMATCH"] });
    const model = route(input({ rules: rules({ form: { purchaseDate: "2026-03-01", category: "laptop", modelName: "Nexon X16" } }) }));
    expect(model).toMatchObject({ status: "ready_to_confirm", reasons: [], flags: ["FORM_ORDER_MISMATCH"] });
  });

  it("FORM_ORDER_MISMATCH flag appears once when date and product both mismatch", () => {
    const out = route(input({ rules: rules({ order: order({ orderDate: "2026-03-05" }), productId: 99 }) }));
    expect(out.reasons).toEqual([r("PURCHASE_DATE_MISMATCH"), r("PRODUCT_NOT_IN_ORDER")]);
    expect(out.flags).toEqual(["FORM_ORDER_MISMATCH"]);
  });

  it("no card on a complaint whose reason category needs no known issue is not NO_PRODUCT_CARD", () => {
    const wrongItem = rules({ reasonCategory: "wrong item delivered", knownIssue: null });
    expect(wrongItem.results.find((x) => x.code === "KNOWN_ISSUE")?.values.knownIssueRequired).toBe(false);
    const out = route(input({ reasonCategory: "wrong item delivered", rules: wrongItem }));
    expect(out.reasons).toEqual([]);
    expect(out.status).toBe("ready_to_confirm");
  });

  it("no card on a return is not NO_PRODUCT_CARD (no KNOWN_ISSUE rule)", () => {
    const out = route(input({ caseType: "return", reasonCategory: "changed mind", rules: returnRules(), image: null }));
    expect(out.reasons).toEqual([]);
  });

  it("multiple Jev problems list each question in judgment order", () => {
    const out = route(input({ jev: jev(noul("known_issue_match", 0.5), noul("user_caused_damage", 0.5), choice("next_step", "send_to_human", 0.5)) }));
    expect(out.reasons.map((x) => `${x.code}:${x.questionKey ?? ""}`).sort()).toEqual(
      ["JEV_LOW_CONFIDENCE:known_issue_match", "JEV_LOW_CONFIDENCE:next_step", "JEV_LOW_CONFIDENCE:user_caused_damage"].sort(),
    );
    expect(out.status).toBe("requires_human");
  });

  it("description_injection low/no never gives JEV_LOW_CONFIDENCE", () => {
    const out = route(input({ jev: jev(noul("description_injection", 0.4)) }));
    expect(out.reasons).toEqual([]);
  });

  it("two conditions list both in spec order", () => {
    const out = route(
      input({
        rules: rules({ order: null }),
        jev: jev(noul("description_injection", 0.9), noul("known_issue_match", 0.5)),
      }),
    );
    expect(out.reasons).toEqual([
      r("ORDER_NOT_PROVIDED"),
      r("JEV_LOW_CONFIDENCE", "known_issue_match"),
      r("INJECTION_SUSPECTED"),
    ]);
    expect(out.flags).toEqual(["ORDER_UNVERIFIED", "INJECTION_SUSPECTED"]);
  });

  it("transport damage needs complaint, the category and a confident yes", () => {
    const base = { reasonCategory: "damaged in transport" as const, rules: rules({ reasonCategory: "damaged in transport" }) };
    expect(route(input({ ...base, jev: jev(noul("user_caused_damage", 0.1)) })).reasons).toEqual([]);
    expect(route(input({ ...base, jev: jev(noul("user_caused_damage", 0.5)) })).reasons).toEqual([r("JEV_LOW_CONFIDENCE", "user_caused_damage")]);
    expect(route(input({ ...base, jev: jev().filter((j) => j.key !== "user_caused_damage") })).reasons).toEqual([]);
    const ret = route(
      input({ caseType: "return", reasonCategory: "damaged in transport", rules: returnRules({ reasonCategory: "damaged in transport" }), jev: jev(noul("user_caused_damage", 0.9)), image: null }),
    );
    expect(ret.reasons).toEqual([]);
    expect(route(input({ jev: jev(noul("user_caused_damage", 0.9)) })).reasons).toEqual([]);
  });

  it("complaint photo shows the device but not the reported problem (e.g. battery) is not routed (PRD 11.4)", () => {
    const out = route(input({ image: { ...GOOD_IMAGE, complaint: { ...GOOD_IMAGE.complaint!, shows_reported_problem: false } } }));
    expect(out.status).toBe("ready_to_confirm");
    expect(out.reasons).toEqual([]);
  });

  it("photo checks: no image, return photo, return unusable", () => {
    expect(route(input({ image: null })).reasons).toEqual([]);
    const retImg: ImageDescription = { ...GOOD_IMAGE, complaint: null, return: { signs_of_use_or_damage: false, complete: "yes", original_box: "yes", resellable_as_new: true } };
    const base = { caseType: "return" as const, reasonCategory: "changed mind" as const, rules: returnRules() };
    expect(route(input({ ...base, image: retImg })).reasons).toEqual([]);
    expect(route(input({ ...base, image: { ...retImg, photo_usable: false } })).reasons).toEqual([r("PHOTO_UNUSABLE_NO_INFO_REQUEST")]);
    expect(route(input({ ...base, image: { ...retImg, shows_device: false } })).reasons).toEqual([r("PHOTO_UNUSABLE_NO_INFO_REQUEST")]);
    // complaint photo with null complaint section does not trigger by itself
    expect(route(input({ image: { ...GOOD_IMAGE, complaint: null } })).reasons).toEqual([]);
  });

  it("Jev next_step other than send_to_human is not a human reason; low-confidence ask is not waiting", () => {
    const out = route(input({ jev: jev(choice("next_step", "ask_for_information", 0.5)) }));
    expect(out.reasons).toEqual([r("JEV_LOW_CONFIDENCE", "next_step")]);
    expect(out.status).toBe("requires_human");
  });

  it("missing next_step judgment is fine", () => {
    const out = route(input({ jev: jev().filter((j) => j.key !== "next_step") }));
    expect(out.status).toBe("ready_to_confirm");
  });

  it("Jev partial refund low confidence is not PARTIAL_REFUND_PROPOSED", () => {
    const out = route(input({ jev: jev(choice("recommended_decision", "partial_refund", 0.5)) }));
    expect(out.reasons).toEqual([r("JEV_LOW_CONFIDENCE", "recommended_decision")]);
  });

  it("Jev partial refund and proposal partial refund give one reason", () => {
    const out = route(input({ jev: jev(choice("recommended_decision", "partial_refund", 0.9)), proposal: proposal({ decision: "partial_refund" }) }));
    expect(out.reasons).toEqual([r("PARTIAL_REFUND_PROPOSED")]);
  });

  it("proposalCheck with no violations adds nothing; null proposalCheck too", () => {
    expect(route(input({ proposalCheck: { violations: [], regenerated: true } })).status).toBe("ready_to_confirm");
    expect(route(input({ proposalCheck: null, proposal: null })).decision).toBeNull();
  });
});

describe("route: hard rule", () => {
  const hardRules = () => rules({ form: { purchaseDate: "2024-01-01", category: "laptop", modelName: "Nexon X15" }, order: null });
  const hardReturn = () =>
    returnRules({ form: { purchaseDate: "2026-06-01", category: "laptop", modelName: "Nexon X15" }, order: order({ orderDate: "2026-06-01" }) });

  it("hard rule + Jev accept: decision reject, HARD_RULE + HARD_RULE_OVERRIDES_JEV", () => {
    const out = route(
      input({ caseType: "return", reasonCategory: "changed mind", rules: hardReturn(), jev: jev(), image: null }),
    );
    expect(hardReturn().hardOutcome).toBe("reject");
    expect(out).toEqual({
      status: "ready_to_confirm",
      reasons: [r("HARD_RULE")],
      flags: ["HARD_RULE_OVERRIDES_JEV"],
      decision: "reject",
    });
  });

  it("hard rule + Jev reject: no override flag", () => {
    const out = route(input({ rules: hardRules(), jev: jev(choice("recommended_decision", "reject", 0.9), noul("known_issue_match", 0.95)) }));
    expect(out.flags).toEqual(["ORDER_UNVERIFIED"]);
    expect(out.status).toBe("requires_human");
    // order not provided, as the rules fixture has no order
    expect(out.reasons).toEqual([r("HARD_RULE"), r("ORDER_NOT_PROVIDED")]);
  });

  it("hard rule + low-confidence Jev recommendation: no override flag", () => {
    const h = hardReturn();
    const out = route(input({ caseType: "return", reasonCategory: "changed mind", rules: h, jev: jev(choice("recommended_decision", "accept", 0.5)), image: null }));
    expect(out.flags).toEqual([]);
  });

  it("hard rule without Jev: still carries reject", () => {
    const out = route(input({ rules: hardRules(), jev: null }));
    expect(out.decision).toBe("reject");
    expect(out.reasons.map((x) => x.code)).toContain("HARD_RULE");
  });

  it("hard outcome wins over proposal decision", () => {
    const out = route(input({ rules: hardRules(), proposal: proposal({ decision: "accept" }) }));
    expect(out.decision).toBe("reject");
  });

  it("hard rule never waits for information", () => {
    const out = route(
      input({
        caseType: "return",
        reasonCategory: "changed mind",
        rules: hardReturn(),
        jev: jev(choice("next_step", "ask_for_information", 0.9)),
        image: null,
        proposal: proposal({ decision: "reject", missing_information_pl: ["zdjęcie"] }),
      }),
    );
    expect(out.status).toBe("ready_to_confirm");
    expect(out.reasons).toEqual([r("HARD_RULE")]);
  });
});

describe("route: waiting_for_information", () => {
  it("via Jev next_step", () => {
    const out = route(input({ jev: jev(choice("next_step", "ask_for_information", 0.9)) }));
    expect(out).toEqual({ status: "waiting_for_information", reasons: [r("JEV_ASK_FOR_INFORMATION")], flags: [], decision: null });
  });

  it("via proposal missing information", () => {
    const out = route(input({ proposal: proposal({ missing_information_pl: ["Zdjęcie baterii"] }) }));
    expect(out.status).toBe("waiting_for_information");
    expect(out.reasons).toEqual([r("AGENT_MISSING_INFORMATION")]);
    expect(out.decision).toBe("accept");
  });

  it("both sources list both reasons", () => {
    const out = route(
      input({ jev: jev(choice("next_step", "ask_for_information", 0.9)), proposal: proposal({ missing_information_pl: ["x"] }) }),
    );
    expect(out.reasons).toEqual([r("JEV_ASK_FOR_INFORMATION"), r("AGENT_MISSING_INFORMATION")]);
  });

  it("photo unusable + Jev ask_for_information -> waiting, without -> requires_human", () => {
    const image = { ...GOOD_IMAGE, photo_usable: false };
    const waiting = route(input({ image, jev: jev(choice("next_step", "ask_for_information", 0.9)) }));
    expect(waiting.status).toBe("waiting_for_information");
    expect(waiting.reasons).toEqual([r("JEV_ASK_FOR_INFORMATION")]);
    const human = route(input({ image }));
    expect(human.status).toBe("requires_human");
    expect(human.reasons).toEqual([r("PHOTO_UNUSABLE_NO_INFO_REQUEST")]);
  });

  it("a human reason beats waiting_for_information", () => {
    const out = route(input({ rules: rules({ order: null }), jev: jev(choice("next_step", "ask_for_information", 0.9)) }));
    expect(out.status).toBe("requires_human");
    expect(out.reasons).toEqual([r("ORDER_NOT_PROVIDED")]);
  });
});
