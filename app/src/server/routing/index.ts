import type {
  CaseType,
  Decision,
  FlagCode,
  ImageDescription,
  JevQuestionKey,
  Proposal,
  ReasonCategory,
  RoutingReason,
} from "@/lib/schemas";
import { PROPOSAL_CLOSING_SENTENCE } from "@/lib/schemas";
import type { Thresholds } from "@/server/config/parse";
import type { RulesOutput } from "@/server/rules";

// ---------------------------------------------------------------------------
// Jev classification (ADR-002 §3.4)
// ---------------------------------------------------------------------------

export type JevAnswer =
  | { key: JevQuestionKey; type: "noul"; noul: number }
  | { key: JevQuestionKey; type: "choice"; choice: string; probabilities: Record<string, number>; confidence: number }
  | { key: JevQuestionKey; type: "refusal" };

export type JevJudgment = {
  key: JevQuestionKey;
  type: "noul" | "choice" | "refusal";
  /** noul: 'yes' | 'no' | null (low); choice: the option; refusal: null. */
  value: string | null;
  /** noul: the noul value; choice: probability of the chosen option; refusal: null. */
  probability: number | null;
  /** Threshold applied (noul: yes_min for display). */
  threshold: number;
  status: "confident" | "low_confidence" | "refusal";
};

function classifyOne(a: JevAnswer, t: Thresholds): JevJudgment {
  const isInjection = a.key === "description_injection";
  const noulThreshold = isInjection ? t.injection.flag_min : t.noul.yes_min;
  const choiceThreshold = a.key === "next_step" ? t.choice.next_step.min : t.choice.recommended_decision.min;

  if (a.type === "refusal") {
    return { key: a.key, type: "refusal", value: null, probability: null, threshold: noulThreshold, status: "refusal" };
  }
  if (a.type === "choice") {
    const probability = a.probabilities[a.choice] ?? 0;
    return {
      key: a.key,
      type: "choice",
      value: a.choice,
      probability,
      threshold: choiceThreshold,
      status: probability >= choiceThreshold ? "confident" : "low_confidence",
    };
  }
  const base = { key: a.key, type: "noul" as const, probability: a.noul, threshold: noulThreshold };
  if (isInjection) {
    return { ...base, value: a.noul >= noulThreshold ? "yes" : "no", status: "confident" };
  }
  if (a.noul >= t.noul.yes_min) return { ...base, value: "yes", status: "confident" };
  if (a.noul <= t.noul.no_max) return { ...base, value: "no", status: "confident" };
  return { ...base, value: null, status: "low_confidence" };
}

export function classifyJev(answers: JevAnswer[], t: Thresholds): JevJudgment[] {
  return answers.map((a) => classifyOne(a, t));
}

// ---------------------------------------------------------------------------
// Proposal consistency (ADR-002 §3.5)
// ---------------------------------------------------------------------------

export type Violation = {
  code:
    | "DECISION_VS_HARD_RULE"
    | "DECISION_VS_JEV_NO_CONFLICT"
    | "DECISION_VS_JEV"
    | "CITED_RULES_EMPTY"
    | "CITED_RULE_UNKNOWN"
    | "FOREIGN_DATE"
    | "WRONG_NUMBER"
    | "KNOWN_ISSUE_NOT_CITED"
    | "MISSING_CLOSING_SENTENCE";
  detail: string;
};

export type ProposalContext = {
  caseType: CaseType;
  rules: RulesOutput;
  jev: JevJudgment[] | null;
  historyDates: string[];
  /** Batch window dates of the product's known issue (from the card); the agent is told to quote them. */
  knownIssueDates?: string[];
};

const DATE_RE = /\d{4}-\d{2}-\d{2}/g;
const COUNT_RE = /(?<![\d-])(\d+)\s*(dni|dnia|dzień|dzien|miesięcy|miesiące|miesiąca)(?![\p{L}])/gu;

function confidentJev(jev: JevJudgment[] | null, key: JevQuestionKey): JevJudgment | undefined {
  return jev?.find((j) => j.key === key && j.status === "confident");
}

