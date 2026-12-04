import type {
  CaseStatus, CaseType, Decision, DecisionSource, EquipmentCategory, FlagCode, JevJudgmentStatus,
  JevNextStep, JevQuestionKey, OrderStatus, PipelineStage, ReasonCategory, RoutingReason,
  RoutingReasonCode, RuleCode, RULE_RESULT_CODES,
} from "@/lib/schemas/enums";

export const CASE_TYPE_LABELS: Record<CaseType, string> = {
  complaint: "Reklamacja",
  return: "Zwrot",
};

export const DECISION_LABELS: Record<Decision, string> = {
  accept: "Uznanie / przyjęcie",
  reject: "Odrzucenie",
  partial_refund: "Częściowy zwrot",
};

export const CASE_STATUS_LABELS: Record<CaseStatus, string> = {
  analysing: "W analizie",
  ready_to_confirm: "Gotowa do zatwierdzenia",
  requires_human: "Wymaga decyzji człowieka",
  waiting_for_information: "Oczekuje na informacje",
  analysis_error: "Błąd analizy",
  closed: "Zamknięta",
};

export const DECISION_SOURCE_LABELS: Record<DecisionSource, string> = {
  ai: "AI",
  human: "człowiek",
};

export const EQUIPMENT_CATEGORY_LABELS: Record<EquipmentCategory, string> = {
  headphones: "słuchawki",
  laptop: "laptop",
  monitor: "monitor",
  router: "router",
  smartphone: "smartfon",
  smartwatch: "smartwatch",
  tablet: "tablet",
};

export const REASON_CATEGORY_LABELS: Record<ReasonCategory, string> = {
  "battery issue": "problem z baterią",
  "changed mind": "zmiana zdania",
  "connectivity issues": "problemy z łącznością",
  "damaged in transport": "uszkodzenie w transporcie",
  "does not meet expectations": "nie spełnia oczekiwań",
  "manufacturing defect": "wada fabryczna",
  "performance issues": "problemy z wydajnością",
  "screen defect": "wada ekranu",
  "wrong item delivered": "dostarczono niewłaściwy produkt",
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  completed: "zrealizowane",
  pending: "oczekujące",
  cancelled: "anulowane",
};

export const PIPELINE_STAGE_LABELS: Record<PipelineStage, string> = {
  image: "Analiza zdjęcia",
  rules: "Reguły",
  jev: "Ocena Jev",
  agent: "Propozycja agenta",
};

export const RULE_LABELS: Record<RuleCode, string> = {
  ORDER_CHECK: "Weryfikacja zamówienia",
  PURCHASE_DATE: "Data zakupu",
  DAYS_SINCE_PURCHASE: "Dni od zakupu",
  RETURN_WINDOW: "Okno zwrotu",
  WARRANTY: "Gwarancja",
  KNOWN_ISSUE: "Znana wada",
  PRODUCT_MATCH: "Zgodność produktu",
};

export type RuleResultKey = {
  [R in RuleCode]: `${R}.${(typeof RULE_RESULT_CODES)[R][number]}`;
}[RuleCode];

export const RULE_RESULT_LABELS: Record<RuleResultKey, string> = {
  "ORDER_CHECK.completed": "zamówienie zrealizowane",
  "ORDER_CHECK.pending": "zamówienie oczekujące",
  "ORDER_CHECK.cancelled": "zamówienie anulowane",
  "ORDER_CHECK.not_provided": "niezweryfikowane",
  "PURCHASE_DATE.from_order": "data z zamówienia",
  "PURCHASE_DATE.from_form": "data z formularza",
  "PURCHASE_DATE.form_mismatch": "Niezgodność formularza z zamówieniem",
  "DAYS_SINCE_PURCHASE.ok": "obliczone",
  "RETURN_WINDOW.within": "w terminie",
  "RETURN_WINDOW.expired": "po terminie",
  "WARRANTY.valid": "na gwarancji",
  "WARRANTY.expired": "po gwarancji",
  "KNOWN_ISSUE.covered_defect": "znana wada objęta gwarancją",
  "KNOWN_ISSUE.excluded": "znane wyłączenie z gwarancji",
  "KNOWN_ISSUE.no_known_issues": "brak znanych wad",
  "KNOWN_ISSUE.no_product_card": "brak karty produktu",
  "PRODUCT_MATCH.match": "produkt zgodny",
  "PRODUCT_MATCH.not_in_order": "produktu nie ma w zamówieniu",
  "PRODUCT_MATCH.category_mismatch": "inna kategoria niż w zamówieniu",
  "PRODUCT_MATCH.model_mismatch": "inny model niż w zamówieniu",
};

