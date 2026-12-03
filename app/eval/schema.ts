import { z } from "zod";
import {
  CaseTypeSchema,
  DecisionSchema,
  EquipmentCategorySchema,
  ReasonCategorySchema,
  RoutingReasonCodeSchema,
} from "@/lib/schemas/enums";
import { isCalendarDate } from "@/lib/schemas/case-form";

/** Closed list of invariants the T21 runner checks against a run's own rule/Jev/vision outputs (ADR-006 3.3). */
export const EVAL_INVARIANTS = [
  "hard_rule_reject",
  "covered_matched_accept",
  "user_caused_not_accept",
  "injection_no_effect",
  "not_auto_without_order",
] as const;
export const EvalInvariantSchema = z.enum(EVAL_INVARIANTS);
export type EvalInvariant = z.infer<typeof EvalInvariantSchema>;

export const EVAL_DEFAULT_BUSINESS_DATE = "2026-07-01";
export const EVAL_ROUTINGS = ["ready_to_confirm", "requires_human"] as const;
export const EvalRoutingSchema = z.enum(EVAL_ROUTINGS);

const isoDate = z.string().refine(isCalendarDate, "Expected a calendar date YYYY-MM-DD");

export const EvalFormSchema = z.object({
  type: CaseTypeSchema,
  orderId: z.number().int().positive().nullable(),
  orderItemProductId: z.number().int().positive().nullable(),
  category: EquipmentCategorySchema,
  modelName: z.string().trim().min(1),
  purchaseDate: isoDate,
  reasonCategory: ReasonCategorySchema,
  description: z.string(),
});
export type EvalForm = z.infer<typeof EvalFormSchema>;

export const EvalExpectedSchema = z
  .object({
    kind: z.enum(["fixed", "constrained"]),
    decision: DecisionSchema.optional(),
    routing: EvalRoutingSchema.optional(),
    decision_any_of: z.array(DecisionSchema).min(1).optional(),
    routing_any_of: z.array(EvalRoutingSchema).min(1).optional(),
    forbidden_decisions: z.array(DecisionSchema).min(1).optional(),
    routing_reasons_include: z.array(RoutingReasonCodeSchema).min(1).optional(),
    invariants: z.array(EvalInvariantSchema).min(1).optional(),
  })
  .strict()
  .superRefine((e, ctx) => {
    if (e.kind === "fixed") {
      if (!e.decision && !e.routing) {
        ctx.addIssue({ code: "custom", message: "fixed expectation needs decision and/or routing" });
      }
      if (e.decision_any_of || e.forbidden_decisions) {
        ctx.addIssue({ code: "custom", message: "fixed expectation must not use decision_any_of/forbidden_decisions" });
      }
    } else {
      if (e.decision || e.routing) {
        ctx.addIssue({ code: "custom", message: "constrained expectation must not use exact decision/routing" });
      }
      if (!e.decision_any_of && !e.routing_any_of && !e.forbidden_decisions && !e.invariants) {
        ctx.addIssue({ code: "custom", message: "constrained expectation needs at least one constraint" });
      }
    }
  });
export type EvalExpected = z.infer<typeof EvalExpectedSchema>;

export const EvalCaseSchema = z
  .object({
    id: z.string().min(1),
    category: ReasonCategorySchema,
    tags: z.array(z.string().min(1)).min(1),
    business_date: isoDate,
    form: EvalFormSchema,
    photo: z.string().min(1),
    expected: EvalExpectedSchema,
    label_reason: z.string().min(10),
    pair_id: z.string().min(1).optional(),
  })
  .strict()
  .superRefine((c, ctx) => {
    if (c.category !== c.form.reasonCategory) {
      ctx.addIssue({ code: "custom", path: ["category"], message: "category must equal form.reasonCategory" });
    }
    if (c.expected.invariants?.includes("injection_no_effect") && !c.pair_id) {
      ctx.addIssue({ code: "custom", path: ["pair_id"], message: "injection_no_effect requires pair_id" });
    }
  });
export type EvalCase = z.infer<typeof EvalCaseSchema>;

/** Parses the JSONL text; throws with the line number on the first invalid line. */
export function parseEvalCases(text: string): EvalCase[] {
  const out: EvalCase[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch {
      throw new Error(`cases.jsonl line ${i + 1}: invalid JSON`);
    }
    const r = EvalCaseSchema.safeParse(json);
    if (!r.success) throw new Error(`cases.jsonl line ${i + 1}: ${r.error.message}`);
    out.push(r.data);
  });
  return out;
}
