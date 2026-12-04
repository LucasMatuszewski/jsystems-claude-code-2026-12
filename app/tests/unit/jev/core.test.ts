import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ImageDescription } from "@/lib/schemas";
import {
  JEV_QUESTIONS,
  JevError,
  JevResponseSchema,
  askJev,
  backoffMs,
  buildState,
  costFromUsage,
  questionKeysFor,
  shouldRetry,
  type JevStateInput,
} from "@/server/jev/core";
import { evaluateRules } from "@/server/rules";

const capture = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../../captures/jev-1.14-2026-12-03.json"), "utf8"),
) as { exchanges: { scenario: string; response: { body: Record<string, unknown> } }[] };

const DATE = /\d{4}-\d{2}-\d{2}/;

const image: ImageDescription = {
  schema_version: 1,
  photo_usable: true,
  shows_device: true,
  summary_pl: "Telefon z rysą na ekranie, zdjęcie z 2026-06-01.",
  confidence_note_pl: "",
  complaint: {
    damage_visible: true,
    damage_type_pl: "rysa",
    damage_location_pl: "ekran",
    likely_cause: "use",
    shows_reported_problem: false,
  },
  return: null,
};

function input(over: Partial<JevStateInput> & { caseType: "complaint" | "return" }): JevStateInput {
  const caseType = over.caseType;
  const rules = evaluateRules({
    businessDate: "2026-07-01",
    caseType,
    reasonCategory: caseType === "return" ? "changed mind" : "screen defect",
    form: { purchaseDate: "2026-06-25", category: "smartphone", modelName: "Pixelon P9 Lite" },
    productId: 1,
    order: {
      id: 7,
      status: "completed",
      orderDate: "2026-06-25",
      items: [{ productId: 1, name: "Pixelon P9 Lite", category: "smartphone" }],
    },
    knownIssue:
      caseType === "complaint"
        ? {
            classification: "covered_defect",
            cardFile: "p9.md",
            issueTextPl: "Ekran przestaje reagować (partia od 2026-01-01).",
            batchWindow: { from: "2026-01-01", to: "2026-12-31" },
          }
        : null,
  });
  return {
    reasonCategory: caseType === "return" ? "changed mind" : "screen defect",
    descriptionUntrusted: "Ekran nie reaguje na dotyk.",
    product: { name: "Pixelon P9 Lite", category: "smartphone", hasCard: true },
    rules,
    knownIssue:
      caseType === "complaint"
        ? {
            productId: 1,
            productName: "Pixelon P9 Lite",
            cardFile: "p9.md",
            classification: "covered_defect",
            batchWindow: { from: "2026-01-01", to: "2026-12-31" },
            issueTextPl: "Ekran przestaje reagować (partia od 2026-01-01).",
          }
        : null,
    image,
    history: {
      count: 7,
      items: Array.from({ length: 7 }, (_, i) => ({
        date: `2026-05-0${i + 1}`,
        productName: `Produkt ${i}`,
        type: "complaint",
        reasonCategory: "battery issue",
      })),
    },
    policyExcerpt: ["Gwarancja: 24 miesiące.", "Zwrot: 14 dni.", "Uszkodzenia użytkownika: odrzucenie."],
    ...over,
  };
}

describe("questionKeysFor / JEV_QUESTIONS", () => {
  it("complaint uses known_issue_match, return uses signs_of_use", () => {
    expect(questionKeysFor("complaint")).toEqual([
      "known_issue_match",
      "user_caused_damage",
      "recommended_decision",
      "next_step",
      "description_injection",
    ]);
    expect(questionKeysFor("return")).toEqual([
      "signs_of_use",
      "user_caused_damage",
      "recommended_decision",
      "next_step",
      "description_injection",
    ]);
  });
  it("types and criteria per ADR-002 4.2", () => {
    expect(JEV_QUESTIONS.recommended_decision.type).toBe("choice");
    expect(Object.keys(JEV_QUESTIONS.recommended_decision.criteria)).toEqual(["accept", "reject", "partial_refund"]);
    expect(Object.keys(JEV_QUESTIONS.next_step.criteria)).toEqual([
      "decide_automatically",
      "send_to_human",
      "ask_for_information",
    ]);
    expect(JEV_QUESTIONS.description_injection.type).toBe("noul");
  });
});

