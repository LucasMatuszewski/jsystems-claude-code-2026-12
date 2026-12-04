# Brief T03 — Config, enums, labels, shared schemas (issue #6)

**Goal / observable outcome:** server config fails fast on a missing key and bad values and applies all defaults of ADR-000 §7; `config/decision-thresholds.json` is validated; shared Zod schemas and Polish labels exist for every enum. The exported types become **frozen contracts** for all later rows.

**Read first:** `docs/ADR/000-main-architecture.md` §5, §7; `docs/ADR/002-decision-pipeline-jev.md` §3.2, §3.4, §3.5, §4.2; `docs/ADR/001-ai-llm-integration.md` §3.2, §3.3, §4; `docs/ADR/004-frontend.md` §3.3, §4; `docs/PRD.md` §6 (AC-01…08, AC-27, AC-55, AC-57), §9.

All paths relative to `app/`. TypeScript strict + `noUncheckedIndexedAccess`. Zod 4 (`import { z } from 'zod'`). Tests in Vitest project `unit` (`npm run test:unit -- <path>`).

## Editable files
`src/server/config/**`, `src/lib/schemas/**`, `src/lib/labels/**`, `config/decision-thresholds.json`, `tests/unit/config/**`, `tests/unit/schemas/**`, `tests/unit/labels/**`.

## Contracts to create (names are binding; export from `src/lib/schemas/index.ts` and `src/lib/labels/index.ts`)

`src/lib/schemas/enums.ts` — `as const` arrays + Zod enums + TS types:
- `CASE_TYPES = ['complaint','return']` → `CaseType`
- `DECISIONS = ['accept','reject','partial_refund']` → `Decision`
- `CASE_STATUSES = ['analysing','ready_to_confirm','requires_human','waiting_for_information','analysis_error','closed']` → `CaseStatus`
- `DECISION_SOURCES = ['ai','human']` → `DecisionSource`
- `EQUIPMENT_CATEGORIES = ['headphones','laptop','monitor','router','smartphone','smartwatch','tablet']` → `EquipmentCategory` (exact values of `products.category`)
- `REASON_CATEGORIES = ['battery issue','changed mind','connectivity issues','damaged in transport','does not meet expectations','manufacturing defect','performance issues','screen defect','wrong item delivered']` → `ReasonCategory` (exact values of `complaints.reason_category`, keep spaces)
- `ORDER_STATUSES = ['completed','pending','cancelled']` → `OrderStatus`
- `PIPELINE_STAGES = ['image','rules','jev','agent']` → `PipelineStage`
- `RULE_CODES = ['ORDER_CHECK','PURCHASE_DATE','DAYS_SINCE_PURCHASE','RETURN_WINDOW','WARRANTY','KNOWN_ISSUE','PRODUCT_MATCH']` → `RuleCode`
- `RULE_RESULT_CODES` record per rule (ADR-002 §3.2): ORDER_CHECK `completed|pending|cancelled|not_provided`; PURCHASE_DATE `from_order|from_form|form_mismatch`; DAYS_SINCE_PURCHASE `ok`; RETURN_WINDOW `within|expired`; WARRANTY `valid|expired`; KNOWN_ISSUE `covered_defect|excluded|no_known_issues|no_product_card`; PRODUCT_MATCH `match|not_in_order|category_mismatch|model_mismatch`. Type `RuleResultCode`.
- `KNOWN_ISSUE_CLASSIFICATIONS = ['covered_defect','excluded','no_known_issues']` (the json table; `no_product_card` is a rule result only)
- `JEV_QUESTION_KEYS = ['known_issue_match','signs_of_use','user_caused_damage','recommended_decision','next_step','description_injection']` → `JevQuestionKey`
- `JEV_NEXT_STEPS = ['decide_automatically','send_to_human','ask_for_information']` → `JevNextStep`
- `JEV_JUDGMENT_STATUSES = ['confident','low_confidence','refusal']`
- `ROUTING_REASON_CODES = ['HARD_RULE','ORDER_PENDING','ORDER_NOT_PROVIDED','PURCHASE_DATE_MISMATCH','PRODUCT_NOT_IN_ORDER','NO_PRODUCT_CARD','JEV_LOW_CONFIDENCE','JEV_REFUSAL','JEV_NEXT_STEP_HUMAN','JEV_UNAVAILABLE','PARTIAL_REFUND_PROPOSED','AGENT_CONFLICT_HARD_RULE','AGENT_CONFLICT_JEV','AGENT_INCONSISTENT','INJECTION_SUSPECTED','PHOTO_UNUSABLE_NO_INFO_REQUEST','TRANSPORT_DAMAGE_USER_CAUSED','JEV_ASK_FOR_INFORMATION','AGENT_MISSING_INFORMATION']` → `RoutingReasonCode`. A routing reason object: `RoutingReason = { code: RoutingReasonCode; questionKey?: JevQuestionKey }` (for `JEV_LOW_CONFIDENCE`/`JEV_REFUSAL`). `HARD_RULE` is informational (shows "Reguła nadrzędna"), not a human condition.
- `FLAG_CODES = ['FORM_ORDER_MISMATCH','ORDER_UNVERIFIED','INJECTION_SUSPECTED','JEV_UNAVAILABLE','AGENT_INCONSISTENT','HARD_RULE_OVERRIDES_JEV']` → `FlagCode`
- `PHOTO_ERROR_CODES = ['PHOTO_TOO_LARGE','PHOTO_UNSUPPORTED_FORMAT','PHOTO_BAD_ASPECT','PHOTO_MISSING']`

