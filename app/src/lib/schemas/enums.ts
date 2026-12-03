import { z } from "zod";

export const CASE_TYPES = ["complaint", "return"] as const;
export const CaseTypeSchema = z.enum(CASE_TYPES);
export type CaseType = z.infer<typeof CaseTypeSchema>;

export const DECISIONS = ["accept", "reject", "partial_refund"] as const;
export const DecisionSchema = z.enum(DECISIONS);
export type Decision = z.infer<typeof DecisionSchema>;

export const CASE_STATUSES = [
  "analysing",
  "ready_to_confirm",
  "requires_human",
  "waiting_for_information",
  "analysis_error",
  "closed",
] as const;
export const CaseStatusSchema = z.enum(CASE_STATUSES);
export type CaseStatus = z.infer<typeof CaseStatusSchema>;

export const DECISION_SOURCES = ["ai", "human"] as const;
export const DecisionSourceSchema = z.enum(DECISION_SOURCES);
export type DecisionSource = z.infer<typeof DecisionSourceSchema>;

export const EQUIPMENT_CATEGORIES = [
  "headphones",
  "laptop",
  "monitor",
  "router",
  "smartphone",
  "smartwatch",
  "tablet",
] as const;
export const EquipmentCategorySchema = z.enum(EQUIPMENT_CATEGORIES);
export type EquipmentCategory = z.infer<typeof EquipmentCategorySchema>;

export const REASON_CATEGORIES = [
  "battery issue",
  "changed mind",
  "connectivity issues",
  "damaged in transport",
  "does not meet expectations",
  "manufacturing defect",
  "performance issues",
  "screen defect",
  "wrong item delivered",
] as const;
export const ReasonCategorySchema = z.enum(REASON_CATEGORIES);
export type ReasonCategory = z.infer<typeof ReasonCategorySchema>;

export const ORDER_STATUSES = ["completed", "pending", "cancelled"] as const;
export const OrderStatusSchema = z.enum(ORDER_STATUSES);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const PIPELINE_STAGES = ["image", "rules", "jev", "agent"] as const;
export const PipelineStageSchema = z.enum(PIPELINE_STAGES);
export type PipelineStage = z.infer<typeof PipelineStageSchema>;

export const RULE_CODES = [
  "ORDER_CHECK",
  "PURCHASE_DATE",
  "DAYS_SINCE_PURCHASE",
  "RETURN_WINDOW",
  "WARRANTY",
  "KNOWN_ISSUE",
  "PRODUCT_MATCH",
] as const;
export const RuleCodeSchema = z.enum(RULE_CODES);
export type RuleCode = z.infer<typeof RuleCodeSchema>;

export const RULE_RESULT_CODES = {
  ORDER_CHECK: ["completed", "pending", "cancelled", "not_provided"],
  PURCHASE_DATE: ["from_order", "from_form", "form_mismatch"],
  DAYS_SINCE_PURCHASE: ["ok"],
  RETURN_WINDOW: ["within", "expired"],
  WARRANTY: ["valid", "expired"],
  KNOWN_ISSUE: ["covered_defect", "excluded", "no_known_issues", "no_product_card"],
  PRODUCT_MATCH: ["match", "not_in_order", "category_mismatch", "model_mismatch"],
} as const satisfies Record<RuleCode, readonly string[]>;
export type RuleResultCode = (typeof RULE_RESULT_CODES)[RuleCode][number];

export const KNOWN_ISSUE_CLASSIFICATIONS = ["covered_defect", "excluded", "no_known_issues"] as const;
export type KnownIssueClassification = (typeof KNOWN_ISSUE_CLASSIFICATIONS)[number];

export const JEV_QUESTION_KEYS = [
  "known_issue_match",
  "signs_of_use",
  "user_caused_damage",
  "recommended_decision",
  "next_step",
  "description_injection",
] as const;
export const JevQuestionKeySchema = z.enum(JEV_QUESTION_KEYS);
export type JevQuestionKey = z.infer<typeof JevQuestionKeySchema>;

export const JEV_NEXT_STEPS = ["decide_automatically", "send_to_human", "ask_for_information"] as const;
export const JevNextStepSchema = z.enum(JEV_NEXT_STEPS);
export type JevNextStep = z.infer<typeof JevNextStepSchema>;

export const JEV_JUDGMENT_STATUSES = ["confident", "low_confidence", "refusal"] as const;
export const JevJudgmentStatusSchema = z.enum(JEV_JUDGMENT_STATUSES);
export type JevJudgmentStatus = z.infer<typeof JevJudgmentStatusSchema>;

export const ROUTING_REASON_CODES = [
  "HARD_RULE",
  "ORDER_PENDING",
  "ORDER_NOT_PROVIDED",
  "PURCHASE_DATE_MISMATCH",
  "PRODUCT_NOT_IN_ORDER",
  "NO_PRODUCT_CARD",
  "JEV_LOW_CONFIDENCE",
  "JEV_REFUSAL",
  "JEV_NEXT_STEP_HUMAN",
  "JEV_UNAVAILABLE",
  "PARTIAL_REFUND_PROPOSED",
  "AGENT_CONFLICT_HARD_RULE",
  "AGENT_CONFLICT_JEV",
  "AGENT_INCONSISTENT",
  "INJECTION_SUSPECTED",
  "PHOTO_UNUSABLE_NO_INFO_REQUEST",
  "TRANSPORT_DAMAGE_USER_CAUSED",
  "JEV_ASK_FOR_INFORMATION",
  "AGENT_MISSING_INFORMATION",
] as const;
export const RoutingReasonCodeSchema = z.enum(ROUTING_REASON_CODES);
export type RoutingReasonCode = z.infer<typeof RoutingReasonCodeSchema>;

export const RoutingReasonSchema = z.object({
  code: RoutingReasonCodeSchema,
  questionKey: JevQuestionKeySchema.optional(),
});
export type RoutingReason = z.infer<typeof RoutingReasonSchema>;

export const FLAG_CODES = [
  "FORM_ORDER_MISMATCH",
  "ORDER_UNVERIFIED",
  "INJECTION_SUSPECTED",
  "JEV_UNAVAILABLE",
  "AGENT_INCONSISTENT",
  "HARD_RULE_OVERRIDES_JEV",
] as const;
export const FlagCodeSchema = z.enum(FLAG_CODES);
export type FlagCode = z.infer<typeof FlagCodeSchema>;

export const PHOTO_ERROR_CODES = [
  "PHOTO_TOO_LARGE",
  "PHOTO_UNSUPPORTED_FORMAT",
  "PHOTO_BAD_ASPECT",
  "PHOTO_MISSING",
] as const;
export const PhotoErrorCodeSchema = z.enum(PHOTO_ERROR_CODES);
export type PhotoErrorCode = z.infer<typeof PhotoErrorCodeSchema>;