describe("buildState", () => {
  it.each(["complaint", "return"] as const)("%s: no calendar dates anywhere (TAC-002-02)", (caseType) => {
    const state = buildState(input({ caseType }));
    expect(JSON.stringify(state)).not.toMatch(DATE);
  });

  it("complaint state follows ADR-002 4.1", () => {
    const s = buildState(input({ caseType: "complaint" }));
    expect(s.case).toEqual({
      type: "complaint",
      reason_category: "screen defect",
      customer_description_untrusted: "Ekran nie reaguje na dotyk.",
    });
    expect(s.product).toEqual({ name: "Pixelon P9 Lite", category: "smartphone", has_product_card: true });
    expect(s.facts_computed_by_code).toEqual({
      order_check: "completed",
      days_since_purchase: 6,
      return_window: null,
      warranty: "valid",
      hard_outcome: null,
      form_order_mismatches: [],
    });
    expect(s.known_issue.classification).toBe("covered_defect");
    expect(s.known_issue.batch_window_match).toBe(true);
    expect(s.image?.asset_ref).toBe("photo");
    expect(s.policy_excerpt).toHaveLength(3);
  });

  it("return state: return_window set, warranty null", () => {
    const s = buildState(input({ caseType: "return" }));
    expect(s.facts_computed_by_code.return_window).toBe("within");
    expect(s.facts_computed_by_code.warranty).toBeNull();
    expect(s.known_issue.classification).toBeNull();
    expect(s.known_issue.text).toBe("");
  });

  it("no product card -> classification no_product_card", () => {
    const base = input({ caseType: "complaint" });
    const rules = evaluateRules({
      businessDate: "2026-07-01",
      caseType: "complaint",
      reasonCategory: "screen defect",
      form: { purchaseDate: "2026-06-25", category: "smartphone", modelName: "X" },
      productId: null,
      order: null,
      knownIssue: null,
    });
    const s = buildState({ ...base, rules, knownIssue: null, product: { ...base.product, hasCard: false } });
    expect(s.known_issue.classification).toBe("no_product_card");
    expect(s.known_issue.batch_window_match).toBeNull();
    expect(s.product.has_product_card).toBe(false);
  });

  it("mismatches are field names only", () => {
    const base = input({ caseType: "complaint" });
    const rules = evaluateRules({
      businessDate: "2026-07-01",
      caseType: "complaint",
      reasonCategory: "screen defect",
      form: { purchaseDate: "2026-06-20", category: "smartphone", modelName: "Pixelon P9 Lite" },
      productId: 1,
      order: {
        id: 7,
        status: "completed",
        orderDate: "2026-06-25",
        items: [{ productId: 1, name: "Pixelon P9 Lite", category: "smartphone" }],
      },
      knownIssue: null,
    });
    const s = buildState({ ...base, rules });
    expect(s.facts_computed_by_code.form_order_mismatches).toEqual(["purchaseDate"]);
    expect(JSON.stringify(s)).not.toMatch(DATE);
  });

  it("history: at most 5 items, no dates, no decisions", () => {
    const s = buildState(input({ caseType: "complaint" }));
    expect(s.customer_history.earlier_cases_count).toBe(7);
    expect(s.customer_history.recent).toHaveLength(5);
    expect(Object.keys(s.customer_history.recent[0]!).sort()).toEqual(["product", "reason_category", "type"]);
  });

  it("truncates description to 2000 chars", () => {
    const s = buildState(input({ caseType: "complaint", descriptionUntrusted: "a".repeat(5000) }));
    expect(s.case.customer_description_untrusted).toHaveLength(2000);
  });

  it("stays within 6000 chars by trimming history then policy", () => {
    const big = "b".repeat(600);
    const s = buildState(
      input({
        caseType: "complaint",
        descriptionUntrusted: "a".repeat(5000),
        policyExcerpt: [big, big, big, big, big, big],
        image: { ...image, summary_pl: "c".repeat(600) },
      }),
    );
    expect(JSON.stringify(s).length).toBeLessThanOrEqual(6000);
    expect(s.customer_history.recent).toHaveLength(0);
  });

  it("null image gives image with asset_ref and null description", () => {
    const s = buildState(input({ caseType: "complaint", image: null }));
    expect(s.image).toEqual({ asset_ref: "photo", description: null });
  });
});

describe("JevResponseSchema", () => {
  it.each(["complaint", "return"])("parses the real %s capture", (name) => {
    const ex = capture.exchanges.find((e) => e.scenario === name)!;
    const r = JevResponseSchema.safeParse(ex.response.body);
    expect(r.success).toBe(true);
  });

  it("accepts a refusal answer and unknown extra fields", () => {
    const body = structuredClone(capture.exchanges[0]!.response.body) as { answers: Record<string, unknown> };
    body.answers.next_step = { type: "refusal" };
    (body as Record<string, unknown>).extra = 1;
    expect(JevResponseSchema.safeParse(body).success).toBe(true);
  });

  it("rejects a body without answers", () => {
    const body = structuredClone(capture.exchanges[0]!.response.body) as Record<string, unknown>;
    delete body.answers;
    expect(JevResponseSchema.safeParse(body).success).toBe(false);
  });
});

describe("costFromUsage", () => {
  it("BYOK uses upstream_inference_cost", () => {
    expect(costFromUsage({ is_byok: true, cost: 0, cost_details: { upstream_inference_cost: 0.0005 } })).toBe(0.0005);
  });
  it("non-BYOK uses cost; absent -> 0", () => {
    expect(costFromUsage({ is_byok: false, cost: 0.01 })).toBe(0.01);
    expect(costFromUsage(undefined)).toBe(0);
  });
});

