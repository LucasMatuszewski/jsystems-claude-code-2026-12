import { decisionLabelFor, formatDateTime, JEV_NEXT_STEP_LABELS, RULE_RESULT_LABELS, type RuleResultKey } from "@/lib/labels";
import type { CaseType, JevNextStep } from "@/lib/schemas/enums";

/** ISO timestamp -> "YYYY-MM-DD HH:mm" in Europe/Warsaw, the same as the case list. */
export function formatTimestamp(iso: string): string {
  return formatDateTime(iso);
}

export function ruleResultLabel(ruleCode: string, resultCode: string): string {
  return RULE_RESULT_LABELS[`${ruleCode}.${resultCode}` as RuleResultKey] ?? "—";
}

export function decisionLabel(caseType: CaseType, d: string | null | undefined): string {
  return decisionLabelFor(caseType, d);
}

type Values = Record<string, unknown>;
const asValues = (v: unknown): Values => (v && typeof v === "object" ? (v as Values) : {});

/** Polish one-line summary of the computed values of a rule. */
export function formatRuleValues(ruleCode: string, raw: unknown): string | null {
  const v = asValues(raw);
  switch (ruleCode) {
    case "ORDER_CHECK":
      return v.orderId != null ? `zamówienie #${String(v.orderId)}` : null;
    case "PURCHASE_DATE":
      return v.order
        ? `obowiązuje ${String(v.effective)} (zamówienie: ${String(v.order)}, formularz: ${String(v.form)})`
        : `obowiązuje ${String(v.effective)}`;
    case "DAYS_SINCE_PURCHASE":
      return v.days != null ? `${String(v.days)} dni` : null;
    case "RETURN_WINDOW":
      return v.days != null && v.limit != null ? `${String(v.days)} / ${String(v.limit)} dni` : null;
    case "WARRANTY":
      return v.warrantyEndDate != null ? `gwarancja do ${String(v.warrantyEndDate)}` : null;
    default:
      return null;
  }
}

export function jevValueLabel(caseType: CaseType, questionKey: string, value: string | null): string {
  if (value === null) return "—";
  if (value === "yes") return "tak";
  if (value === "no") return "nie";
  if (questionKey === "recommended_decision") return decisionLabel(caseType, value);
  if (questionKey === "next_step") return JEV_NEXT_STEP_LABELS[value as JevNextStep] ?? "—";
  if (questionKey === "known_issue_match") return ruleResultLabel("KNOWN_ISSUE", value);
  return "—";
}
