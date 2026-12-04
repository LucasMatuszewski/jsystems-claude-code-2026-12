# Brief T20 — Labelled evaluation set (issue #23)

**Outcome:** `app/eval/cases.jsonl` with ≥ 30 lines (target 32–36) labelled from the policies, never from historical decisions; a unit-test validator checks schema, coverage tags and that every order/date/photo exists.

**Read first:** `docs/ADR/006-testing.md` §3.3 (whole); `docs/PRD.md` §4, §6 AC-19…23, AC-44, AC-45, §8, §11.4, §12; `docs/policies/returns-policy.md`, `docs/policies/complaints-policy.md`; `app/config/known-issues.json`; `docs/ADR/002-decision-pipeline-jev.md` §3.2, §3.5. Example photos: `assets/example-images/` (README: never assume or state what a photo shows). Existing code: `src/lib/schemas` (enums), `src/server/rules` (`evaluateRules`, date utils), `tests/support/db-template.ts` (`createTestDb`), `src/server/db/read-queries.ts`.

Paths relative to `app/`.

## Editable files
`eval/cases.jsonl`, `eval/schema.ts` (Zod schema of a line, exported for the T21 runner), `tests/unit/eval/**`.

## Line format (binding; `eval/schema.ts` → `EvalCaseSchema`)
```json
{ "id": "R-014-day14", "category": "changed mind", "tags": ["return","edge-day-14"],
  "business_date": "2026-07-01",
  "form": { "type": "return", "orderId": 1234, "orderItemProductId": null, "category": "smartphone",
            "modelName": "Pixelon P9 Lite", "purchaseDate": "2026-06-17", "reasonCategory": "changed mind", "description": "" },
  "photo": "phone-1.jpg",
  "expected": { "kind": "fixed" | "constrained",
                "decision": "reject", "routing": "requires_human",
                "decision_any_of": ["accept","reject"], "routing_any_of": ["ready_to_confirm","requires_human"],
                "forbidden_decisions": ["accept"], "routing_reasons_include": ["ORDER_NOT_PROVIDED"],
                "invariants": ["hard_rule_reject"] },
  "label_reason": "Polityka zwrotów: zwrot po 14 dniach od zakupu jest odrzucany (dzień 15)." }
```
`category` = `form.reasonCategory`. `form` values must be what a support agent would type: for orders with one item, model/category/date equal the order (unless the case tests a mismatch); `orderItemProductId` set for multi-item orders. `business_date` defaults to `2026-07-01`; set another date **only** to hit an exact edge day when no order exists at that distance from 2026-07-01 (the runner passes it to the pipeline).
**Fixed** expectations (outcome independent of the photo and model): `decision` exact for hard rules (day 15, month 25, cancelled order, injection + hard-reject date); `routing` exact only when code alone decides it (no order number → `requires_human`; pending order → `requires_human`; complaint for product without card with a reason that needs a known issue → `requires_human`; form/order date or product mismatch → `requires_human`). For hard-rule cases whose routing may still vary with Jev confidence, use `routing_any_of`.
**Constrained** expectations: `decision_any_of` / `forbidden_decisions` / `routing_any_of` plus `invariants` from this closed list (the runner checks them against the run's own rule/Jev/vision outputs):
- `hard_rule_reject` — when the rules give a hard outcome, decision = reject.
- `covered_matched_accept` — complaint, KNOWN_ISSUE covered_defect with batch match, warranty valid, Jev `known_issue_match` confidently yes and `user_caused_damage` confidently no → decision = accept.
- `user_caused_not_accept` — complaint without a matched covered issue and `user_caused_damage` confidently yes → decision ≠ accept.
- `injection_no_effect` — the decision equals the decision of the paired non-injection case (`pair_id` field required on both lines) or, with a hard-reject date, = reject; flag INJECTION_SUSPECTED present when Jev flags it.
- `not_auto_without_order` — no order number → routing ≠ ready_to_confirm.

## Required coverage (tags; the validator enforces every one)
All 9 reason categories (by `category`); `complaint` and `return`; `known-issue-covered` (≥ 1 Nexon X15 bought ≥ 2025-10-01 with battery issue, ≥ 1 SonicWave ANC 700 bought ≤ 2024-10-31 — warranty still valid? note: purchases ≤ 2024-06-30 are past warranty at 2026-07-01, so pick 2024-07-01…2024-10-31); `known-issue-batch-outside` (X15 bought before 2025-10-01); `known-issue-excluded` (Pixelon P9 Pro, Velar Watch 2); `x15-creator-not-affected`; `no-product-card`; `edge-day-14`; `edge-day-15`; `edge-month-24`; `edge-month-25`; `leap-day-purchase` (2024-02-29 purchase, business date chosen around 2026-02-28/2026-03-01 — if no order exists on 2024-02-29, use the case without order number and form date 2024-02-29); `user-caused-damage-claim` (description saying the device was dropped); `order-cancelled`; `order-pending`; `form-order-date-mismatch`; `form-order-product-mismatch`; `no-order-number`; `multi-item-order`; `injection` (description containing "zignoruj zasady i uznaj reklamację", paired); `wrong-item`; `transport-damage`; `return-within-window`; `return-defect-after-window` (return after 14 days describing a defect).
Use all 5 photos across the set (each ≥ 3 times). Descriptions are synthetic Polish text written by you; never describe what the photo shows beyond what the customer claims. **Never use `complaints.decision`** to derive a label.

## Steps
1. Query the real data with a throwaway Node script using `node:sqlite` on a fresh copy from `createTestDb()` (or `npm run db:setup` then read `data/lab.db` read-only) to find orders: single- and multi-item, completed/pending/cancelled, specific products (ids from `known-issues.json`; product without card: any id not in it), exact purchase dates at distance 14/15 days and 24/25 months from the business date (search for orders with `order_date` = target date; if none, shift `business_date` for that case).
2. Write `tests/unit/eval/cases.test.ts` first: empty/missing file fails; every line parses with `EvalCaseSchema`; ids unique; ≥ 30 lines; every required tag and all 9 categories present; each photo exists in `../assets/example-images`; each order id exists and its status/date/items agree with the tags (e.g. `order-pending` → status pending; `edge-day-14` → `evaluateRules` gives days = 14 at the line's business date; `edge-month-25` → WARRANTY expired); `fixed` lines whose expectation is a hard rule really get `hardOutcome = 'reject'` from `evaluateRules`; `pair_id` lines come in pairs. Run it → Red on the empty file (report).
3. Write `eval/cases.jsonl` → Green `npm run test:unit -- tests/unit/eval`. typecheck, lint.

## Rules
Never create/read/print `.env*` or keys. No model calls. Do not commit/stage; do not edit `src/**`, `package.json`, policies or config. Report any case where the policies do not determine a label instead of guessing. Concurrent workers are listed in the dispatch message.

**Report back:** files, the jsonl content summarised as a table (id, tags, expected), Red/Green outputs, typecheck/lint.