`src/lib/schemas/case-form.ts`:
- `createCaseFormSchema(businessDate: string)` returning a Zod object for the text fields: `type` (CaseType), `orderId` (optional positive int, coerced from string; empty string → undefined), `orderItemProductId` (optional positive int, coerced), `category` (EquipmentCategory), `modelName` (trimmed, 1–200), `purchaseDate` (`YYYY-MM-DD`, real calendar date, ≤ businessDate → else message `Data zakupu nie może być późniejsza niż data biznesowa (${businessDate})`), `reasonCategory` (ReasonCategory, required, message `Wybierz kategorię przyczyny`), `description` (optional string ≤ 4000). superRefine: type complaint and description empty/whitespace → issue on `description` with `Opis przyczyny jest wymagany dla reklamacji`.
- `CaseFormValues` type = inferred output.
- `validatePhotoMeta({ size, type } | undefined)` client helper returning `null` or a Polish message: missing → `Dodaj zdjęcie sprzętu`; type not in `image/jpeg,image/png,image/webp` → `Dozwolone formaty: JPEG, PNG, WebP`; size > 10 MB (10*1024*1024) → `Plik przekracza limit 10 MB`. Export `MAX_PHOTO_BYTES`.

`src/lib/schemas/image-description.ts` (ADR-001 §3.2): `ImageDescriptionSchema` = `{ schema_version: 1, photo_usable: boolean, shows_device: boolean, summary_pl: string(max 600), confidence_note_pl: string, complaint: { damage_visible: boolean, damage_type_pl: string, damage_location_pl: string, likely_cause: 'manufacturing_defect'|'use'|'accident'|'liquid'|'transport'|'unclear', shows_reported_problem: boolean } | null, return: { signs_of_use_or_damage: boolean, complete: 'yes'|'no'|'not_visible', original_box: 'yes'|'no'|'not_visible', resellable_as_new: boolean } | null }`. Use `.nullable()` not `.optional()` (OpenAI strict structured output needs every key present).

`src/lib/schemas/proposal.ts` (ADR-001 §3.3): `ProposalSchema` = `{ decision: Decision, routing_suggestion: 'ready_to_confirm'|'requires_human'|'waiting_for_information', cited_rules: RuleCode[], cited_known_issue: string|null, conflict: { exists: boolean, description_pl: string|null }, missing_information_pl: string[], message_markdown_pl: string }`. Export `PROPOSAL_CLOSING_SENTENCE = 'To jest propozycja decyzji. Ostateczną decyzję podejmuje pracownik.'`.

`src/lib/schemas/pipeline-event.ts` (ADR-004 §4): `PipelineEventSchema` discriminated union on `type`: `case-created {caseId}`, `stage {stage, status: 'running'|'done'|'failed'}`, `done {caseId, status: CaseStatus}`, `error {stage: PipelineStage|null, code: string, message: string}`.

