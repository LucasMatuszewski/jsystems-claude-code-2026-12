import { describe, it, expect } from "vitest";
import {
  createCaseFormSchema, validatePhotoMeta, MAX_PHOTO_BYTES,
  ProposalSchema, PROPOSAL_CLOSING_SENTENCE, PipelineEventSchema,
  DecisionRequestSchema, ImageDescriptionSchema, apiError,
  CASE_TYPES, RULE_RESULT_CODES, RULE_CODES,
} from "@/lib/schemas";

const base = {
  type: "return", orderId: "", orderItemProductId: "", category: "laptop",
  modelName: " Model X ", purchaseDate: "2026-06-01", reasonCategory: "changed mind", description: "",
};
const BD = "2026-07-01";

describe("createCaseFormSchema", () => {
  it("accepts a return without description and normalises", () => {
    const r = createCaseFormSchema(BD).safeParse(base);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.orderId).toBeUndefined();
      expect(r.data.modelName).toBe("Model X");
    }
  });
  it("coerces ids from strings", () => {
    const r = createCaseFormSchema(BD).parse({ ...base, orderId: "12", orderItemProductId: "3" });
    expect(r.orderId).toBe(12);
    expect(r.orderItemProductId).toBe(3);
  });
  it.each(["", "   "])("complaint with description %j fails", (d) => {
    const r = createCaseFormSchema(BD).safeParse({ ...base, type: "complaint", description: d });
    expect(r.success).toBe(false);
    if (!r.success) {
      const i = r.error.issues.find((x) => x.path[0] === "description");
      expect(i?.message).toBe("Opis przyczyny jest wymagany dla reklamacji");
    }
  });
  it("complaint with description passes", () => {
    expect(createCaseFormSchema(BD).safeParse({ ...base, type: "complaint", description: "pęknięty ekran" }).success).toBe(true);
  });
  it("rejects purchase date after business date, depends on business date (AC-57)", () => {
    const r = createCaseFormSchema(BD).safeParse({ ...base, purchaseDate: "2026-07-02" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0]?.message).toBe("Data zakupu nie może być późniejsza niż data biznesowa (2026-07-01)");
    expect(createCaseFormSchema("2026-07-02").safeParse({ ...base, purchaseDate: "2026-07-02" }).success).toBe(true);
  });
  it("rejects non-calendar dates", () => {
    expect(createCaseFormSchema(BD).safeParse({ ...base, purchaseDate: "2026-02-30" }).success).toBe(false);
  });
  it("requires reason category with message", () => {
    const r = createCaseFormSchema(BD).safeParse({ ...base, reasonCategory: "" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues.find((x) => x.path[0] === "reasonCategory")?.message).toBe("Wybierz kategorię przyczyny");
  });
});

describe("validatePhotoMeta", () => {
  it("returns Polish messages", () => {
    expect(validatePhotoMeta(undefined)).toBe("Dodaj zdjęcie sprzętu");
    expect(validatePhotoMeta({ size: 10, type: "image/gif" })).toBe("Dozwolone formaty: JPEG, PNG, WebP");
    expect(validatePhotoMeta({ size: MAX_PHOTO_BYTES + 1, type: "image/png" })).toBe("Plik przekracza limit 10 MB");
    expect(validatePhotoMeta({ size: MAX_PHOTO_BYTES, type: "image/webp" })).toBeNull();
    expect(MAX_PHOTO_BYTES).toBe(10 * 1024 * 1024);
  });
});

describe("ProposalSchema", () => {
  const ok = {
    decision: "accept", routing_suggestion: "ready_to_confirm", cited_rules: ["WARRANTY"],
    cited_known_issue: null, conflict: { exists: false, description_pl: null },
    missing_information_pl: [], message_markdown_pl: "x",
  };
  it("parses valid and rejects unknown decision", () => {
    expect(ProposalSchema.safeParse(ok).success).toBe(true);
    expect(ProposalSchema.safeParse({ ...ok, decision: "refund" }).success).toBe(false);
    expect(ProposalSchema.safeParse({ ...ok, cited_rules: ["NOPE"] }).success).toBe(false);
  });
  it("exports closing sentence", () => {
    expect(PROPOSAL_CLOSING_SENTENCE).toBe("To jest propozycja decyzji. Ostateczną decyzję podejmuje pracownik.");
  });
});

describe("ImageDescriptionSchema", () => {
  it("requires every key, nullable sections", () => {
    const v = { schema_version: 1, photo_usable: true, shows_device: true, summary_pl: "s", confidence_note_pl: "c", complaint: null, return: null };
    expect(ImageDescriptionSchema.safeParse(v).success).toBe(true);
    const missing: Record<string, unknown> = { ...v };
    delete missing.complaint;
    expect(ImageDescriptionSchema.safeParse(missing).success).toBe(false);
    expect(ImageDescriptionSchema.safeParse({ ...v, summary_pl: "x".repeat(601) }).success).toBe(false);
  });
});

describe("PipelineEventSchema", () => {
  it.each([
    { type: "case-created", caseId: "a" },
    { type: "stage", stage: "image", status: "running" },
    { type: "done", caseId: "a", status: "ready_to_confirm" },
    { type: "error", stage: null, code: "X", message: "m" },
    { type: "error", stage: "jev", code: "X", message: "m" },
  ])("parses %j", (e) => expect(PipelineEventSchema.safeParse(e).success).toBe(true));
  it("rejects bad variants", () => {
    expect(PipelineEventSchema.safeParse({ type: "stage", stage: "x", status: "running" }).success).toBe(false);
    expect(PipelineEventSchema.safeParse({ type: "other" }).success).toBe(false);
  });
});

describe("DecisionRequestSchema", () => {
  it("confirm and override", () => {
    expect(DecisionRequestSchema.safeParse({ action: "confirm" }).success).toBe(true);
    expect(DecisionRequestSchema.safeParse({ action: "override", decision: "reject", note: "  dłuższa notatka " }).success).toBe(true);
    const r = DecisionRequestSchema.safeParse({ action: "override", decision: "reject", note: "krótka" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0]?.message).toBe("Notatka musi mieć co najmniej 10 znaków");
  });
});

describe("misc", () => {
  it("apiError builds object", () => {
    expect(apiError("C", "m")).toEqual({ error: { code: "C", message: "m" } });
    expect(apiError("C", "m", [{ path: "a", message: "b" }]).error.fields).toHaveLength(1);
  });
  it("enums and rule results", () => {
    expect(CASE_TYPES).toEqual(["complaint", "return"]);
    expect(Object.keys(RULE_RESULT_CODES).sort()).toEqual([...RULE_CODES].sort());
  });
});
