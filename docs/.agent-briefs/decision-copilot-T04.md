# Brief T04 — Deterministic rules + date math (issue #7)

**Outcome:** pure rules return the codes and values of ADR-002 §3.2 for every edge date; 100 % branch coverage on `src/server/rules`.

**Read first:** `docs/ADR/002-decision-pipeline-jev.md` §3.2, §8 (Rules rows); `docs/PRD.md` §4.3, §6 AC-19…23, §11.2, §12 "Business rules confirmed"; `docs/ADR/005-knowledge-base-and-policies.md` §3.2 (batch windows). Frozen contracts from T03: `src/lib/schemas/enums.ts` (`RuleCode`, `RULE_RESULT_CODES`, `CaseType`, `ReasonCategory`, `OrderStatus`, `EquipmentCategory`, `KnownIssue` classifications) — import, do not change.

Paths relative to `app/`. Pure TypeScript: **no imports** of `ai`, `next`, `node:sqlite`, `server-only`, `fetch`, `fs` or `Date.now()`/`new Date()` without arguments (TAC-04).

## Editable files
`src/server/rules/**`, `tests/unit/rules/**`.

## Contract to implement (binding)
`src/server/rules/dates.ts` — ISO `YYYY-MM-DD` calendar strings, UTC-midnight arithmetic only:
`isIsoDate(s)`, `daysBetween(from, to)` (to − from in days), `addDays(d, n)`, `addMonthsClamped(d, n)` (day clamped to month end: 2024-02-29 + 24 → 2026-02-28; 2024-01-31 + 1 → 2024-02-29), `compareIso(a, b)`.

`src/server/rules/index.ts`:
```ts
export type KnownIssueInput = {            // structurally equal to T05's KnownIssueEntry subset
  classification: 'covered_defect' | 'excluded' | 'no_known_issues';
  cardFile: string; issueTextPl: string | null;
  batchWindow: { from?: string; to?: string } | null;
};
export type RulesInput = {
  businessDate: string; caseType: CaseType; reasonCategory: ReasonCategory;
  form: { purchaseDate: string; category: EquipmentCategory; modelName: string };
  productId: number | null;                 // resolved product of the case (selected order item or name match)
  order: { id: number; status: OrderStatus; orderDate: string;
           items: { productId: number; name: string; category: string }[] } | null;
  knownIssue: KnownIssueInput | null;       // null = product has no card
};
export type RuleResult = { code: RuleCode; result: RuleResultCode;
  values: Record<string, string | number | boolean | null>; hardOutcome: 'reject' | null };
export type FormOrderMismatch = { field: 'purchaseDate' | 'product' | 'category' | 'model'; formValue: string; orderValue: string };
export type RulesOutput = {
  results: RuleResult[]; hardOutcome: 'reject' | null; hardRule: RuleCode | null;
  purchaseDateEffective: string; purchaseDateSource: 'order' | 'form';
  dates: { businessDate: string; purchaseDateEffective: string; purchaseDateForm: string;
           daysSincePurchase: number; returnDeadline: string; returnDaysLeft: number;
           warrantyEndDate: string; warrantyDaysLeft: number };
  mismatches: FormOrderMismatch[];
};
export function evaluateRules(input: RulesInput): RulesOutput;
```
Behaviour:
- `ORDER_CHECK` (always): `not_provided` when order null; else order status; `cancelled` → hardOutcome reject. Values `{ orderId, status }`.
- `PURCHASE_DATE` (always): no order → `from_form`; order and form date equal → `from_order`; differ → `form_mismatch` + mismatch `purchaseDate`. Effective date = order date when an order exists, else form date. Values `{ effective, form, order }`.
- `DAYS_SINCE_PURCHASE` (always): `ok`, values `{ days }` (business − effective, purchase day = 0).
- `RETURN_WINDOW` (return only): `within` for 0–14, `expired` ≥ 15 → hard reject. Values `{ days, limit: 14, deadline, daysLeft }`.
- `WARRANTY` (complaint only): end = effective + 24 months clamped; `valid` while business ≤ end, else `expired` → hard reject. Values `{ warrantyEndDate, daysLeft, months: 24 }`.
- `KNOWN_ISSUE` (complaint only): `no_product_card` when knownIssue null, else its classification. Values `{ cardFile, issueText, batchFrom, batchTo, batchWindowMatch (null when no window, else effective date within [from,to] inclusive), knownIssueRequired }` where `knownIssueRequired = false` for reason categories `wrong item delivered` and `damaged in transport` (PRD §12: those complaints do not need a known issue), else true.
- `PRODUCT_MATCH` (only when order loaded): `not_in_order` if `productId` null or not among items (mismatch `product`); else compare form category with item category (`category_mismatch`) and normalised form model (trim, lowercase, collapse spaces) with item name (`model_mismatch`); else `match`. Report the first failing code as result but add every mismatch to `mismatches`.
- Hard precedence: `ORDER_CHECK=cancelled` beats `RETURN_WINDOW`/`WARRANTY`; `hardRule` names the winning rule; the losing hard rule still has its own `hardOutcome` set in its result.
- Results order: ORDER_CHECK, PURCHASE_DATE, DAYS_SINCE_PURCHASE, RETURN_WINDOW|WARRANTY, KNOWN_ISSUE, PRODUCT_MATCH.
- Defensive: throw `Error` if `effective > businessDate` (programming error; validation prevents it).

## TDD steps
1. Failing tests first (table-driven where possible), business date 2026-07-01 unless stated: return purchase 2026-06-17 → day 14 `within`; 2026-06-16 → 15 `expired` + reject; purchase = business date → day 0 within; complaint 2024-07-01 → `valid` (end 2026-07-01, daysLeft 0); 2024-06-30 → `expired` + reject; 2024-02-29 → end 2026-02-28 (business 2026-02-28 valid, 2026-03-01 expired); order cancelled/pending/completed/none; cancelled + return within window still reject with hardRule ORDER_CHECK; cancelled + warranty expired → hardRule ORDER_CHECK; Nexon X15 window `{from:'2025-10-01'}`: 2025-09-30 false, 2025-10-01 true; SonicWave `{to:'2024-10-31'}`: 2024-10-31 true, 2024-11-01 false; excluded; no card; wrong item delivered / damaged in transport → `knownIssueRequired false`; form/order date mismatch uses order date; product not in order, category mismatch, model mismatch (case/space-insensitive match passes); date utils edge cases (leap years, month ends).
2. Run → Red (module missing). Report output.
3. Implement → `npm run test:unit -- tests/unit/rules` green.
4. Coverage: `npx vitest run --project unit tests/unit/rules --coverage --coverage.include=src/server/rules/** --coverage.thresholds.branches=100` → 100 % branches.
5. Add `tests/unit/rules/imports.test.ts`: reads every file in `src/server/rules` and fails on imports of `ai`, `@ai-sdk`, `next`, `node:sqlite`, `server-only`, or the identifier `fetch(`.
6. `npm run typecheck`, `npm run lint`.

## Rules
Never read/print `.env*` or keys. Do not commit, stage, or touch `package.json`. Report PRD/ADR disagreements instead of deciding. **Concurrent workers:** T05 (`src/server/kb`, `src/server/policies`, `config/known-issues.json`, `docs/policies`, `tests/unit/kb`), T06 (`src/server/db`, `scripts`, `db/`, `tests/unit/db`, `tests/support/db-template.ts`), T07 (`src/server/images`, `tests/unit/images`) — do not touch their files.

**Report back:** files, Red excerpt, Green counts, coverage line, typecheck/lint.
