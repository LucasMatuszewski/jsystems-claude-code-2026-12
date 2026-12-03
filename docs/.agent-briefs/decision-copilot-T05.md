# Brief T05 — Knowledge base, known issues, policies (issue #8)

**Outcome:** `config/known-issues.json` for the 12 cards; KB loader + diacritic-insensitive search; `docs/policies/returns-policy.md` and `docs/policies/complaints-policy.md` (Polish, ≤ 1 page each).

**Read first:** `docs/ADR/005-knowledge-base-and-policies.md` (whole); `docs/PRD.md` §8 Business, §11.2, §12 (business rules confirmed), AC-23, AC-30; all 12 cards in `course-materials/exercise-data/kb/*.md` (you may read this folder — it is the KB input). Frozen T03 contracts: `src/lib/schemas/enums.ts` (`KNOWN_ISSUE_CLASSIFICATIONS`, `CaseType`), `src/server/config` (`AppConfig.kbDir`, `policiesDir`, `knownIssuesPath`).

Paths relative to `app/` unless they start with `docs/`.

## Editable files
`config/known-issues.json`, `src/server/kb/**`, `src/server/policies/**`, `docs/policies/**` (repo root), `tests/unit/kb/**`.

## Contracts (binding)
`config/known-issues.json`: array of `KnownIssueEntry = { productId: number, productName: string, cardFile: string, classification: 'covered_defect'|'excluded'|'no_known_issues', batchWindow: { from?: 'YYYY-MM-DD', to?: 'YYYY-MM-DD' } | null, issueTextPl: string | null }` — `issueTextPl` is the verbatim card sentence(s) from "Znane problemy" (null only if the section has no issue text). Classifications and windows exactly per ADR-005 §3.2 (Nexon X15 id 1 covered `{from:'2025-10-01'}`; SonicWave ANC 700 id 9 covered `{to:'2024-10-31'}`; Pixelon P9 Pro 5, Velar Watch 2 10, Aurix View 27Q 8, Aurix ProBook 14 3 excluded; others `no_known_issues`). Product ids from each card's `ID w bazie`. This entry is structurally compatible with T04's `KnownIssueInput` (`classification`, `cardFile`, `issueTextPl`, `batchWindow`).

`src/server/kb/index.ts` (pure core in `src/server/kb/core.ts` without `server-only`, entry re-exports with `import 'server-only'`):
- `parseCard(file, markdown)` → `Card = { file, productId, productName, category, supplier, sections: CardSection[] }`, `CardSection = { file, productId, productName, title, text }` (throws if `ID w bazie` or any of the 3 sections is missing).
- `loadKb(kbDir, knownIssuesPath)` → `Kb` object with: `cards: Card[]`, `getCardForProduct(idOrName: number | string): Card | null` (exact id, else case-insensitive exact product-name match), `getKnownIssue(productId): KnownIssueEntry | null`, `search(query: string, productName?: string): SearchHit[]` (≤ 3; `SearchHit = { file, productName, title, text, score }`), `cardMarkdown(productId)`: original markdown or null.
- `getKb()` memoised from `getConfig()`.
- Search per ADR-005 §3.3: normalise (lowercase, strip Polish diacritics ą→a ć→c ę→e ł→l ń→n ó→o ś→s ź→z ż→z, non-alphanumerics → space, split, drop words < 2 chars); score = matching query terms per section (term matches a word that starts with it, so "pamiec" matches "pamiec", "bateria" matches "baterii"? — use prefix match on the first 5 chars of terms ≥ 5 chars, else exact), +2 when a term matches the product name, +1 when the section title starts with "Znane problemy"; drop score 0; sort desc, stable; top 3; empty/whitespace query → []; query capped at 200 chars.

`src/server/policies/index.ts`: `loadPolicies(policiesDir)` → `{ returns: string, complaints: string, hashes: { returns, complaints } }` (sha256 hex); throws a clear Polish error naming the missing file (TAC-005-03). `getPolicies()` memoised. `policyExcerpt(type: CaseType)`: 3–6 bullet sentences (string[]) taken from a section `## Skrót dla modelu decyzyjnego` in each policy (write that section).

Policies (Polish, `Ostatnia zmiana: 2026-12-03` line, ≤ 1 page each), content exactly per ADR-005 §3.1 and PRD §8/§12:
- returns: 14 days without reason (day 0 = purchase date = order date, last day = day 14); no signs of use, complete, original box; used/incomplete within window → reject, partial refund only by a human for minor signs of use; after 14 days → reject and point to the complaint path if a defect is described; cancelled order → reject; pending order or no order number → human; card notes (Nexon Tab S8 stylus sold separately — its absence is not an incomplete set). All customers are consumers (B2B out of scope).
- complaints: 24 months (end = purchase + 24 calendar months inclusive, 29 Feb → 28 Feb); user-caused mechanical damage not covered; covered known issues → repair/replacement (list Nexon X15 with batch window from 2025-10-01, SonicWave ANC 700 up to 2024-10-31, card wording); excluded known issues listed with card wording (Pixelon P9 Pro back glass, Velar Watch 2 diving, Aurix View 27Q ≤ 3 dead subpixels, Aurix ProBook 14 driver flicker); "wrong item delivered" with verified order → accept (exchange); "damaged in transport" → accept when the photo does not suggest user-caused damage, else human review; neither needs a known issue; product without card → no known-issue basis → human review (except the two above); historical decisions are not precedent; cancelled order → reject.
Write them without inventing rules beyond the PRD/ADR. The orchestrator reviews the wording.

## TDD steps
1. Failing tests: 12 cards parsed, each productId matches the CSV `course-materials/exercise-data/csv/products.csv` (read the CSV in the test; no DB) and name equals the CSV name; missing section → throws; `known-issues.json` has exactly one entry per card, classifications/windows as above, `issueTextPl` is a substring of the card's "Znane problemy" section for covered/excluded; every covered/excluded productName appears in `complaints-policy.md`; search "pamięć nexon" → a hit in a Nexon card `Specyfikacja`; "bateria wyłącza się" → top hit `nexon-x15.md` "Znane problemy…"; productName filter; empty query → []; search < 50 ms (TAC-005-01, measure 100 runs, max); policies load + hashes; missing policy file → error; `policyExcerpt` 3–6 items for both types.
2. Red (report), 3. implement, 4. `npm run test:unit -- tests/unit/kb` green, typecheck, lint.

## Rules
Never read/print `.env*` or keys. Do not commit, stage, or touch `package.json`. Report PRD/ADR disagreements instead of deciding. **Concurrent workers:** T04 (`src/server/rules`, `tests/unit/rules`), T06 (`src/server/db`, `scripts`, `db/`, `tests/unit/db`, `tests/support`), T07 (`src/server/images`, `tests/unit/images`).

**Report back:** files, Red excerpt, Green counts, timing, typecheck/lint, policy files' full text.
