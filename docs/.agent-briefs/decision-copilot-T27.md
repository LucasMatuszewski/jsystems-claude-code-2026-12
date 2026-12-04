# Brief T27 — SQL guard and analytics audit (issue #30)

**Outcome:** `src/server/sql-guard` runs one model-generated statement safely: rejects anything that is not a single SELECT/WITH, executes it on a read-only connection inside a worker thread with a row limit and a timeout, and writes one audit row per attempt. Migration `003_analytics_audit.sql` creates `analytics_messages`, `analytics_audit_log` and `ix_orders_date`.

**Read first:** `app/AGENTS.md`; `docs/ADR/003-*.md` §3.3 (connections, authorizer), §3.4 (guard order of checks and reason codes — binding), §4 (tables `analytics_messages`, `analytics_audit_log`, index list), §5 (`sqlGuard.run` contract), D-303, D-304 (`ix_orders_date`), §8 (SQL guard / Row limit / Timeout / Audit / Query plans rows — these are your test cases); `docs/PRD.md` §11.6, AC-49…AC-52. Node `node:sqlite` and `node:worker_threads` docs: use Context7 or `node --help`; Node version via `node --version`.

Existing code (use, do not rewrite): `src/server/db/connections.ts` (`openReader`, `readOnlyAuthorizer`, `openWriter` — only `case-repository.ts` may import `openWriter`, a unit test scans `src/` for it), `src/server/db/case-repository.ts` (writer connection), `src/server/config/parse.ts` (`analyticsRowLimit` default 200, `analyticsQueryTimeoutMs` default 5000), `scripts/db-migrate.mjs`, `tests/support/db-template.ts` (`createTestDb()`; the template is built from all migrations, so 003 is picked up automatically).

Paths relative to `app/`.

## Editable files (nothing else)
- `src/server/sql-guard/**` (new)
- `db/migrations/003_analytics_audit.sql` (new)
- `src/server/db/case-repository.ts` — only ADD methods `appendAnalyticsAudit(row)`, `appendAnalyticsMessages(sessionId, messages)` and `getAnalyticsAudit(sessionId)` (or similar; audit writes must go through the writer that lives here). Do not change existing methods.
- `tests/unit/sql-guard/**` (new)
- `tests/unit/db/setup-and-reader.test.ts` — only if a migration-count/latest-version expectation needs the new number 3.

## Design
- `sqlGuard.run(sql: string, ctx: { sessionId: string; attempt: number }, deps: { dbPath, rowLimit, timeoutMs, repo })` → `Promise<{ status: 'ok'|'rejected'|'error'|'timeout'; columns: string[]; rows: unknown[][] | Record<string, unknown>[]; truncated: boolean; rowCount: number; reasonCode?: 'EMPTY'|'TOO_LONG'|'MULTIPLE_STATEMENTS'|'NOT_SELECT'|'AUTHORIZER_DENIED'|'SQL_ERROR'|'TIMEOUT'; error?: string; durationMs: number }>`. Never throws to the caller. Pick one row shape and document it in a type.
- Checks 1–3 (length, tokenizer for `'..'`, `".."`, `--`, `/* */`, first keyword) run in the main thread as pure functions (unit-testable without a DB).
- Checks 4–6 run in a `worker_threads` Worker that opens its own `openReader(dbPath)` connection (same authorizer). Worker file must work under both Vitest and the Next.js production build: prefer an inline worker (`new Worker(code, { eval: true })` with a self-contained JS string) or a `.mjs` file resolved relative to `process.cwd()`; state your choice and why. The main thread `terminate()`s the worker after `timeoutMs`.
- Row limit: `SELECT * FROM (<sql>) LIMIT rowLimit + 1`.
- Audit row for every attempt, including rejections before the worker starts.

## TDD steps
1. Write tests first in `tests/unit/sql-guard/` covering every ADR-003 §8 guard row: `SELECT 1; DROP TABLE orders` → MULTIPLE_STATEMENTS; `DROP TABLE orders` → NOT_SELECT; `/* c */ SELECT 1` ok; `select * from products -- ;drop` ok; `SELECT 'a;b'` ok; trailing `;` ok; 6,000-char query → TOO_LONG; empty → EMPTY; `WITH x AS (SELECT 1) DELETE FROM products` → rejected (NOT_SELECT or AUTHORIZER_DENIED — assert the set); `SELECT * FROM orders` with limit 200 → 200 rows truncated; a query returning exactly 200 rows → not truncated; recursive CTE of 30M rows with timeout 1000 ms → TIMEOUT within 1500 ms and a `setInterval` in the main thread ticks during the run; unknown column → SQL_ERROR with message; 3 attempts (error, rejected, ok) → 3 audit rows with correct status/attempt/session; migration 003: tables exist and `EXPLAIN QUERY PLAN SELECT COUNT(*) FROM orders WHERE order_date >= ?` uses `ix_orders_date`.
2. Run `npx vitest run --project unit tests/unit/sql-guard` → Red (module missing); keep the output.
3. Implement; Green; then `npx vitest run --project unit` (all), `npm run typecheck`, `npm run lint`. Aim for 100 % branch coverage of `src/server/sql-guard` (`npx vitest run --project unit --coverage tests/unit/sql-guard` if coverage is configured; otherwise report that it is not).

## Concurrent work
T30 (override statistics) runs at the same time and edits only `src/app/stats/**`, `src/app/api/stats/**`, `src/server/db/stats-queries.ts`, `tests/integration/stats/**`. Do not touch those.

## Rules
Do not run git commands. Do not edit package.json. Never create, read or print `.env*` files or keys. No model calls in this task. If the ADR and the code disagree, stop and report instead of deciding.

**Finish with:** changed files, Red output, Green output, typecheck/lint output, the worker-loading choice.
