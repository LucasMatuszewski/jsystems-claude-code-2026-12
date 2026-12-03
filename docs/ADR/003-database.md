# ADR-003: Database — SQLite, Seed, Schema, Read-only Access, SQL Guard

**Date:** 2026-12-03
**Status:** Accepted
**Relates to:** `docs/ADR/000-main-architecture.md`

---

## 1. Scope

Driver choice, seed from the provided CSVs, migrations, the app's own tables, the writer/reader split, the Phase 2 SQL guard, indexes with measured query plans, and text-to-SQL vs predefined queries. Not covered: business rules (ADR-002), KB files (ADR-005).

---

## 2. Technology Documentation References

| Library | Context7 ID or official docs | Used for |
|---|---|---|
| `node:sqlite` (Node 24) | https://nodejs.org/docs/latest-v24.x/api/sqlite.html | `DatabaseSync` (`readOnly`), `prepare`, `StatementSync.sourceSQL`, `setAuthorizer`, `enableDefensive` |
| SQLite query planner | https://www.sqlite.org/eqp.html | `EXPLAIN QUERY PLAN` |
| SQLite authorizer | https://www.sqlite.org/c3ref/set_authorizer.html | Action codes allowed for SELECT |
| Node worker threads | https://nodejs.org/docs/latest-v24.x/api/worker_threads.html | Query timeout via `worker.terminate()` |
| Sample data | `course-materials/exercise-data/README.md`, `schema.sql`, `load-sqlite.mjs` | Seed |

Measured on the course VM (2026-12-03, Node v24.22.1, SQLite 3.53.4 bundled):
- `node:sqlite` exports `DatabaseSync`, `StatementSync`, `Session`, `constants`, `backup`; no ExperimentalWarning printed.
- `DatabaseSync(path, { readOnly: true })` → any write fails with `ERR_SQLITE_ERROR: attempt to write a readonly database`.
- `setAuthorizer` exists; there is **no `interrupt()`** method, so a running query cannot be cancelled on the same thread.
- `prepare("SELECT ...; DELETE ...")` silently compiles **only the first statement** (`sourceSQL` = first statement); the tail is ignored. The guard must detect this, not rely on it.
- FTS5 is available (`CREATE VIRTUAL TABLE ... USING fts5` succeeded).
- A recursive CTE counting 30 million rows ran 14 s → an unbounded analytics query can block the event loop; timeout must be enforced off the main thread.
- Loader output: products 60, customers 800, orders 5042, order_items 6880, complaints 435.

---

## 3. Component Design

### 3.1 Files and scripts
- Database file: `app/data/lab.db` (`DATABASE_PATH`), sample tables and app tables in one file; `app/data/` is git-ignored (root `.gitignore` already ignores `*.db`; add `app/data/`).
- `npm run db:setup` (script `scripts/db-setup.mjs`): if `data/lab.db` does not exist, run the existing loader `course-materials/exercise-data/load-sqlite.mjs` with working directory `app/data` (the loader writes `lab.db` into the current directory and deletes an existing one, so it is only invoked when the file is absent), then run migrations. Idempotent.
- `npm run db:migrate`: applies pending migrations.
- `npm run db:reset`: deletes `data/lab.db` and `data/uploads/`, then `db:setup` (destroys app cases; prints a warning).
- Tests never touch `data/lab.db`. Vitest `globalSetup` builds one template database in the OS temp directory (runs the loader there, then all migrations) once per run; each test file copies the template to its own temp file. Playwright global setup builds `data/e2e.db` the same way.

### 3.2 Migrations
- Plain SQL files `app/db/migrations/NNN_name.sql`, applied in numeric order by `scripts/db-migrate.mjs` using `node:sqlite`, each in a transaction, recorded in `schema_migrations(version INTEGER PK, name TEXT, applied_at TEXT)`.
- Forward-only (PoC); a change = new file. The app checks at startup that the latest migration version equals the highest file number, otherwise it refuses to start with "Uruchom npm run db:migrate".
- Planned files: `001_indexes_sample_data.sql`, `002_app_tables.sql`, `003_analytics_audit.sql` (Phase 2).

