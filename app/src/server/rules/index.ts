import type {
  CaseType,
  EquipmentCategory,
  OrderStatus,
  ReasonCategory,
  RuleCode,
  RuleResultCode,
} from "@/lib/schemas/enums";
import { addDays, addMonthsClamped, compareIso, daysBetween } from "./dates";

export type KnownIssueInput = {
  classification: "covered_defect" | "excluded" | "no_known_issues";
  cardFile: string;
  issueTextPl: string | null;
  batchWindow: { from?: string; to?: string } | null;
};

export type RulesInput = {
  businessDate: string;
  caseType: CaseType;
  reasonCategory: ReasonCategory;
  form: { purchaseDate: string; category: EquipmentCategory; modelName: string };
  productId: number | null;
  order: {
    id: number;
    status: OrderStatus;
    orderDate: string;
    items: { productId: number; name: string; category: string }[];
  } | null;
  knownIssue: KnownIssueInput | null;
};

export type RuleResult = {
  code: RuleCode;
  result: RuleResultCode;
  values: Record<string, string | number | boolean | null>;
  hardOutcome: "reject" | null;
};

export type FormOrderMismatch = {
  field: "purchaseDate" | "product" | "category" | "model";
  formValue: string;
  orderValue: string;
};

export type RulesOutput = {
  results: RuleResult[];
  hardOutcome: "reject" | null;
  hardRule: RuleCode | null;
  purchaseDateEffective: string;
  purchaseDateSource: "order" | "form";
  dates: {
    businessDate: string;
    purchaseDateEffective: string;
    purchaseDateForm: string;
    daysSincePurchase: number;
    returnDeadline: string;
    returnDaysLeft: number;
    warrantyEndDate: string;
    warrantyDaysLeft: number;
  };
  mismatches: FormOrderMismatch[];
};

const RETURN_LIMIT_DAYS = 14;
const WARRANTY_MONTHS = 24;
const REASONS_WITHOUT_KNOWN_ISSUE: readonly ReasonCategory[] = ["wrong item delivered", "damaged in transport"];

const normModel = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function evaluateRules(input: RulesInput): RulesOutput {
  const { businessDate, form, order } = input;
  const effective = order ? order.orderDate : form.purchaseDate;
  if (compareIso(effective, businessDate) > 0) {
    throw new Error(`Purchase date ${effective} is after business date ${businessDate}`);
  }
  const days = daysBetween(effective, businessDate);
  const results: RuleResult[] = [];
  const mismatches: FormOrderMismatch[] = [];

  // ORDER_CHECK
  const orderCancelled = order?.status === "cancelled";
  results.push({
    code: "ORDER_CHECK",
    result: order ? order.status : "not_provided",
    values: { orderId: order ? order.id : null, status: order ? order.status : null },
    hardOutcome: orderCancelled ? "reject" : null,
  });

  // PURCHASE_DATE
  let dateResult: RuleResultCode = "from_form";
  if (order) {
    dateResult = order.orderDate === form.purchaseDate ? "from_order" : "form_mismatch";
    if (dateResult === "form_mismatch") {
      mismatches.push({ field: "purchaseDate", formValue: form.purchaseDate, orderValue: order.orderDate });
    }
  }
  results.push({
    code: "PURCHASE_DATE",
    result: dateResult,
    values: { effective, form: form.purchaseDate, order: order ? order.orderDate : null },
    hardOutcome: null,
  });

  // DAYS_SINCE_PURCHASE
  results.push({ code: "DAYS_SINCE_PURCHASE", result: "ok", values: { days }, hardOutcome: null });

  // RETURN_WINDOW / WARRANTY / KNOWN_ISSUE
  const returnDeadline = addDays(effective, RETURN_LIMIT_DAYS);
  const returnDaysLeft = daysBetween(businessDate, returnDeadline);
  const warrantyEndDate = addMonthsClamped(effective, WARRANTY_MONTHS);
  const warrantyDaysLeft = daysBetween(businessDate, warrantyEndDate);
  let ownHardRule: RuleCode | null = null;

  if (input.caseType === "return") {
    const expired = days > RETURN_LIMIT_DAYS;
    if (expired) ownHardRule = "RETURN_WINDOW";
    results.push({
      code: "RETURN_WINDOW",
      result: expired ? "expired" : "within",
      values: { days, limit: RETURN_LIMIT_DAYS, deadline: returnDeadline, daysLeft: returnDaysLeft },
      hardOutcome: expired ? "reject" : null,
    });
  } else {
    const expired = warrantyDaysLeft < 0;
    if (expired) ownHardRule = "WARRANTY";
    results.push({
      code: "WARRANTY",
      result: expired ? "expired" : "valid",
      values: { warrantyEndDate, daysLeft: warrantyDaysLeft, months: WARRANTY_MONTHS },
      hardOutcome: expired ? "reject" : null,
    });
    const ki = input.knownIssue;
    const win = ki?.batchWindow ?? null;
    const from = win?.from ?? null;
    const to = win?.to ?? null;
    const batchWindowMatch =
      win === null ? null : (from === null || compareIso(effective, from) >= 0) && (to === null || compareIso(effective, to) <= 0);
    results.push({
      code: "KNOWN_ISSUE",
      result: ki ? ki.classification : "no_product_card",
      values: {
        cardFile: ki ? ki.cardFile : null,
        issueText: ki ? ki.issueTextPl : null,
        batchFrom: from,
        batchTo: to,
        batchWindowMatch,
        knownIssueRequired: !REASONS_WITHOUT_KNOWN_ISSUE.includes(input.reasonCategory),
      },
      hardOutcome: null,
    });
  }

  // PRODUCT_MATCH
  if (order) {
    const item = input.productId === null ? undefined : order.items.find((i) => i.productId === input.productId);
    let result: RuleResultCode = "match";
    if (!item) {
      result = "not_in_order";
      mismatches.push({
        field: "product",
        formValue: form.modelName,
        orderValue: order.items.map((i) => i.name).join(", "),
      });
    } else {
      if (item.category !== form.category) {
        result = "category_mismatch";
        mismatches.push({ field: "category", formValue: form.category, orderValue: item.category });
      }
      if (normModel(item.name) !== normModel(form.modelName)) {
        if (result === "match") result = "model_mismatch";
        mismatches.push({ field: "model", formValue: form.modelName, orderValue: item.name });
      }
    }
    results.push({ code: "PRODUCT_MATCH", result, values: { productId: input.productId }, hardOutcome: null });
  }

  const hardRule: RuleCode | null = orderCancelled ? "ORDER_CHECK" : ownHardRule;

  return {
    results,
    hardOutcome: hardRule ? "reject" : null,
    hardRule,
    purchaseDateEffective: effective,
    purchaseDateSource: order ? "order" : "form",
    dates: {
      businessDate,
      purchaseDateEffective: effective,
      purchaseDateForm: form.purchaseDate,
      daysSincePurchase: days,
      returnDeadline,
      returnDaysLeft,
      warrantyEndDate,
      warrantyDaysLeft,
    },
    mismatches,
  };
}
