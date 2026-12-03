import { describe, expect, it } from "vitest";
import { classifyJev, type JevAnswer } from "@/server/routing";
import { T, choice, noul } from "./fixtures";

const one = (a: JevAnswer, t = T) => classifyJev([a], t)[0]!;

describe("classifyJev noul", () => {
  it.each([
    [0.7, "yes", "confident"],
    [0.69, null, "low_confidence"],
    [0.31, null, "low_confidence"],
    [0.3, "no", "confident"],
    [1, "yes", "confident"],
    [0, "no", "confident"],
  ] as const)("signs_of_use %s -> %s / %s", (v, value, status) => {
    expect(one(noul("signs_of_use", v))).toEqual({
      key: "signs_of_use",
      type: "noul",
      value,
      probability: v,
      threshold: 0.7,
      status,
    });
  });

  it("description_injection never low confidence, uses flag_min", () => {
    expect(one(noul("description_injection", 0.5))).toMatchObject({ value: "yes", status: "confident", threshold: 0.5 });
    expect(one(noul("description_injection", 0.49))).toMatchObject({ value: "no", status: "confident" });
    expect(one(noul("description_injection", 0.6))).toMatchObject({ value: "yes" });
  });
});

describe("classifyJev choice", () => {
  it.each([
    [0.67, "confident"],
    [0.66, "low_confidence"],
  ] as const)("recommended_decision p=%s -> %s", (p, status) => {
    expect(one(choice("recommended_decision", "accept", p))).toEqual({
      key: "recommended_decision",
      type: "choice",
      value: "accept",
      probability: p,
      threshold: 0.67,
      status,
    });
  });

  it("uses the option probability, not confidence", () => {
    const a: JevAnswer = { key: "next_step", type: "choice", choice: "send_to_human", probabilities: { send_to_human: 0.4 }, confidence: 0.99 };
    expect(one(a)).toMatchObject({ status: "low_confidence", probability: 0.4, value: "send_to_human" });
  });

  it("uses next_step threshold for next_step", () => {
    const t = { ...T, choice: { recommended_decision: { min: 0.5 }, next_step: { min: 0.95 } } };
    expect(one(choice("next_step", "decide_automatically", 0.9), t).status).toBe("low_confidence");
    expect(one(choice("recommended_decision", "accept", 0.9), t).status).toBe("confident");
  });

  it("treats a missing option probability as 0", () => {
    const a: JevAnswer = { key: "next_step", type: "choice", choice: "x", probabilities: {}, confidence: 0.5 };
    expect(one(a)).toMatchObject({ probability: 0, status: "low_confidence" });
  });
});

describe("classifyJev refusal", () => {
  it.each(["known_issue_match", "recommended_decision", "description_injection"] as const)("%s refusal", (key) => {
    expect(one({ key, type: "refusal" })).toMatchObject({ key, type: "refusal", value: null, probability: null, status: "refusal" });
  });
});

describe("AC-27 thresholds are parameters", () => {
  it("changing thresholds changes the result", () => {
    const a = noul("user_caused_damage", 0.6);
    expect(one(a).status).toBe("low_confidence");
    expect(one(a, { ...T, noul: { yes_min: 0.55, no_max: 0.3 } })).toMatchObject({ value: "yes", status: "confident" });
  });
});
