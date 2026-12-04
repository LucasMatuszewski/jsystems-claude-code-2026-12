// Case dossier for the decision agent (ADR-001 §4). Pure: no `server-only`, no I/O.
import type { CaseType, FlagCode, ImageDescription, ReasonCategory, RuleCode, RuleResultCode } from "@/lib/schemas";
import {
  FLAG_LABELS,
  JEV_QUESTION_LABELS,
  REASON_CATEGORY_LABELS,
  RULE_RESULT_LABELS,
  formatRoutingReason,
  type RuleResultKey,
} from "@/lib/labels";
import type { KnownIssueEntry } from "@/server/kb/core";
import type { JevJudgment, RoutingResult } from "@/server/routing";
import type { RulesOutput } from "@/server/rules";

export type CaseDossier = {
  case: { type: CaseType; reason_category: ReasonCategory; reason_category_pl: string; description_untrusted: string };
  product: { id: number | null; name: string; category: string; supplier: string | null; has_card: boolean };
  dates: {
    business_date: string;
    purchase_date_effective: string;
    purchase_date_source: "order" | "form";
    purchase_date_form: string;
    days_since_purchase: number;
    return_deadline: string;
    return_days_left: number;
    warranty_end_date: string;
    warranty_days_left: number;
  };
  order: { id: number | null; status: string | null; verified: boolean };
  rules: {
    code: RuleCode;
    result: RuleResultCode;
    result_pl: string;
    values: Record<string, string | number | boolean | null>;
    hard_outcome: "reject" | null;
  }[];
  hard_rule: string | null;
  known_issue: { classification: string; text: string | null; batch_window_match: boolean | null } | null;
  jev:
    | {
        key: string;
        label_pl: string;
        value: string | null;
        probability: number | null;
        threshold: number;
        status: string;
      }[]
    | null;
  routing: { status: string; reasons: { code: string; label_pl: string }[] };
  flags: { code: FlagCode; label_pl: string }[];
  image: ImageDescription | null;
  history: {
    count: number;
    items: {
      date: string;
      product: string;
      type: string;
      reason_category: string;
      historical_decision: string;
      unreliable_reference: true;
    }[];
  };
  added_information_untrusted: string | null;
};

export type DossierInput = {
  caseType: CaseType;
  reasonCategory: ReasonCategory;
  descriptionUntrusted: string;
  product: { id: number | null; name: string; category: string; supplier: string | null; hasCard: boolean };
  order: { id: number | null; status: string | null; verified: boolean };
  rules: RulesOutput;
  knownIssue: KnownIssueEntry | null;
  jev: JevJudgment[] | null;
  routing: RoutingResult;
  image: ImageDescription | null;
  history: { count: number; items: { date: string; product: string; type: string; reasonCategory: string; historicalDecision: string }[] };
  addedInformation: string | null;
};

export function buildDossier(i: DossierInput): CaseDossier {
  const d = i.rules.dates;
  const kiRule = i.rules.results.find((r) => r.code === "KNOWN_ISSUE");
  const batch = kiRule?.values.batchWindowMatch;
  return {
    case: {
      type: i.caseType,
      reason_category: i.reasonCategory,
      reason_category_pl: REASON_CATEGORY_LABELS[i.reasonCategory],
      description_untrusted: i.descriptionUntrusted,
    },
    product: {
      id: i.product.id,
      name: i.product.name,
      category: i.product.category,
      supplier: i.product.supplier,
      has_card: i.product.hasCard,
    },
    dates: {
      business_date: d.businessDate,
      purchase_date_effective: d.purchaseDateEffective,
      purchase_date_source: i.rules.purchaseDateSource,
      purchase_date_form: d.purchaseDateForm,
      days_since_purchase: d.daysSincePurchase,
      return_deadline: d.returnDeadline,
      return_days_left: d.returnDaysLeft,
      warranty_end_date: d.warrantyEndDate,
      warranty_days_left: d.warrantyDaysLeft,
    },
    order: { id: i.order.id, status: i.order.status, verified: i.order.verified },
    rules: i.rules.results.map((r) => ({
      code: r.code,
      result: r.result,
      result_pl: RULE_RESULT_LABELS[`${r.code}.${r.result}` as RuleResultKey] ?? r.result,
      values: r.values,
      hard_outcome: r.hardOutcome,
    })),
    hard_rule: i.rules.hardRule,
    known_issue: i.knownIssue
      ? {
          classification: i.knownIssue.classification,
          text: i.knownIssue.issueTextPl,
          batch_window_match: typeof batch === "boolean" ? batch : null,
        }
      : null,
    jev: i.jev
      ? i.jev.map((j) => ({
          key: j.key,
          label_pl: JEV_QUESTION_LABELS[j.key],
          value: j.value,
          probability: j.probability,
          threshold: j.threshold,
          status: j.status,
        }))
      : null,
    routing: {
      status: i.routing.status,
      reasons: i.routing.reasons.map((r) => ({ code: r.code, label_pl: formatRoutingReason(r) })),
    },
    flags: i.routing.flags.map((code) => ({ code, label_pl: FLAG_LABELS[code] })),
    image: i.image,
    history: {
      count: i.history.count,
      items: i.history.items.map((h) => ({
        date: h.date,
        product: h.product,
        type: h.type,
        reason_category: h.reasonCategory,
        historical_decision: h.historicalDecision,
        unreliable_reference: true as const,
      })),
    },
    added_information_untrusted: i.addedInformation,
  };
}
