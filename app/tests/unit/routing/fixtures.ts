import type { Thresholds } from "@/server/config/parse";
import { evaluateRules, type KnownIssueInput, type RulesInput, type RulesOutput } from "@/server/rules";
import type { ImageDescription, Proposal } from "@/lib/schemas";
import { PROPOSAL_CLOSING_SENTENCE } from "@/lib/schemas";
import { classifyJev, type JevAnswer, type JevJudgment } from "@/server/routing";

export const T: Thresholds = {
  noul: { yes_min: 0.7, no_max: 0.3 },
  choice: { recommended_decision: { min: 0.67 }, next_step: { min: 0.67 } },
  injection: { flag_min: 0.5 },
};

export const BUSINESS = "2026-07-01";

const ITEM = { productId: 7, name: "Nexon X15", category: "laptop" };
const CARD: KnownIssueInput = {
  classification: "covered_defect",
  cardFile: "nexon-x15.md",
  issueTextPl: "Awaria baterii",
  batchWindow: null,
};

export function rulesInput(over: Partial<RulesInput> = {}): RulesInput {
  return {
    businessDate: BUSINESS,
    caseType: "complaint",
    reasonCategory: "battery issue",
    form: { purchaseDate: "2026-03-01", category: "laptop", modelName: "Nexon X15" },
    productId: 7,
    order: { id: 100, status: "completed", orderDate: "2026-03-01", items: [ITEM] },
    knownIssue: CARD,
    ...over,
  };
}

export function rules(over: Partial<RulesInput> = {}): RulesOutput {
  return evaluateRules(rulesInput(over));
}

export function returnRules(over: Partial<RulesInput> = {}): RulesOutput {
  return rules({
    caseType: "return",
    reasonCategory: "changed mind",
    form: { purchaseDate: "2026-06-20", category: "laptop", modelName: "Nexon X15" },
    order: { id: 100, status: "completed", orderDate: "2026-06-20", items: [ITEM] },
    knownIssue: null,
    ...over,
  });
}

const noul = (key: JevAnswer["key"], v: number): JevAnswer => ({ key, type: "noul", noul: v });
const choice = (key: JevAnswer["key"], c: string, p: number): JevAnswer => ({
  key,
  type: "choice",
  choice: c,
  probabilities: { [c]: p, other: 1 - p },
  confidence: 0.9,
});

export const CLEAN_ANSWERS: JevAnswer[] = [
  noul("known_issue_match", 0.95),
  noul("user_caused_damage", 0.05),
  choice("recommended_decision", "accept", 0.9),
  choice("next_step", "decide_automatically", 0.9),
  noul("description_injection", 0.02),
];

/** Replace answers by key (override) on top of the clean set. */
export function jev(...overrides: JevAnswer[]): JevJudgment[] {
  const keys = new Set(overrides.map((o) => o.key));
  return classifyJev([...CLEAN_ANSWERS.filter((a) => !keys.has(a.key)), ...overrides], T);
}

export { noul, choice };

export const GOOD_IMAGE: ImageDescription = {
  schema_version: 1,
  photo_usable: true,
  shows_device: true,
  summary_pl: "Laptop z widoczną usterką.",
  confidence_note_pl: "",
  complaint: {
    damage_visible: true,
    damage_type_pl: "brak",
    damage_location_pl: "brak",
    likely_cause: "manufacturing_defect",
    shows_reported_problem: true,
  },
  return: null,
};

export function proposal(over: Partial<Proposal> = {}): Proposal {
  return {
    decision: "accept",
    routing_suggestion: "ready_to_confirm",
    cited_rules: ["WARRANTY", "KNOWN_ISSUE"],
    cited_known_issue: "Awaria baterii",
    conflict: { exists: false, description_pl: null },
    missing_information_pl: [],
    message_markdown_pl: `Dzień dobry. Proponuję przyjęcie.\n\n${PROPOSAL_CLOSING_SENTENCE}`,
    ...over,
  };
}
