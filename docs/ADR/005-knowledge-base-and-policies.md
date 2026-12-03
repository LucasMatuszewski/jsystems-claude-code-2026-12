# ADR-005: Knowledge Base and Policy Documents

**Date:** 2026-12-03
**Status:** Accepted
**Relates to:** `docs/ADR/000-main-architecture.md`

---

## 1. Scope

How the 12 product cards (`course-materials/exercise-data/kb/*.md`) and the two policy documents are loaded, classified and retrieved by the rules, Jev state, the decision agent and the `searchProductCards` tool; the comparison of retrieval options. Not covered: prompt wording of the agent (ADR-001), Jev questions (ADR-002).

---

## 2. Technology Documentation References

| Library | Context7 ID or official docs | Used for |
|---|---|---|
| SQLite FTS5 | https://www.sqlite.org/fts5.html | Option B (not chosen now; verified available in Node 24.22.1 / SQLite 3.53.4) |
| sqlite-vec | https://github.com/asg017/sqlite-vec | Option C reference (not chosen) |
| Product cards | `course-materials/exercise-data/kb/*.md` | Source |

Facts from the data (2026-12-03): 12 cards, each with sections `Specyfikacja`, `Gwarancja i zwroty`, `Znane problemy (dla agenta obslugi reklamacji)`; each card states `ID w bazie` (product id). Cards are written without Polish diacritics ("Pamiec", "sladow"). 48 of 60 products have no card. The known-issue sections mix covered defects, exclusions and "no known issues".

---

## 3. Component Design

### 3.1 Policy documents (`docs/policies/`)
Written in Polish (prompt input, business owners read them), short (≤ 1 page each), created in the first implementation task from the PRD rules and the cards:
- `returns-policy.md`: 14-day consumer return without reason (day 0 = purchase date, last day = day 14); condition: no signs of use, complete, original box; used/incomplete within window → reject, partial refund only by a human; return after 14 days → reject, point to the complaint path if a defect is described; cancelled order → reject; card-specific notes (e.g. Nexon Tab S8: stylus sold separately, its absence is not an incomplete set).
- `complaints-policy.md`: 24-month warranty (consumer; B2B out of scope); mechanical damage caused by the user not covered; covered known issues qualify for repair/replacement; excluded known issues listed with the card wording; "wrong item delivered" with a verified order → accept (exchange); "damaged in transport" → accept when the photo does not suggest user-caused damage, otherwise human review; neither needs a known issue; product without card → no known-issue basis, human review (except the two transport/wrong-item cases above, which do not depend on the card); batch windows by purchase date (Nexon X15 from 2025-10-01, SonicWave ANC 700 up to 2024-10-31).
Each policy has an "Ostatnia zmiana" date line; the eval report records the policy file hashes.

### 3.2 Known-issue table (`app/config/known-issues.json`)
Machine-readable companion used by the `KNOWN_ISSUE` rule (prompt documents are not parsed by code). One entry per card:

| Product (id from card) | Card | Classification | Batch window (purchase-date proxy) | Short issue |
|---|---|---|---|---|
| Nexon X15 (1) | `nexon-x15.md` | `covered_defect` | purchase ≥ 2025-10-01 ("partie 2025-Q4 i 2026") | battery degradation <60 % in 6 months, sudden shutdowns at 20–30 % |
| SonicWave ANC 700 | `sonicwave-anc-700.md` | `covered_defect` | purchase ≤ 2024-10-31 ("pierwsze partie do 2024-10") | right earcup crackling with ANC |
| Pixelon P9 Pro | `pixelon-p9-pro.md` | `excluded` | — | back glass cracks from < 1 m drop, mechanical, paid repair possible |
| Velar Watch 2 | `velar-watch-2.md` | `excluded` | — | damage after scuba diving (5 ATM) |
| Aurix View 27Q | `aurix-view-27q.md` | `excluded` | — | up to 3 dead subpixels within ISO norm |
| Aurix ProBook 14 | `aurix-probook-14.md` | `excluded` | — | OLED flicker at 90 Hz after driver 31.0.101, fixed by firmware |
| Nexon X15 Creator | `nexon-x15-creator.md` | `no_known_issues` | — | explicitly not affected by the X15 battery issue |
| Nexon X13 Air | `nexon-x13-air.md` | `no_known_issues` | — | note: hinges sensitive to opening by the lid corner (user-handling hint) |
| Nexon Tab S8 | `nexon-tab-s8.md` | `no_known_issues` | — | stylus sold separately |
| Pixelon P9 Lite, PrimeLink AX6 Router, Velar Slim 17 | respective cards | `no_known_issues` | — | — |

Product ids for every row are read from the card's `ID w bazie` field when the table is created and verified by a unit test against `products`. Any product id not in the table → `no_product_card`. The batch windows use the purchase date as the batch proxy (PRD §12, confirmed business rule).