export function checkProposal(p: Proposal, ctx: ProposalContext): { ok: boolean; violations: Violation[] } {
  const { rules } = ctx;
  const violations: Violation[] = [];
  const add = (code: Violation["code"], detail: string) => violations.push({ code, detail });

  if (rules.hardOutcome) {
    if (p.decision !== rules.hardOutcome) {
      add("DECISION_VS_HARD_RULE", `hard rule ${rules.hardRule} requires ${rules.hardOutcome}, proposal is ${p.decision}`);
    }
  } else {
    const rec = confidentJev(ctx.jev, "recommended_decision");
    if (rec && rec.value !== p.decision) {
      add(
        p.conflict.exists ? "DECISION_VS_JEV" : "DECISION_VS_JEV_NO_CONFLICT",
        `Jev recommends ${rec.value}, proposal is ${p.decision}`,
      );
    }
  }

  if (p.cited_rules.length === 0) add("CITED_RULES_EMPTY", "cited_rules is empty");
  const known = new Set<string>(rules.results.map((r) => r.code));
  for (const code of p.cited_rules) {
    if (!known.has(code)) add("CITED_RULE_UNKNOWN", `rule ${code} is not in the dossier`);
  }

  const d = rules.dates;
  const allowedDates = new Set([
    d.businessDate,
    d.purchaseDateEffective,
    d.purchaseDateForm,
    d.returnDeadline,
    d.warrantyEndDate,
    ...ctx.historyDates,
    ...(ctx.knownIssueDates ?? []),
  ]);
  const text = p.message_markdown_pl;
  for (const date of new Set(text.match(DATE_RE) ?? [])) {
    if (!allowedDates.has(date)) add("FOREIGN_DATE", `date ${date} is not a computed or history date`);
  }

  // Day counts: computed values and the 14-day window; month counts: only the 24-month warranty.
  const allowedDays = new Set<number>([d.daysSincePurchase, 14]);
  if (d.returnDaysLeft >= 0) allowedDays.add(d.returnDaysLeft);
  if (d.warrantyDaysLeft >= 0) allowedDays.add(d.warrantyDaysLeft);
  const allowedMonths = new Set<number>([24]);
  const seen = new Set<string>();
  for (const m of text.matchAll(COUNT_RE)) {
    const n = Number(m[1]);
    const months = m[2]!.startsWith("miesi");
    const key = `${months ? "m" : "d"}${n}`;
    if (!(months ? allowedMonths : allowedDays).has(n) && !seen.has(key)) {
      seen.add(key);
      add("WRONG_NUMBER", `number ${n} ${months ? "months" : "days"} does not match any computed value`);
    }
  }

  if (ctx.caseType === "complaint") {
    const ki = rules.results.find((r) => r.code === "KNOWN_ISSUE");
    if ((ki?.result === "covered_defect" || ki?.result === "excluded") && p.cited_known_issue === null) {
      add("KNOWN_ISSUE_NOT_CITED", `KNOWN_ISSUE is ${ki.result} but cited_known_issue is null`);
    }
  }

  if (!text.trim().endsWith(PROPOSAL_CLOSING_SENTENCE)) {
    add("MISSING_CLOSING_SENTENCE", "message does not end with the closing sentence");
  }

  return { ok: violations.length === 0, violations };
}

export function violationsToReasons(v: Violation[], regenerated: boolean): RoutingReason[] {
  const reasons: RoutingReason[] = [];
  if (v.some((x) => x.code === "DECISION_VS_HARD_RULE")) reasons.push({ code: "AGENT_CONFLICT_HARD_RULE" });
  if (v.some((x) => x.code === "DECISION_VS_JEV")) reasons.push({ code: "AGENT_CONFLICT_JEV" });
  if (regenerated && v.some((x) => x.code !== "DECISION_VS_HARD_RULE" && x.code !== "DECISION_VS_JEV")) {
    reasons.push({ code: "AGENT_INCONSISTENT" });
  }
  return reasons;
}

// ---------------------------------------------------------------------------
// Routing (PRD §11.4)
// ---------------------------------------------------------------------------

export type RoutingInput = {
  caseType: CaseType;
  reasonCategory: ReasonCategory;
  rules: RulesOutput;
  /** null = Jev unavailable */
  jev: JevJudgment[] | null;
  image: ImageDescription | null;
  /** absent = pre-agent routing */
  proposal?: Proposal | null;
  proposalCheck?: { violations: Violation[]; regenerated: boolean } | null;
};

export type RoutingResult = {
  status: "ready_to_confirm" | "requires_human" | "waiting_for_information";
  reasons: RoutingReason[];
  flags: FlagCode[];
  /** Hard outcome or the proposal decision. */
  decision: Decision | null;
};

function photoUnusable(image: ImageDescription | null, caseType: CaseType): boolean {
  if (!image) return false;
  if (!image.photo_usable) return true;
  // PRD 11.4: the photo shows neither the device nor the reported problem. Many reported problems
  // (battery, performance, connectivity) cannot be seen in a photo, so a visible device is enough.
  if (caseType === "complaint" && image.complaint) return !image.shows_device && !image.complaint.shows_reported_problem;
  return !image.shows_device;
}

