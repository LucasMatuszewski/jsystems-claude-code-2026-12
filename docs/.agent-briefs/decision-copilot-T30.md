# Brief T30 — Override statistics (issue #33)

**Outcome:** `GET /api/stats/overrides?from=YYYY-MM-DD&to=YYYY-MM-DD` and the page `/stats/overrides` ("Statystyki nadpisań") show, for decisions made in the date range: number of closed cases, number and percentage overridden, and the same split per case type, reason category, product and supplier.

**Read first:** `app/AGENTS.md`; `docs/PRD.md` §4.12, §9.5, AC-54; `docs/ADR/000-main-architecture.md` §6 row 10 (`GET /api/stats/overrides`, query from/to, 400 on bad input, error format `{ error: { code, message } }`) and the pages paragraph (Server Components read repositories directly); `docs/ADR/004-frontend.md` row `/stats/overrides`; `docs/design-guidelines.md`. Next.js 16: params/searchParams are async — read `app/node_modules/next/dist/docs/` for route handlers and pages before writing code.

Data (ADR-003 §4): table `decisions(case_id UNIQUE, action CHECK(confirm/override), proposed_decision, final_decision, decision_source, created_at)`; `cases(type, reason_category, product_id, model_name)`; sample table `products(id, name, category, price, supplier)`. "Overridden" = `decisions.action = 'override'`. Date range = `substr(decisions.created_at, 1, 10)` between from and to inclusive. Cases without product_id are grouped under product "Nieznany produkt" / supplier "Nieznany dostawca". Percentages rounded to one decimal, Polish format in the UI (e.g. `33,3%`).

Existing code (use, do not change): `src/server/db/connections.ts` `getReader()` / `openReader(path)`; `src/server/db/case-repository.ts` `createCaseRepository(path)` with `createCase`, `startAssessment`, `saveStage`, `finishAssessment`, `decide(caseId, { action: 'confirm' } | { action: 'override', decision, note })`; `tests/support/db-template.ts` `createTestDb()`; `src/lib/labels` (Polish labels for types and reason categories — import, do not edit); `src/components/layout/app-header.tsx` / `nav-link.tsx` (read only — the nav link is added by the orchestrator later); shadcn components in `src/components/ui/` (use, do not edit). Look at `src/app/api/cases/[id]/decision/route.ts` + `handler.ts` and `tests/integration/decision/decision.test.ts` for the handler/test pattern to copy.

Paths relative to `app/`.

## Editable files (nothing else)
`src/server/db/stats-queries.ts` (new), `src/app/api/stats/overrides/route.ts`, `src/app/api/stats/overrides/handler.ts`, `src/app/stats/overrides/page.tsx` (+ small client component files inside `src/app/stats/overrides/` if needed), `tests/integration/stats/overrides.test.ts`.

## TDD steps
1. Write `tests/integration/stats/overrides.test.ts` first: fresh `createTestDb()`, create 4+ cases through the repository (2 complaint, 2 return, different reason categories, two products with different suppliers, one without product), finish assessments as `ready_to_confirm` or `requires_human`, then close them with a mix of confirm and override. Assert from the handler: totals (closed, overridden, percent), each grouping, a range that excludes everything → zeros and empty groups, `from > to` or a malformed date → 400 `VALIDATION`. Decision timestamps come from the repository (now); use a range around today for "all" and a past range for "none".
2. Run `npx vitest run --project integration tests/integration/stats` → Red (module missing). Keep the output.
3. Implement `stats-queries.ts` (`getOverrideStats(db, { from, to })`, bound parameters only), `handler.ts` (`handleOverrideStats(db, searchParams)` → `{ status, json }`), `route.ts` (`export const runtime = 'nodejs'`, `dynamic = 'force-dynamic'`).
4. Page: Server Component reading `searchParams` (default range: first day of the current month … today, as `YYYY-MM-DD`), a GET form with two `type="date"` inputs and a "Pokaż" button, summary cards (Zamknięte sprawy, Nadpisane, Odsetek nadpisań), four tables (Typ sprawy, Kategoria przyczyny, Produkt, Dostawca) with columns Zamknięte / Nadpisane / Odsetek. Empty state text exactly: "Brak zamkniętych spraw w wybranym okresie". All text Polish, brand tokens (white rounded cards on #F5F5F5, maroon headings) like `src/app/cases/page.tsx`.
5. Green; then `npm run typecheck`, `npm run lint`.

## Concurrent work
T27 runs at the same time and edits `src/server/sql-guard/**`, `db/migrations/003_*`, `src/server/db/case-repository.ts`, `tests/unit/sql-guard/**`. Do not touch those or any other file.

## Rules
Do not run git commands. Do not edit package.json. Never create, read or print `.env*` files or keys. No model calls. If the PRD/ADR and the code disagree, stop and report instead of deciding.

**Finish with:** changed files, Red output, Green output, typecheck/lint output.