### 3.3 Connections
| Connection | Opened by | Mode | Used for |
|---|---|---|---|
| Writer | `db/case-repository` only | read-write, `PRAGMA foreign_keys=ON`, `journal_mode=WAL`, `busy_timeout=5000`, `enableDefensive(true)` | inserts/updates of app tables |
| Reader | `db/connections` → `db/read-queries`, agent tools | `readOnly: true`, `PRAGMA query_only=ON`, authorizer allowing only read actions | order lookup, rules input, tools, case pages |
| Analytics worker (Phase 2) | `sql-guard` worker thread | own `readOnly: true` connection + same authorizer | model-generated SELECTs |

Authorizer allow-list: `SQLITE_SELECT`, `SQLITE_READ`, `SQLITE_FUNCTION` (deny `load_extension`, `readfile`-style functions by name), `SQLITE_RECURSIVE`; everything else (INSERT, UPDATE, DELETE, CREATE, DROP, ALTER, ATTACH, DETACH, PRAGMA, TRANSACTION, ANALYZE, REINDEX, VACUUM) returns deny. WAL mode lets readers see committed writer changes without locking.

### 3.4 SQL guard (Phase 2, `src/server/sql-guard`)
Order of checks for each generated statement:
1. Reject empty input or input > 5,000 characters.
2. Strip one trailing semicolon and whitespace; reject if any further `;` remains outside string literals/comments (simple tokenizer for `'...'`, `"..."`, `--`, `/* */`).
3. First keyword (after comments) must be `SELECT` or `WITH`.
4. `prepare` on the worker's read-only connection; reject if `statement.sourceSQL` (normalised) is shorter than the input (catches any tail the tokenizer missed).
5. Authorizer denies any non-read action at prepare time (defence in depth; also blocks `WITH ... DELETE`).
6. Execute wrapped as `SELECT * FROM (<sql>) LIMIT <rowLimit + 1>`; if rowLimit + 1 rows come back, return rowLimit rows and `truncated: true`.
7. Run in a child process (not a worker thread: `node:sqlite` cannot interrupt a running step); the main thread kills the process after `ANALYTICS_QUERY_TIMEOUT_MS` and returns `timeout`.
8. Write an audit row (writer connection) for every attempt: accepted, rejected (with reason code), error (SQLite message), timeout.

Rejection reason codes: `EMPTY`, `TOO_LONG`, `MULTIPLE_STATEMENTS`, `NOT_SELECT`, `AUTHORIZER_DENIED`, `SQL_ERROR`, `TIMEOUT`.

### 3.5 Read queries (fixed, parameterized)
`getOrderWithItems(orderId)`, `getCustomerHistory(customerId, limit)`, `getProduct(id)`, `findProductsByName(name)`, `listCategories()`, `listReasonCategories()`, `getCaseList(filters)`, `getCaseDetail(caseId)`. All use bound parameters; no string concatenation of user input.

---

## 4. Data Structures (app tables, migration 002/003)

All ids `TEXT` UUID v7 (time-ordered) unless noted; timestamps ISO-8601 UTC text; JSON columns are `TEXT` validated by Zod on read.