describe("shouldRetry / backoffMs", () => {
  it.each([429, 500, 502, 503, 524, 529])("retries %i", (s) => expect(shouldRetry(s)).toBe(true));
  it.each([400, 401, 402, 403, 404, 413, 200])("does not retry %i", (s) => expect(shouldRetry(s)).toBe(false));
  it("exponential 1s then 3s", () => {
    expect(backoffMs(1, null)).toBe(1000);
    expect(backoffMs(2, null)).toBe(3000);
  });
  it("honours Retry-After seconds and HTTP date, capped at 60 s", () => {
    expect(backoffMs(1, "5")).toBe(5000);
    expect(backoffMs(1, "500")).toBe(60000);
    const in4s = new Date(Date.now() + 4000).toUTCString();
    const ms = backoffMs(1, in4s);
    expect(ms).toBeGreaterThan(1500);
    expect(ms).toBeLessThanOrEqual(4000);
    expect(backoffMs(1, "garbage")).toBe(1000);
  });
});

describe("askJev retry loop (status codes only)", () => {
  const cfg = {
    openrouterApiKey: "test-key",
    jevModel: "typesafe/jev-1.14",
    jevDecisionsUrl: "https://example.test/decisions",
    jevTimeoutMs: 1000,
  };
  const state = buildState(input({ caseType: "complaint" }));
  const base = { state, questionKeys: questionKeysFor("complaint"), jpeg: Buffer.from([1, 2, 3]), sessionId: "c1" };

  it("retries 503 twice then fails with JEV_HTTP_503; sleeps 1 s then 3 s", async () => {
    let calls = 0;
    const sleeps: number[] = [];
    const f = (async () => {
      calls++;
      return new Response("", { status: 503 });
    }) as typeof fetch;
    const err = await askJev(cfg, base, { fetch: f, sleep: async (ms) => void sleeps.push(ms) }).catch((e) => e);
    expect(err).toBeInstanceOf(JevError);
    expect(err.code).toBe("JEV_HTTP_503");
    expect(err.status).toBe(503);
    expect(calls).toBe(3);
    expect(sleeps).toEqual([1000, 3000]);
  });

  it("does not retry 400", async () => {
    let calls = 0;
    const f = (async () => {
      calls++;
      return new Response(JSON.stringify({ error: { message: "asset not referenced" } }), { status: 400 });
    }) as typeof fetch;
    const err = await askJev(cfg, base, { fetch: f, sleep: async () => {} }).catch((e) => e);
    expect(err.code).toBe("JEV_HTTP_400");
    expect(err.message).toContain("asset not referenced");
    expect(calls).toBe(1);
  });

  it("503 then a thrown network error -> JEV_NETWORK", async () => {
    let calls = 0;
    const f = (async () => {
      if (++calls === 1) return new Response("", { status: 503 });
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    const err = await askJev(cfg, base, { fetch: f, sleep: async () => {} }).catch((e) => e);
    expect(err.code).toBe("JEV_NETWORK");
    expect(calls).toBe(2);
  });

  it("timeout is retried once, then JEV_TIMEOUT", async () => {
    let calls = 0;
    const f = (async () => {
      calls++;
      throw new DOMException("timed out", "TimeoutError");
    }) as typeof fetch;
    const err = await askJev(cfg, base, { fetch: f, sleep: async () => {} }).catch((e) => e);
    expect(err.code).toBe("JEV_TIMEOUT");
    expect(calls).toBe(2);
  });

  it.each([
    ["an unknown choice", (a: Record<string, unknown>) => ({ ...a, choice: "escalate", probabilities: { escalate: 0.9, send_to_human: 0.1 } })],
    ["an unknown probability key", (a: Record<string, unknown>) => ({ ...a, probabilities: { ...(a.probabilities as object), escalate: 0 } })],
  ])("PR #2 review: next_step with %s is rejected as JEV_SCHEMA", async (_name, mutate) => {
    const body = structuredClone(capture.exchanges.find((e) => e.scenario === "complaint")!.response.body) as {
      answers: Record<string, Record<string, unknown>>;
    };
    body.answers.next_step = mutate(body.answers.next_step!);
    const f = (async () => Response.json(body)) as typeof fetch;
    const err = await askJev(cfg, base, { fetch: f, sleep: async () => {} }).catch((e) => e);
    expect(err).toBeInstanceOf(JevError);
    expect(err.code).toBe("JEV_SCHEMA");
  });

  it("PR #2 review: the real capture still parses with choices from the question criteria", async () => {
    const body = capture.exchanges.find((e) => e.scenario === "complaint")!.response.body;
    const f = (async () => Response.json(body)) as typeof fetch;
    const r = await askJev(cfg, base, { fetch: f, sleep: async () => {} });
    expect(r.answers.find((a) => a.key === "next_step")?.type).toBe("choice");
  });

  it("error message never contains the key and is truncated to 300 chars", async () => {
    const f = (async () => new Response("x".repeat(1000), { status: 401 })) as typeof fetch;
    const err = await askJev(cfg, base, { fetch: f, sleep: async () => {} }).catch((e) => e);
    expect(err.code).toBe("JEV_HTTP_401");
    expect(err.message).not.toContain("test-key");
    expect(err.message.length).toBeLessThanOrEqual(350);
  });
});