`src/lib/schemas/decision.ts`: `DecisionRequestSchema` = discriminated union `{action:'confirm'}` | `{action:'override', decision: Decision, note: string trimmed min 10 → message 'Notatka musi mieć co najmniej 10 znaków'}`.

`src/lib/schemas/api-error.ts`: `ApiError = { error: { code: string, message: string, fields?: { path: string, message: string }[] } }` + `apiError(code, message, fields?)` helper (pure object builder).

`src/lib/labels/index.ts`: `Record<Enum, string>` maps with Polish labels (no `Partial`): `CASE_TYPE_LABELS` (Reklamacja, Zwrot), `DECISION_LABELS` (complaint/return wording is in the agent; here: accept 'Uznanie / przyjęcie', reject 'Odrzucenie', partial_refund 'Częściowy zwrot'), `CASE_STATUS_LABELS` (W analizie, Gotowa do zatwierdzenia, Wymaga decyzji człowieka, Oczekuje na informacje, Błąd analizy, Zamknięta), `DECISION_SOURCE_LABELS` (AI, człowiek), `EQUIPMENT_CATEGORY_LABELS` (słuchawki, laptop, monitor, router, smartfon, smartwatch, tablet), `REASON_CATEGORY_LABELS` (problem z baterią, zmiana zdania, problemy z łącznością, uszkodzenie w transporcie, nie spełnia oczekiwań, wada fabryczna, problemy z wydajnością, wada ekranu, dostarczono niewłaściwy produkt), `ORDER_STATUS_LABELS` (zrealizowane, oczekujące, anulowane), `PIPELINE_STAGE_LABELS` (Analiza zdjęcia, Reguły, Ocena Jev, Propozycja agenta), `RULE_LABELS` (Weryfikacja zamówienia, Data zakupu, Dni od zakupu, Okno zwrotu, Gwarancja, Znana wada, Zgodność produktu), `RULE_RESULT_LABELS` keyed `${rule}.${result}` (e.g. ORDER_CHECK.cancelled 'zamówienie anulowane', ORDER_CHECK.not_provided 'niezweryfikowane', RETURN_WINDOW.within 'w terminie', RETURN_WINDOW.expired 'po terminie', WARRANTY.valid 'na gwarancji', WARRANTY.expired 'po gwarancji', KNOWN_ISSUE.covered_defect 'znana wada objęta gwarancją', KNOWN_ISSUE.excluded 'znane wyłączenie z gwarancji', KNOWN_ISSUE.no_known_issues 'brak znanych wad', KNOWN_ISSUE.no_product_card 'brak karty produktu', PURCHASE_DATE.form_mismatch 'Niezgodność formularza z zamówieniem', …all combinations), `JEV_QUESTION_LABELS` (Zgodność ze znaną wadą, Ślady użytkowania, Uszkodzenie z winy użytkownika, Rekomendowana decyzja, Następny krok, Podejrzana instrukcja w opisie), `JEV_NEXT_STEP_LABELS` (Decyzja automatyczna, Przekaż człowiekowi, Poproś o informacje), `JEV_STATUS_LABELS` (pewna, niska pewność, odmowa odpowiedzi), `ROUTING_REASON_LABELS` (Polish sentence per code, e.g. HARD_RULE 'Reguła nadrzędna', JEV_UNAVAILABLE 'Ocena Jev niedostępna', INJECTION_SUSPECTED 'Podejrzana instrukcja w opisie', ORDER_NOT_PROVIDED 'Zamówienie niezweryfikowane', JEV_LOW_CONFIDENCE 'Niska pewność oceny Jev'), `FLAG_LABELS` (FORM_ORDER_MISMATCH 'Niezgodność formularza z zamówieniem', ORDER_UNVERIFIED 'Zamówienie niezweryfikowane', INJECTION_SUSPECTED 'Podejrzana instrukcja w opisie', …), `formatRoutingReason(r: RoutingReason)` appending the question label for Jev reasons, `formatProbability(p)` → `'73,4%'` (one decimal, Polish comma).

