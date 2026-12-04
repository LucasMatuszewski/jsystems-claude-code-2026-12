# Brief T06 — SQLite setup, migrations, connections, read queries, case repository (issue #9)

**Outcome:** `npm run db:setup` builds `data/lab.db` (sample data + indexes + app tables) idempotently; writer/reader split; fixed read queries; the case repository (only writer); a Vitest template DB helper.

**Read first:** `docs/ADR/003-database.md` (whole, especially §3.1–3.3, §3.5, §4, D-301…D-304, §8); `docs/ADR/000-main-architecture.md` §5, TAC-03, TAC-05; `course-materials/exercise-data/load-sqlite.mjs`, `schema.sql`, `README.md` (input data; read-only). Node docs `node:sqlite`: https://nodejs.org/docs/latest-v24.x/api/sqlite.html (`DatabaseSync`, `readOnly`, `setAuthorizer`, `enableDefensive`, `constants`). Frozen T03 contracts: enums in `src/lib/schemas/enums.ts`, `AppConfig` from `src/server/config` (`databasePath`, `uploadsDir`, `migrationsDir`, `appRoot`).

Paths relative to `app/`. Node 24.22.1 built-in `node:sqlite` only (no npm packages).

## Editable files
`scripts/db-setup.mjs`, `scripts/db-migrate.mjs`, `scripts/db-reset.mjs`, `db/migrations/001_indexes_sample_data.sql`, `db/migrations/002_app_tables.sql`, `src/server/db/**`, `tests/unit/db/**`, `tests/support/db-template.ts`.

## Scripts
- `scripts/db-migrate.mjs`: exports `migrate(dbPath, migrationsDir)` and runs it when executed directly (`DATABASE_PATH` env or default `data/lab.db`, relative to `app/`). `schema_migrations(version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)`; each file in a transaction; files `NNN_name.sql` sorted numerically.
- `scripts/db-setup.mjs`: exports `setup(dbPath)`; if the file is absent, run `node <repo>/course-materials/exercise-data/load-sqlite.mjs` with `cwd` = a temp dir then move `lab.db` to `dbPath` (the loader always writes `lab.db` in cwd and deletes an existing one — never run it with cwd containing a real DB); then `migrate`; print row counts. Idempotent. Creates `data/` and `data/uploads/`.
- `scripts/db-reset.mjs`: prints a Polish warning, deletes `dbPath` (+ `-wal`, `-shm`) and `data/uploads/`, then `setup`.

## Migrations
- 001: indexes of ADR-003 D-304 (exact names): `ix_order_items_order`, `ix_orders_customer`, `ix_complaints_order`, `ix_complaints_product_type_created`, `ix_complaints_created`, `ix_products_name` (`ix_orders_date` is T27 — not now).
- 002: app tables of ADR-003 §4 (`cases`, `case_photos`, `assessments`, `rule_results`, `jev_judgments`, `decisions`, `chat_messages`; NOT the Phase 2 analytics tables) with all CHECK constraints, FKs and listed indexes. Add `assessments.stage_outputs_json TEXT` (per-stage persisted outputs for retry: `{ image?, rules?, jev?, agent? }`) and `assessments.added_info_json TEXT NULL` (reassess input).

## Contracts (binding) — `src/server/db/`
`connections.ts`: `openWriter(path)` (read-write, `PRAGMA foreign_keys=ON`, `journal_mode=WAL`, `busy_timeout=5000`, `enableDefensive(true)`), `openReader(path)` (`readOnly: true`, `PRAGMA query_only=ON`, authorizer allowing only `SQLITE_SELECT`, `SQLITE_READ`, `SQLITE_FUNCTION` (deny functions named `load_extension`, `readfile`, `writefile`, `edit`, `fts3_tokenizer`), `SQLITE_RECURSIVE`; everything else denied), `getReader()` memoised from config, `assertMigrationsCurrent(db, migrationsDir)` throwing `Uruchom npm run db:migrate` when `max(version)` ≠ highest file number. `openWriter` may be imported **only** by `case-repository`.

`read-queries.ts` (functions take a reader `DatabaseSync` first; bound parameters only):
- `getOrderWithItems(db, orderId)` → `{ id, customerId, orderDate, status, items: { productId, name, category, supplier, quantity, unitPrice }[] } | null`
- `getCustomerHistory(db, customerId, limit = 20)` → `{ count, items: { complaintId, orderId, date, productId, productName, type, reasonCategory, historicalDecision, unreliableReference: true }[] }` newest first (count = all rows)
- `getProduct(db, id)`, `findProductsByName(db, name)` (case-insensitive exact), `listCategories(db)`, `listReasonCategories(db)`
- `getCaseList(db, { status?, type? })` → `CaseListRow[]` = `{ id, createdAt, type, productName (product name or model_name), reasonCategory, proposedDecision (current assessment proposal decision or null), finalDecision, decisionSource, status }` sorted `created_at DESC`
- `getCaseDetail(db, caseId)` → `CaseDetail | null`: `{ case: CaseRow (all columns camelCased), photos: PhotoRow[], assessments: (AssessmentRow & { ruleResults: RuleResultRow[], jevJudgments: JevJudgmentRow[] })[] ordered by seq, decision: DecisionRow | null, messages: { id, role, parts, metadata }[] ordered by seq }` with JSON columns parsed.

