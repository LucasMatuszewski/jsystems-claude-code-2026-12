# Brief T08 — Routing + proposal consistency (issue #11)

**Outcome:** `route()` returns status + reasons per ADR-002 §3.5 (incl. `TRANSPORT_DAMAGE_USER_CAUSED`); `classifyJev()` applies thresholds; `checkProposal()` flags conflicts, foreign dates and wrong day counts. 100 % branch coverage.

**Read first:** `docs/ADR/002-decision-pipeline-jev.md` §3.4, §3.5, §4.2, §8 (Routing, Thresholds, Consistency rows); `docs/PRD.md` §4.4–4.6, §11.4, AC-22, AC-25, AC-26, AC-28, AC-30, AC-31, AC-32. Frozen contracts (import, do not change): `src/lib/schemas` (`RoutingReason`, `RoutingReasonCode`, `FlagCode`, `JevQuestionKey`, `JevNextStep`, `Decision`, `CaseType`, `ReasonCategory`, `ImageDescription`, `Proposal`), `src/server/config` (`Thresholds` type only — routing receives thresholds as a parameter), `src/server/rules` (`RulesOutput`).

Pure module (TAC-04): no `ai`, `next`, `node:sqlite`, `server-only`, `fetch`, `fs`. Paths relative to `app/`.

## Editable files
`src/server/routing/**`, `tests/unit/routing/**`.

## Contract (binding) — `src/server/routing/index.ts`
```ts
export type JevAnswer =
  | { key: JevQuestionKey; type: 'noul'; noul: number }
  | { key: JevQuestionKey; type: 'choice'; choice: string; probabilities: Record<string, number>; confidence: number }
  | { key: JevQuestionKey; type: 'refusal' };
export type JevJudgment = { key: JevQuestionKey; type: 'noul'|'choice'|'refusal';
  value: string | null;          // noul: 'yes' | 'no' | null(low); choice: option; refusal: null
  probability: number | null;    // noul: the noul value; choice: probability of the chosen option
  threshold: number;             // the threshold applied (noul: yes_min for display)
  status: 'confident' | 'low_confidence' | 'refusal' };
export function classifyJev(answers: JevAnswer[], t: Thresholds): JevJudgment[];
```
- noul (not `description_injection`): `≥ yes_min` → value `yes` confident; `≤ no_max` → `no` confident; between → value null, `low_confidence`.
- `description_injection`: `≥ injection.flag_min` → `yes` confident, else `no` confident (it never causes JEV_LOW_CONFIDENCE; it only feeds the flag).
- choice (`recommended_decision`, `next_step`): value = `choice`, probability = `probabilities[choice]`; `≥ choice.<key>.min` → confident else low_confidence. Thresholds act on the option probability, not `confidence`.
- refusal → status refusal.

```ts
export type RoutingInput = {
  caseType: CaseType; reasonCategory: ReasonCategory;
  rules: RulesOutput;                       // from evaluateRules
  jev: JevJudgment[] | null;                // null = Jev unavailable
  image: ImageDescription | null;
  proposal?: Proposal | null;               // absent = pre-agent routing
  proposalCheck?: { violations: Violation[]; regenerated: boolean } | null;
};
export type RoutingResult = { status: 'ready_to_confirm'|'requires_human'|'waiting_for_information';
  reasons: RoutingReason[]; flags: FlagCode[]; decision: Decision | null; // hard outcome or proposal decision
};
export function route(input: RoutingInput): RoutingResult;
```
Order (PRD §11.4): 
1. Hard outcome (`rules.hardOutcome`) → `decision = 'reject'`, reason `HARD_RULE` (informational); if Jev `recommended_decision` is confident and ≠ reject → flag `HARD_RULE_OVERRIDES_JEV`.
2. Human reasons (collect **all**, in this order): `ORDER_PENDING` (ORDER_CHECK=pending), `ORDER_NOT_PROVIDED` (not_provided; also flag `ORDER_UNVERIFIED`), `PURCHASE_DATE_MISMATCH` (PURCHASE_DATE=form_mismatch; flag `FORM_ORDER_MISMATCH`), `PRODUCT_NOT_IN_ORDER` (PRODUCT_MATCH=not_in_order; flag FORM_ORDER_MISMATCH; category/model mismatch only flag, no human reason), `NO_PRODUCT_CARD` (complaint, KNOWN_ISSUE=no_product_card and `values.knownIssueRequired === true`), `JEV_LOW_CONFIDENCE` / `JEV_REFUSAL` per used judgment (with `questionKey`; used = every question sent except `description_injection`), `JEV_NEXT_STEP_HUMAN` (next_step confident = send_to_human), `JEV_UNAVAILABLE` (jev null; flag `JEV_UNAVAILABLE`), `PARTIAL_REFUND_PROPOSED` (confident Jev recommended = partial_refund, or proposal.decision = partial_refund), `AGENT_CONFLICT_HARD_RULE` / `AGENT_CONFLICT_JEV` / `AGENT_INCONSISTENT` (from `proposalCheck.violations` — see below; AGENT_INCONSISTENT also flag), `INJECTION_SUSPECTED` (description_injection = yes; flag), `PHOTO_UNUSABLE_NO_INFO_REQUEST` (image says `photo_usable=false` or `shows_device=false`, or complaint `shows_reported_problem=false`, AND Jev next_step is not confidently `ask_for_information`), `TRANSPORT_DAMAGE_USER_CAUSED` (reason `damaged in transport`, complaint, user_caused_damage confidently yes).
3. If no human reason: `waiting_for_information` when Jev next_step confidently `ask_for_information` (reason `JEV_ASK_FOR_INFORMATION`) or `proposal.missing_information_pl.length > 0` (reason `AGENT_MISSING_INFORMATION`). Note: a hard outcome does not block `waiting_for_information`? — It does: a hard-rule case never waits for information (the outcome is fixed); go to 4.
4. Otherwise `ready_to_confirm`.
`decision` = hard outcome if any, else `proposal?.decision ?? null`. PRD AC-28: routing never closes a case.