export const JEV_QUESTION_LABELS: Record<JevQuestionKey, string> = {
  known_issue_match: "Zgodność ze znaną wadą",
  signs_of_use: "Ślady użytkowania",
  user_caused_damage: "Uszkodzenie z winy użytkownika",
  recommended_decision: "Rekomendowana decyzja",
  next_step: "Następny krok",
  description_injection: "Podejrzana instrukcja w opisie",
};

export const JEV_NEXT_STEP_LABELS: Record<JevNextStep, string> = {
  decide_automatically: "Decyzja automatyczna",
  send_to_human: "Przekaż człowiekowi",
  ask_for_information: "Poproś o informacje",
};

export const JEV_STATUS_LABELS: Record<JevJudgmentStatus, string> = {
  confident: "pewna",
  low_confidence: "niska pewność",
  refusal: "odmowa odpowiedzi",
};

export const ROUTING_REASON_LABELS: Record<RoutingReasonCode, string> = {
  HARD_RULE: "Reguła nadrzędna",
  ORDER_PENDING: "Zamówienie oczekuje na realizację",
  ORDER_NOT_PROVIDED: "Zamówienie niezweryfikowane",
  PURCHASE_DATE_MISMATCH: "Data zakupu niezgodna z zamówieniem",
  PRODUCT_NOT_IN_ORDER: "Produktu nie ma w zamówieniu",
  NO_PRODUCT_CARD: "Brak karty produktu",
  JEV_LOW_CONFIDENCE: "Niska pewność oceny Jev",
  JEV_REFUSAL: "Jev odmówił odpowiedzi",
  JEV_NEXT_STEP_HUMAN: "Jev zaleca przekazanie człowiekowi",
  JEV_UNAVAILABLE: "Ocena Jev niedostępna",
  PARTIAL_REFUND_PROPOSED: "Zaproponowano częściowy zwrot",
  AGENT_CONFLICT_HARD_RULE: "Propozycja agenta jest sprzeczna z regułą nadrzędną",
  AGENT_CONFLICT_JEV: "Propozycja agenta jest sprzeczna z oceną Jev",
  AGENT_INCONSISTENT: "Propozycja agenta jest niespójna",
  INJECTION_SUSPECTED: "Podejrzana instrukcja w opisie",
  PHOTO_UNUSABLE_NO_INFO_REQUEST: "Zdjęcie nieprzydatne do oceny",
  TRANSPORT_DAMAGE_USER_CAUSED: "Uszkodzenie transportowe z winy użytkownika",
  JEV_ASK_FOR_INFORMATION: "Jev zaleca prośbę o informacje",
  AGENT_MISSING_INFORMATION: "Agentowi brakuje informacji",
};

export const FLAG_LABELS: Record<FlagCode, string> = {
  FORM_ORDER_MISMATCH: "Niezgodność formularza z zamówieniem",
  ORDER_UNVERIFIED: "Zamówienie niezweryfikowane",
  INJECTION_SUSPECTED: "Podejrzana instrukcja w opisie",
  JEV_UNAVAILABLE: "Ocena Jev niedostępna",
  AGENT_INCONSISTENT: "Propozycja agenta jest niespójna",
  HARD_RULE_OVERRIDES_JEV: "Reguła nadrzędna zastępuje ocenę Jev",
};

export function formatRoutingReason(r: RoutingReason): string {
  const base = ROUTING_REASON_LABELS[r.code];
  return r.questionKey ? `${base}: ${JEV_QUESTION_LABELS[r.questionKey]}` : base;
}

/** 0.734 -> "73,4%" */
export function formatProbability(p: number): string {
  return `${(p * 100).toFixed(1).replace(".", ",")}%`;
}

/** Decision wording per case type (PRD 11.5): accept is "Uznanie reklamacji" or "Przyjęcie zwrotu". */
export function decisionLabelFor(caseType: CaseType, decision: Decision | string | null | undefined): string {
  if (!decision) return "—";
  if (decision === "accept") return caseType === "complaint" ? "Uznanie reklamacji" : "Przyjęcie zwrotu";
  return DECISION_LABELS[decision as Decision] ?? "—";
}

const DATE_TIME_FMT = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Warsaw",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** ISO timestamp -> "YYYY-MM-DD HH:mm" in Europe/Warsaw; fixed zone, so server and client render the same text. */
export function formatDateTime(iso: string): string {
  return DATE_TIME_FMT.format(new Date(iso));
}