export function route(input: RoutingInput): RoutingResult {
  const { rules, jev, proposal } = input;
  const flags: FlagCode[] = [];
  const flag = (f: FlagCode) => {
    if (!flags.includes(f)) flags.push(f);
  };
  const info: RoutingReason[] = [];
  const human: RoutingReason[] = [];
  const resultOf = (code: string) => rules.results.find((r) => r.code === code);

  const recommended = confidentJev(jev, "recommended_decision");
  const nextStep = confidentJev(jev, "next_step");

  // 1. Hard outcome
  if (rules.hardOutcome) {
    info.push({ code: "HARD_RULE" });
    if (recommended && recommended.value !== rules.hardOutcome) flag("HARD_RULE_OVERRIDES_JEV");
  }

  // 2. Human reasons
  const order = resultOf("ORDER_CHECK")?.result;
  if (order === "pending") human.push({ code: "ORDER_PENDING" });
  if (order === "not_provided") {
    human.push({ code: "ORDER_NOT_PROVIDED" });
    flag("ORDER_UNVERIFIED");
  }
  if (resultOf("PURCHASE_DATE")?.result === "form_mismatch") {
    human.push({ code: "PURCHASE_DATE_MISMATCH" });
    flag("FORM_ORDER_MISMATCH");
  }
  const product = resultOf("PRODUCT_MATCH")?.result;
  if (product === "not_in_order") human.push({ code: "PRODUCT_NOT_IN_ORDER" });
  if (product === "not_in_order" || product === "category_mismatch" || product === "model_mismatch") {
    flag("FORM_ORDER_MISMATCH");
  }
  const ki = resultOf("KNOWN_ISSUE");
  if (input.caseType === "complaint" && ki?.result === "no_product_card" && ki.values.knownIssueRequired === true) {
    human.push({ code: "NO_PRODUCT_CARD" });
  }

  if (jev) {
    for (const j of jev) {
      // description_injection only feeds the injection flag when unsure, but a refusal always goes to a human (ADR-002 3.4).
      if (j.key === "description_injection" && j.status !== "refusal") continue;
      if (j.status === "low_confidence") human.push({ code: "JEV_LOW_CONFIDENCE", questionKey: j.key });
      if (j.status === "refusal") human.push({ code: "JEV_REFUSAL", questionKey: j.key });
    }
    if (nextStep?.value === "send_to_human") human.push({ code: "JEV_NEXT_STEP_HUMAN" });
  } else {
    human.push({ code: "JEV_UNAVAILABLE" });
    flag("JEV_UNAVAILABLE");
  }

  if (recommended?.value === "partial_refund" || proposal?.decision === "partial_refund") {
    human.push({ code: "PARTIAL_REFUND_PROPOSED" });
  }

  if (input.proposalCheck) {
    const agent = violationsToReasons(input.proposalCheck.violations, input.proposalCheck.regenerated);
    for (const a of agent) {
      human.push(a);
      if (a.code === "AGENT_INCONSISTENT") flag("AGENT_INCONSISTENT");
    }
  }

  if (confidentJev(jev, "description_injection")?.value === "yes") {
    human.push({ code: "INJECTION_SUSPECTED" });
    flag("INJECTION_SUSPECTED");
  }

  const asksForInfo = nextStep?.value === "ask_for_information";
  if (photoUnusable(input.image, input.caseType) && !asksForInfo) {
    human.push({ code: "PHOTO_UNUSABLE_NO_INFO_REQUEST" });
  }

  if (
    input.caseType === "complaint" &&
    input.reasonCategory === "damaged in transport" &&
    confidentJev(jev, "user_caused_damage")?.value === "yes"
  ) {
    human.push({ code: "TRANSPORT_DAMAGE_USER_CAUSED" });
  }

  const decision: Decision | null = rules.hardOutcome ?? proposal?.decision ?? null;

  if (human.length > 0) {
    return { status: "requires_human", reasons: [...info, ...human], flags, decision };
  }

  // 3. Waiting for information (never with a hard outcome)
  if (!rules.hardOutcome) {
    const waiting: RoutingReason[] = [];
    if (asksForInfo) waiting.push({ code: "JEV_ASK_FOR_INFORMATION" });
    if (proposal && proposal.missing_information_pl.length > 0) waiting.push({ code: "AGENT_MISSING_INFORMATION" });
    if (waiting.length > 0) {
      return { status: "waiting_for_information", reasons: waiting, flags, decision };
    }
  }

  // 4. Ready
  return { status: "ready_to_confirm", reasons: info, flags, decision };
}