| Table | Columns | Notes |
|---|---|---|
| `cases` | id PK, created_at, updated_at, business_date, type CHECK(complaint/return), order_id INTEGER NULL REFERENCES orders, order_verified INTEGER(0/1), product_id INTEGER NULL REFERENCES products, category, model_name, purchase_date_form, purchase_date_effective, purchase_date_source CHECK(order/form), reason_category, description, status CHECK(analysing/ready_to_confirm/requires_human/waiting_for_information/analysis_error/closed), current_assessment_id NULL, final_decision NULL CHECK(accept/reject/partial_refund), decision_source NULL CHECK(ai/human), override_note NULL, decided_at NULL | one row per case |
| `case_photos` | id PK, case_id FK, source CHECK(form/chat), original_path, model_path, detected_format, original_bytes, model_bytes, width, height, created_at | paths relative to `UPLOADS_DIR` |
| `assessments` | id PK, case_id FK, seq INTEGER, trigger CHECK(initial/retry/reassess), status CHECK(running/done/failed), failed_stage NULL, photo_id FK, image_description_json, dossier_json, jev_state_json, jev_response_json, jev_model_snapshot, jev_cost, jev_latency_ms, routing_status, routing_reasons_json, flags_json, proposal_json, vision_model, agent_model, llm_cost, started_at, completed_at; UNIQUE(case_id, seq) | full audit of one run |
| `rule_results` | id INTEGER PK, assessment_id FK, rule_code, result_code, values_json, hard_outcome NULL | one row per rule |
| `jev_judgments` | id INTEGER PK, assessment_id FK, question_key, question_type, value (text: yes/no/option), probability REAL, threshold REAL, status CHECK(confident/low_confidence/refusal) | one row per question |
| `decisions` | id PK, case_id FK UNIQUE, assessment_id FK, action CHECK(confirm/override), proposed_decision NULL, final_decision, decision_source, note NULL, created_at | one per case (no reopening, PRD) |
| `chat_messages` | id PK (AI SDK message id), case_id FK, seq INTEGER, role, parts_json, metadata_json NULL, created_at; UNIQUE(case_id, seq) | persisted UIMessages |
| `analytics_messages` (Phase 2) | id PK, session_id, seq, role, parts_json, created_at | analytics chat history |
| `analytics_audit_log` (Phase 2) | id INTEGER PK, session_id, created_at, attempt INTEGER, sql_text, status CHECK(ok/rejected/error/timeout), reason_code NULL, error_message NULL, row_count NULL, truncated INTEGER, duration_ms | every attempt |

Indexes on app tables: `cases(created_at)`, `cases(status, type)`, `assessments(case_id)`, `rule_results(assessment_id)`, `jev_judgments(assessment_id)`, `chat_messages(case_id, seq)`, `decisions(created_at)`, `analytics_audit_log(session_id, created_at)`.

---

## 5. Interface Contracts

| Interface | Input | Output | Errors |
|---|---|---|---|
| `caseRepository.createCase(form)` | validated form + business date | case id | constraint errors |
| `caseRepository.saveStage(assessmentId, stage, data)` | stage output | — | — |
| `caseRepository.decide(caseId, action, ...)` | confirm/override | updated case | `CASE_CLOSED`, `NOT_CONFIRMABLE` |
| `caseRepository.saveMessages(caseId, messages)` | UIMessage[] | — | upsert by id |
| `readQueries.*` | parameters | rows | — |
| `sqlGuard.run(sql, sessionId, attempt)` | string | `{ status, columns, rows, truncated, reasonCode?, error? }` | never throws to the agent |

---

## 6. Technical Decisions

### D-301 Built-in `node:sqlite`, not `better-sqlite3`
**Status:** Accepted · **Date:** 2026-12-03
**Context:** Windows Server VM without C++ build tools; Node 24.22.1 installed; the provided loader already uses `node:sqlite`.
**Decision:** Use `node:sqlite` (`DatabaseSync`) for app, scripts and tests. Next.js does not bundle Node built-ins, so no `serverExternalPackages` entry is needed.
**Rejected alternatives:**
- `better-sqlite3` 13.2: native module; needs a Windows prebuild for Node 24 or node-gyp + VS Build Tools (not installed on the course VMs); mature API but adds install risk on course VMs.
- ORM (Drizzle/Prisma): extra layer for ~10 tables and fixed queries; text-to-SQL needs raw SQL anyway.
**Consequences:** (+) zero install, read-only mode and authorizer available, same driver as the loader. (-) No `interrupt()` → worker thread for analytics timeout; API stability tier must be rechecked on Node upgrades.
**Review trigger:** Node major upgrade, or a need for concurrent writers beyond one process.

