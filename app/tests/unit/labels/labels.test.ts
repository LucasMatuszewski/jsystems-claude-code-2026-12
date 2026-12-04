import { describe, it, expect } from "vitest";
import * as E from "@/lib/schemas/enums";
import * as L from "@/lib/labels";

const complete = (map: Record<string, string>, keys: readonly string[]) => {
  expect(Object.keys(map).sort()).toEqual([...keys].sort());
  for (const k of keys) expect(map[k], k).toMatch(/\S/);
};

describe("labels", () => {
  it("cover every enum value", () => {
    complete(L.CASE_TYPE_LABELS, E.CASE_TYPES);
    complete(L.DECISION_LABELS, E.DECISIONS);
    complete(L.CASE_STATUS_LABELS, E.CASE_STATUSES);
    complete(L.DECISION_SOURCE_LABELS, E.DECISION_SOURCES);
    complete(L.EQUIPMENT_CATEGORY_LABELS, E.EQUIPMENT_CATEGORIES);
    complete(L.REASON_CATEGORY_LABELS, E.REASON_CATEGORIES);
    complete(L.ORDER_STATUS_LABELS, E.ORDER_STATUSES);
    complete(L.PIPELINE_STAGE_LABELS, E.PIPELINE_STAGES);
    complete(L.RULE_LABELS, E.RULE_CODES);
    complete(L.JEV_QUESTION_LABELS, E.JEV_QUESTION_KEYS);
    complete(L.JEV_NEXT_STEP_LABELS, E.JEV_NEXT_STEPS);
    complete(L.JEV_STATUS_LABELS, E.JEV_JUDGMENT_STATUSES);
    complete(L.ROUTING_REASON_LABELS, E.ROUTING_REASON_CODES);
    complete(L.FLAG_LABELS, E.FLAG_CODES);
  });
  it("RULE_RESULT_LABELS covers every rule.result combination", () => {
    const keys = E.RULE_CODES.flatMap((r) => E.RULE_RESULT_CODES[r].map((c) => `${r}.${c}`));
    complete(L.RULE_RESULT_LABELS, keys);
  });
  it("specific wording", () => {
    expect(L.RULE_RESULT_LABELS["ORDER_CHECK.cancelled"]).toBe("zamówienie anulowane");
    expect(L.RULE_RESULT_LABELS["PURCHASE_DATE.form_mismatch"]).toBe("Niezgodność formularza z zamówieniem");
    expect(L.RULE_RESULT_LABELS["WARRANTY.expired"]).toBe("po gwarancji");
    expect(L.ROUTING_REASON_LABELS.HARD_RULE).toBe("Reguła nadrzędna");
    expect(L.CASE_STATUS_LABELS.requires_human).toBe("Wymaga decyzji człowieka");
  });
  it("formatProbability", () => {
    expect(L.formatProbability(0.734)).toBe("73,4%");
    expect(L.formatProbability(1)).toBe("100,0%");
  });
  it("formatRoutingReason appends question label for Jev reasons", () => {
    expect(L.formatRoutingReason({ code: "HARD_RULE" })).toBe("Reguła nadrzędna");
    expect(L.formatRoutingReason({ code: "JEV_LOW_CONFIDENCE", questionKey: "signs_of_use" })).toBe(
      "Niska pewność oceny Jev: Ślady użytkowania",
    );
  });
});

describe("decisionLabelFor (QA T24: accept wording depends on the case type)", () => {
  it("names accept per case type and keeps reject / partial refund", () => {
    expect(L.decisionLabelFor("complaint", "accept")).toBe("Uznanie reklamacji");
    expect(L.decisionLabelFor("return", "accept")).toBe("Przyjęcie zwrotu");
    expect(L.decisionLabelFor("complaint", "reject")).toBe("Odrzucenie");
    expect(L.decisionLabelFor("return", "partial_refund")).toBe("Częściowy zwrot");
    expect(L.decisionLabelFor("return", null)).toBe("—");
  });
});

describe("formatDateTime (QA T24: one time zone in the list and the case view)", () => {
  it("formats ISO timestamps as YYYY-MM-DD HH:mm in Europe/Warsaw", () => {
    expect(L.formatDateTime("2026-12-03T21:59:30.000Z")).toBe("2026-12-03 22:59"); // CET, UTC+1
    expect(L.formatDateTime("2026-07-01T10:05:00.000Z")).toBe("2026-07-01 12:05"); // CEST, UTC+2
    expect(L.formatDateTime("2026-12-31T23:30:00.000Z")).toBe("2027-01-01 00:30");
  });
});