```ts
export type Violation = { code: 'DECISION_VS_HARD_RULE'|'DECISION_VS_JEV_NO_CONFLICT'|'DECISION_VS_JEV'|'CITED_RULES_EMPTY'|'CITED_RULE_UNKNOWN'|'FOREIGN_DATE'|'WRONG_NUMBER'|'KNOWN_ISSUE_NOT_CITED'|'MISSING_CLOSING_SENTENCE'; detail: string };
export type ProposalContext = { caseType: CaseType; rules: RulesOutput; jev: JevJudgment[] | null; historyDates: string[] };
export function checkProposal(p: Proposal, ctx: ProposalContext): { ok: boolean; violations: Violation[] };
export function violationsToReasons(v: Violation[], regenerated: boolean): RoutingReason[];
```
- hard outcome exists and `p.decision ≠ reject` → `DECISION_VS_HARD_RULE`.
- Jev recommended confident, differs from `p.decision`, no hard outcome: `p.conflict.exists` → `DECISION_VS_JEV` (a legitimate, declared conflict), else `DECISION_VS_JEV_NO_CONFLICT`.
- `cited_rules` empty → `CITED_RULES_EMPTY`; code not among `rules.results[].code` → `CITED_RULE_UNKNOWN`.
- Every `\d{4}-\d{2}-\d{2}` in `message_markdown_pl` must be in {businessDate, purchaseDateEffective, purchaseDateForm, returnDeadline, warrantyEndDate, ...historyDates} → else `FOREIGN_DATE`.
- Every number directly followed (optional space) by `dni`, `dnia`, `dzień`, `dzien`, `miesięcy`, `miesiące`, `miesiąca` must be in {daysSincePurchase, 14, 24, returnDaysLeft (if ≥0), warrantyDaysLeft (if ≥0)} → else `WRONG_NUMBER`.
- complaint with KNOWN_ISSUE ∈ {covered_defect, excluded} and `cited_known_issue` null → `KNOWN_ISSUE_NOT_CITED`.
- message not ending with `PROPOSAL_CLOSING_SENTENCE` (trimmed) → `MISSING_CLOSING_SENTENCE`.
`violationsToReasons`: `DECISION_VS_HARD_RULE` → `AGENT_CONFLICT_HARD_RULE`; `DECISION_VS_JEV` → `AGENT_CONFLICT_JEV`; any other violation remaining after regeneration (`regenerated = true`) → `AGENT_INCONSISTENT` (once). The pipeline (T13/T14) calls the agent again once when `checkProposal` is not ok (excluding a pure declared `DECISION_VS_JEV`) and passes the final check here.

## TDD steps
1. Failing tests: classifyJev boundaries noul 0.69/0.70/0.30/0.31, choice 0.66/0.67, refusal; a changed thresholds object changes the result (AC-27); table-driven `route` — each human condition alone → `requires_human` with exactly that reason (and expected flags); two conditions → both listed in order; hard rule + Jev accept → decision reject, HARD_RULE + HARD_RULE_OVERRIDES_JEV, ready_to_confirm when nothing else; waiting_for_information via Jev and via proposal; hard rule never waiting_for_information; no-card complaint with reason `wrong item delivered` → not NO_PRODUCT_CARD; transport + user-caused → TRANSPORT_DAMAGE_USER_CAUSED; photo unusable + Jev ask_for_information → waiting_for_information, without → PHOTO_UNUSABLE_NO_INFO_REQUEST; checkProposal: accept vs hard reject; foreign date; history date allowed; "15 dni" when days = 14 → WRONG_NUMBER, "14 dni" ok; missing closing sentence; known issue not cited; Jev conflict declared vs undeclared; violationsToReasons mapping.
2. Red (report), 3. implement, 4. `npm run test:unit -- tests/unit/routing` green; `npx vitest run --project unit tests/unit/routing --coverage --coverage.include=src/server/routing/** --coverage.thresholds.branches=100`; import-scan test like T04's; typecheck; lint. Build `RulesOutput` fixtures by calling the real `evaluateRules` (T04) — do not hand-write them.

## Rules
Docs: Context7 MCP tools or vendor pages (ctx7 CLI quota exhausted). Never read/print `.env*` or keys. Do not commit, stage, touch `package.json`, `src/lib/**` or `src/server/rules/**`. Report PRD/ADR disagreements instead of deciding. Concurrent workers are listed in the dispatch message.

**Report back:** files, Red excerpt, Green counts, coverage line, typecheck/lint.