### D-302 One SQLite file, writer/reader split enforced in code
**Status:** Accepted (user decision on one file) · **Date:** 2026-12-03
**Context:** Analytics and override stats need joins of sample data with app cases; PRD requires read-only access for the agent and analytics.
**Decision:** One file `data/lab.db`. Only `case-repository` holds the writer connection; all other modules receive the reader (read-only flag + `query_only` + authorizer). A unit test fails if any other module imports the writer factory.
**Rejected alternative:** two files with ATTACH — ATTACH would have to be allowed in the read path, weakening the guard.
**Consequences:** (+) simple joins, one backup file. (-) `db:reset` deletes app data together with sample data.
**Review trigger:** Sample data refreshed independently of app data.

### D-303 Text-to-SQL with code guardrails for Phase 2
**Status:** Accepted (user decision) · **Date:** 2026-12-03
**Context:** PRD Phase 2 wants free questions in Polish; predefined queries cannot answer new questions.
**Decision:** Model-generated SQL through the guard in §3.4.
**Risks and mitigations:**
- Destructive SQL → read-only connection + authorizer + single-statement check (three independent layers).
- Resource exhaustion (huge joins, recursive CTEs) → worker + timeout + row limit.
- Wrong but valid SQL (silent wrong numbers) → answer includes the table; SQL shown on request; eval questions for analytics with known results; the agent must answer only from query results.
- Data exposure → local synthetic data only; customer names are synthetic; no external DB.
- Prompt injection via data values → results framed as data; no write path exists regardless.
**Rejected alternative:** predefined parameterized queries only — safest, but fails PRD "agent generates SQL" and new questions.
**Review trigger:** Any real/production data, or more than one user role.

### D-304 Indexes for agent lookups and analytics
**Status:** Accepted · **Date:** 2026-12-03
**Context:** `schema.sql` deliberately has no indexes; the agent tools and analytics filter by order, customer, product, type and date.
**Decision:** Migration `001_indexes_sample_data.sql`:
- `ix_order_items_order ON order_items(order_id)`
- `ix_orders_customer ON orders(customer_id)`
- `ix_complaints_order ON complaints(order_id)`
- `ix_complaints_product_type_created ON complaints(product_id, type, created_at)`
- `ix_complaints_created ON complaints(created_at)`
- `ix_products_name ON products(name)`
- (added with Phase 2) `ix_orders_date ON orders(order_date)` for order-volume questions.

Measured plans (`EXPLAIN QUERY PLAN`, 2026-12-03):

| Query | Before | After |
|---|---|---|
| Order items with product (`order_items JOIN products WHERE order_id=?`) | `SCAN oi`; `SEARCH p USING INTEGER PRIMARY KEY` | `SEARCH oi USING INDEX ix_order_items_order (order_id=?)`; `SEARCH p USING INTEGER PRIMARY KEY` |
| Customer complaint history (`complaints JOIN orders WHERE customer_id=? ORDER BY created_at`) | `SCAN c`; `SEARCH o USING INTEGER PRIMARY KEY`; `USE TEMP B-TREE FOR ORDER BY` | `SEARCH o USING COVERING INDEX ix_orders_customer (customer_id=?)`; `SEARCH c USING INDEX ix_complaints_order (order_id=?)`; `USE TEMP B-TREE FOR ORDER BY` |
| Complaints per supplier and month since date | `SCAN c`; `SEARCH p ...`; `USE TEMP B-TREE FOR GROUP BY` | `SEARCH c USING INDEX ix_complaints_created (created_at>?)`; `SEARCH p ...`; `USE TEMP B-TREE FOR GROUP BY` |
| Returns of a product in a quarter (by name) | `SCAN c`; `SEARCH p ...` | `SEARCH p USING COVERING INDEX ix_products_name (name=?)`; `SEARCH c USING INDEX ix_complaints_product_type_created (product_id=? AND type=? AND created_at>? AND created_at<?)` |

The remaining temp B-trees sort small result sets (≤ tens of rows) and are accepted.
**Consequences:** (+) every tool lookup is an index search. (-) negligible write cost (sample tables are never written).
**Review trigger:** New analytics question patterns showing `SCAN` on tables > 10k rows in the audit log (EXPLAIN them in the eval).

---

## 7. Diagrams