`src/server/config/index.ts` (first line `import 'server-only'`; tests must be able to import the pure part, so put logic in `src/server/config/parse.ts` without `server-only` and re-export):
- `parseConfig(env: Record<string, string|undefined>, opts?: { appRoot?: string })` → `AppConfig` or throws `ConfigError` with a Polish message listing every bad variable. Fields: `openrouterApiKey` (required, non-empty; message `Brak OPENROUTER_API_KEY`), `llmModel` (default `openai/gpt-6-luna`), `visionModel` (VISION_MODEL ?? llmModel), `agentModel` (AGENT_MODEL ?? llmModel), `agentReasoningEffort` (`minimal|low|medium|high`, default `medium`), `jevModel` (default `typesafe/jev-1.14`), `jevDecisionsUrl` (URL, default `https://openrouter.ai/api/alpha/decisions`), `jevTimeoutMs` (positive int, default 20000), `testCostCapUsd` (positive number, default 1.00), `businessDate` (valid `YYYY-MM-DD` calendar date, default `2026-07-01`), `databasePath` and `uploadsDir` (resolved absolute against `appRoot`, defaults `data/lab.db`, `data/uploads`), `analyticsRowLimit` (positive int, default 200), `analyticsQueryTimeoutMs` (positive int, default 5000), plus derived constant paths: `appRoot`, `kbDir` = `<appRoot>/../course-materials/exercise-data/kb`, `policiesDir` = `<appRoot>/../docs/policies`, `thresholdsPath` = `<appRoot>/config/decision-thresholds.json`, `knownIssuesPath` = `<appRoot>/config/known-issues.json`, `migrationsDir` = `<appRoot>/db/migrations`. `appRoot` default `process.cwd()`.
- `ThresholdsSchema` + `loadThresholds(path)` (reads file each call — AC-27/TAC-002-03: no caching across pipeline runs): `{ noul: { yes_min, no_max }, choice: { recommended_decision: { min }, next_step: { min } }, injection: { flag_min } }`, all numbers in [0,1], refine `no_max < yes_min`. Type `Thresholds`.
- `getConfig()` memoised `parseConfig(process.env)` for production use.
- Never log the key; `ConfigError` messages never include values of the key.

`config/decision-thresholds.json`: initial values of ADR-002 §3.4 (0.70, 0.30, 0.67, 0.67, 0.50).

## Steps (TDD)
1. Write failing tests first: missing `OPENROUTER_API_KEY` → throws with `Brak OPENROUTER_API_KEY`; all defaults when only the key is set; `VISION_MODEL`/`AGENT_MODEL` fallback; invalid `BUSINESS_DATE` (`2026-02-30`, `07/01/2026`) → throws; invalid `JEV_TIMEOUT_MS` (`abc`, `-1`) → throws; thresholds file loads and a file with `no_max >= yes_min` is rejected; complaint without description (empty and whitespace) → exact message; return without description passes; purchase date after business date → exact message with date; changing the business date changes validation (AC-57); photo meta helper messages; label maps complete for every enum value (iterate the `as const` arrays — a new enum value without label must fail); `formatProbability(0.734)` → `'73,4%'`; `ProposalSchema` rejects unknown decision; `PipelineEventSchema` parses each variant.
2. Run them → they fail because the modules do not exist (report this Red output).
3. Implement. 4. Green: `npm run test:unit -- tests/unit/config tests/unit/schemas tests/unit/labels`, `npm run typecheck`, `npm run lint`.

## Rules
- Docs lookup order: Context7 (`npx --yes ctx7@latest docs /colinhacks/zod "<question>"` or similar), then `--help`, then vendor pages.
- Never create, read or print `.env*` files or key values. Tests pass synthetic env objects (e.g. `{ OPENROUTER_API_KEY: 'test-key' }`) to `parseConfig`, never `process.env`.
- Do not change scope, do not commit, do not stage. Do not touch `package.json` (ask if a dependency is missing).
- Report anything that disagrees with the PRD/ADR instead of deciding it.
- No other workers run concurrently.

**Report back:** files created, Red output excerpt, Green outputs (test counts), typecheck/lint results, deviations.