`case-repository.ts` — `createCaseRepository(dbPath)` and `getCaseRepository()` (memoised from config):
- `createCase(input: { type, orderId|null, orderVerified, productId|null, category, modelName, purchaseDateForm, purchaseDateEffective, purchaseDateSource, reasonCategory, description, businessDate })` → `caseId` (UUID v7 — implement a tiny `uuidv7()` in `src/server/db/ids.ts` using `crypto.randomBytes` + timestamp; status `analysing`).
- `updateCaseFacts(caseId, patch)` (effective date/source, productId, orderVerified) — used by the pipeline after rules.
- `addPhoto(caseId, photo: { id, source, originalPath, modelPath, detectedFormat, originalBytes, modelBytes, width, height })`
- `startAssessment(caseId, { trigger, photoId, addedInfo? })` → `{ assessmentId, seq }` (seq = max+1; sets `cases.current_assessment_id`, status `analysing`, assessment `running`).
- `saveStage(assessmentId, stage: PipelineStage, output: unknown)` merges into `stage_outputs_json` and also fills the typed columns: `image` → `image_description_json`, `vision_model`; `rules` → replaces `rule_results` rows; `jev` → `jev_state_json`, `jev_response_json`, `jev_model_snapshot`, `jev_cost`, `jev_latency_ms`, replaces `jev_judgments`; `agent` → `proposal_json`, `agent_model`, `llm_cost` (add), `dossier_json`. Define a typed input per stage in the repository (`StageOutputs`) — keep it permissive (`Record<string, unknown>` for JSON blobs) but typed for the columns.
- `finishAssessment(assessmentId, { routingStatus, routingReasons, flags })` → assessment `done`, case status = routingStatus.
- `failAssessment(assessmentId, stage, error: { code, message })` → assessment `failed`, `failed_stage`, case `analysis_error`.
- `appendMessages(caseId, messages: UIMessageLike[])` / `saveMessages(caseId, messages)` (upsert by id, seq assigned on first insert, existing seq kept).
- `decide(caseId, action: { action: 'confirm' } | { action: 'override', decision, note })` → updated case row; errors as `RepositoryError` with code `CASE_NOT_FOUND`, `CASE_CLOSED`, `NOT_CONFIRMABLE` (confirm when status ≠ `ready_to_confirm` or no proposal), `NOTE_TOO_SHORT` (< 10 chars after trim). Inserts `decisions` row; sets `final_decision`, `decision_source` (`ai` for confirm, `human` for override), `override_note`, `decided_at`, status `closed`. All in one transaction.
- `close()`.

`tests/support/db-template.ts`: `createTestDb(): { path: string; cleanup(): void }` — builds a template DB once per machine+migration-hash in `os.tmpdir()` (build to a unique temp name, then atomic rename; safe for parallel Vitest workers), copies it to a unique file per call.

## TDD steps
1. Failing tests: setup row counts 60/800/5042/6880/435 + all app tables + `schema_migrations` max 2; setup twice → no change; `assertMigrationsCurrent` on a DB at version 1 throws the Polish message; reader rejects INSERT/UPDATE/DELETE/DROP/ATTACH/PRAGMA write/`WITH x AS (SELECT 1) DELETE FROM products`; import scan: no file in `src/` except `src/server/db/case-repository.ts` imports `openWriter`; `EXPLAIN QUERY PLAN` of the 4 D-304 queries uses the indexes (first two are the read queries; write the analytics two inline); `getOrderWithItems` for a known multi-item order; `getCustomerHistory`; case lifecycle: create → startAssessment → saveStage ×4 → finishAssessment(ready_to_confirm) → confirm → final_decision = proposal decision, source ai, status closed; second confirm → `CASE_CLOSED`; confirm on `requires_human` → `NOT_CONFIRMABLE`; override note 9 chars → `NOTE_TOO_SHORT`; failAssessment → `analysis_error`; messages upsert keeps order; `getCaseList` sort + filters; `getCaseDetail` shape.
2. Red (report), 3. implement, 4. `npm run test:unit -- tests/unit/db` green; `npm run db:setup` twice from `app/`; `npm run db:reset`; `git check-ignore app/data/lab.db` (run from repo root, read-only git command allowed); typecheck; lint.

## Rules
Never read/print `.env*` or keys. Do not commit, stage, or touch `package.json` (scripts are already declared by T01). Report disagreements instead of deciding. **Concurrent workers:** T04 (`src/server/rules`), T05 (`src/server/kb`, `src/server/policies`, `config/known-issues.json`, `docs/policies`, `tests/unit/kb`), T07 (`src/server/images`, `tests/unit/images`).

**Report back:** files, Red excerpt, Green counts, setup outputs, query plans, typecheck/lint.