### Entity relationship (app tables + sample tables)
```mermaid
erDiagram
  customers ||--o{ orders : places
  orders ||--o{ order_items : contains
  products ||--o{ order_items : in
  orders ||--o{ complaints : historical
  products ||--o{ complaints : historical
  orders |o--o{ cases : "optional link"
  products |o--o{ cases : "optional link"
  cases ||--o{ case_photos : has
  cases ||--o{ assessments : has
  assessments ||--o{ rule_results : has
  assessments ||--o{ jev_judgments : has
  cases ||--o| decisions : closed_by
  cases ||--o{ chat_messages : has
  analytics_audit_log }o--|| analytics_messages : "session_id"
```

### Connections and guard
```mermaid
flowchart LR
  REPO[case-repository] -->|writer| DB[(lab.db WAL)]
  RQ[read-queries / tools / pages] -->|reader: readOnly + query_only + authorizer| DB
  AN[analytics agent] --> G[sql-guard main thread: length, single statement, SELECT/WITH]
  G --> W[worker thread: readOnly + authorizer, LIMIT n+1]
  W --> DB
  G -->|timeout| T[terminate worker]
  G --> AUD[audit row via case-repository]
```

### Analytics query with correction
```mermaid
sequenceDiagram
  participant M as Manager
  participant A as analytics agent
  participant G as sql-guard
  participant W as worker
  participant L as audit log
  M->>A: "Ile zwrotów Nexon X15 w ostatnim kwartale i ile uznano?"
  A->>G: runSql(sql attempt 1)
  G->>W: execute
  W-->>G: SQL error (no such column)
  G->>L: error, attempt 1
  G-->>A: error message
  A->>G: runSql(sql attempt 2)
  G->>W: execute
  W-->>G: rows
  G->>L: ok, attempt 2
  A-->>M: summary + table
```

---

## 8. Testing Strategy

| Scenario | Type | Input | Expected output | Edge cases |
|---|---|---|---|---|
| Seed + migrate | Unit (local, no network) | `db:setup` into temp dir | row counts 60/800/5042/6880/435; all app tables; `schema_migrations` max = latest file | run twice → no changes |
| Migration guard | Unit | DB at version N-1 | app startup refuses with Polish message | — |
| Reader cannot write | Unit | INSERT/UPDATE/DELETE/DROP/ATTACH/PRAGMA via reader | all rejected | `WITH x AS (SELECT 1) DELETE FROM products` |
| Writer isolation | Unit | import scan of `src/` | only `case-repository` imports writer factory | — |
| SQL guard | Unit | `SELECT 1; DROP TABLE orders`, `DROP TABLE orders`, `/* */ SELECT ...`, `select * from products -- ;drop`, `'a;b'` literal, 6,000-char query | rejection codes per §3.4; literal with `;` allowed | trailing `;` allowed |
| Row limit | Unit | `SELECT * FROM orders` with limit 200 | 200 rows, `truncated: true` | exactly 200 rows → not truncated |
| Timeout | Unit | recursive CTE 30M rows, timeout 1,000 ms | `TIMEOUT` within 1,500 ms; main thread responsive (timer fires during run) | — |
| Audit | Unit | 3 attempts (error, rejected, ok) | 3 rows with correct status/attempt | — |
| Query plans | Unit | the 4 queries of D-304 | plan contains `SEARCH ... USING INDEX` / `COVERING INDEX` for the filtered table | — |
| Case lifecycle | Unit | create → stages → confirm | final_decision = proposal, decision_source ai, second confirm → `CASE_CLOSED` | override without note → error |

### Technical acceptance criteria
- TAC-003-01: `npm run db:setup` completes on the course VM without network access and without native builds.
- TAC-003-02: Every statement executed by analytics appears in `analytics_audit_log` with the session id.
- TAC-003-03: No code path other than `case-repository` can modify `lab.db` (reader write attempts fail in tests).
- TAC-003-04: Query timeout returns within timeout + 500 ms.
- TAC-003-05: `lab.db` and `data/uploads/` are not tracked by Git (`git check-ignore` passes).