### 3.3 Card loader and retrieval (`src/server/kb`)
- At server start, parse all `kb/*.md` into `{ file, productId, productName, sections: [{ title, text }] }` (cached in memory; 12 files, ~1 KB each).
- **Agent context (deterministic):** the card of the case's product (by product id, else by exact model name match) is injected in full into the proposal and chat instructions.
- **`searchProductCards` tool:** in-memory search over all sections: normalise query and text (lowercase, strip Polish diacritics so "pamięć" matches "Pamiec", split into words), score = number of matching query terms with a boost for matches in the product name and in "Znane problemy"; return top 3 sections; optional `productName` filter. Results include file name and section title for citation.

---

## 4. Data Structures

- `KnownIssueEntry`: productId, productName, cardFile, classification (`covered_defect|excluded|no_known_issues`), batchWindow ({ from?, to? } or null), issueTextPl (verbatim card sentence).
- `CardSection`: file, productId, productName, title, text.
- `SearchHit`: file, productName, title, text, score.

---

## 5. Interface Contracts

| Interface | Input | Output | Errors |
|---|---|---|---|
| `kb.getCardForProduct(productId \| modelName)` | id or name | card or null | — |
| `kb.getKnownIssue(productId)` | id | KnownIssueEntry or null (= no card) | — |
| `kb.search(query, productName?)` | ≤ 200 chars | ≤ 3 SearchHit | empty query → [] |
| `policies.get('returns' \| 'complaints')` | — | markdown text | missing file → startup error |

---

## 6. Technical Decisions

### D-501 Full-card injection + in-memory search for 12 cards
**Status:** Accepted · **Date:** 2026-12-03
**Context:** User asked to compare full-context injection, FTS5 and local embeddings with vector search, and pick the simplest option meeting the PRD.
**Decision:** Option A — inject the relevant card in full; the search tool uses an in-memory, diacritic-insensitive keyword search. Total KB ≈ 12 KB (~4k tokens): even all cards fit easily in context.
**Options compared:**

| Option | Fit for 12 cards | Cost | Becomes worth it when |
|---|---|---|---|
| A. Full card injection + in-memory keyword search | Meets PRD: deterministic card for the case, citable sections | None (no index, no deps) | — |
| B. SQLite FTS5 (`unicode61 remove_diacritics 2`, bm25 ranking) | Works; adds a table, index build, migration | Low | > ~100 cards or > ~500 KB of text, or when in-memory search latency > 50 ms, or when cards are edited at runtime |
| C. Local embedding model + vector search in SQLite (sqlite-vec) | Overkill; model download, extension loading (`allowExtension`), Windows binary | High (model size, CPU on VM, extension management) | > ~1,000 chunks **and** eval shows keyword search missing paraphrased symptoms (e.g. "szybko się rozładowuje" vs "degradacja ogniwa") in more than 10 % of KB-related cases |

**Rejected alternatives:** B and C for now (cost without measurable benefit at 12 cards).
**Consequences:** (+) zero infra, fully deterministic. (-) Synonym-only matches may be missed; mitigated because the case card is always injected in full.
**Review trigger:** The thresholds in the table above.

### D-502 Code-readable known-issue table separate from prose policies
**Status:** Accepted · **Date:** 2026-12-03
**Context:** Rules must not parse prose; prompts need prose.
**Decision:** `known-issues.json` for code, `docs/policies/*.md` for prompts; a unit test checks that every card has an entry and that every `excluded`/`covered_defect` entry's product is mentioned in `complaints-policy.md`.
**Consequences:** (+) rules testable; drift detected by tests. (-) Two places to edit when a card changes.
**Review trigger:** Cards updated by a non-developer process.

---

## 7. Diagrams

```mermaid
flowchart LR
  KB[kb/*.md] --> LD[kb loader]
  LD --> CARD[getCardForProduct]
  LD --> SRCH[search]
  KI[known-issues.json] --> RULE[KNOWN_ISSUE rule]
  POL[docs/policies/*.md] --> PR[agent + vision prompts]
  POL --> JS[Jev state.policy_excerpt]
  CARD --> PR
  RULE --> JS
  SRCH --> TOOL[searchProductCards tool]
```

---

## 8. Testing Strategy

| Scenario | Type | Input | Expected output | Edge cases |
|---|---|---|---|---|
| All cards parsed | Unit | 12 files | 12 cards with productId matching `products` table | missing section → test fails |
| Known-issue table coverage | Unit | json + cards + policy | every card has an entry; excluded/covered products named in policy | — |
| Batch window | Unit | X15 2025-09-30 / 2025-10-01; SonicWave 2024-10-31 / 2024-11-01 | match false/true; true/false | — |
| Diacritics search | Unit | "pamięć nexon" | hit in Nexon card Specyfikacja | empty query → [] |
| Known-issue search | Unit | "bateria wyłącza się" | top hit Nexon X15 Znane problemy | productName filter |
| Agent cites card | Eval (real LLM) | X15 battery complaint | proposal `cited_known_issue` non-null and message mentions battery degradation | Creator variant → states not affected |

### Technical acceptance criteria
- TAC-005-01: `kb.search` returns in < 50 ms for any query on the course VM.
- TAC-005-02: A product without card yields `KNOWN_ISSUE=no_product_card` and routing reason `NO_PRODUCT_CARD` for complaints.
- TAC-005-03: Policy files are loaded at startup; a missing file stops the server with a clear error.
