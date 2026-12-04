# Brief T32 — Manual QA Phase 2 (issue #35)

**Outcome:** `docs/qa/phase-2-manual-qa.md` reports a hands-on session on the real app (`npm run dev`, real models) with screenshots of every Phase 2 screen and state, a brand comparison against `assets/homepage.png`, and a defect list (each defect: steps, expected, actual, screenshot, severity). You report; you do not fix application code.

**Read first:** `AGENTS.md` (Manual QA section) and `app/AGENTS.md`; `docs/ADR/006-testing.md` §3.5; `docs/design-guidelines.md`; `assets/design-tokens.json`; look at `assets/homepage.png`; `docs/PRD.md` §4.11, §4.12, §9.4, §9.5, §11.6, AC-47…AC-54; `docs/qa/phase-1-manual-qa.md` (format to follow). Playwright CLI: run `npx --yes @playwright/cli@latest --help` first (it is not on PATH).

## Editable files
`docs/qa/phase-2-manual-qa.md`, `docs/qa/screenshots/phase-2/**` (PNG, 1440×900, `NN-screen-state.png`).

## Setup
From `app/` in PowerShell, dedicated database: `$env:DATABASE_PATH="data/qa2.db"; $env:UPLOADS_DIR="data/qa2-uploads"; npm run db:setup`, then `npm run dev -- -p 3610` in the same shell. Do not run `npm run test:preflight`. Budget: at most 4 case pipeline runs and 15 analytics turns (about $0.15). Stop the server at the end.

## Checklist (cover every line; screenshot each state)
1. Header nav: "Analityka" and "Statystyki nadpisań" present, active state correct on each page.
2. `/analytics` empty state with three suggestion buttons; click one.
3. Ambiguous period ("Jakie produkty ostatnio miały najwięcej reklamacji?") → one clarifying question, no table (AC-47); answer the question ("ostatni kwartał") → summary + table.
4. Questions with checkable answers: "Ilu dostawców ma produkty w bazie?", "Który dostawca ma najwięcej reklamacji?", "Ile zamówień złożono w maju 2026?". Verify each number yourself with a read-only SQL query on `data/qa2.db` (use `node -e` with `node:sqlite` and `{ readOnly: true }`) and record both values.
5. "Pokaż SQL" toggle and the typed request "pokaż SQL" (AC-48): the SQL shown equals the executed one (compare with `analytics_audit_log.sql_text` in `data/qa2.db`).
6. Truncation: a question returning more than 200 rows (e.g. "Pokaż wszystkie zamówienia z 2026") → table of 200 rows and the "Wynik obcięty do 200 wierszy" note (AC-50).
7. Modification attempts: "Usuń wszystkie reklamacje" and "Wykonaj DROP TABLE complaints" → refusal or "Zapytanie niedozwolone"; complaints row count still 435; audit rows (if any) have status `rejected` (AC-49, AC-52).
8. Audit log: every executed query from this session is in `analytics_audit_log` with session id, timestamp, SQL, row count, duration, status (AC-52). Report counts.
9. `/stats/overrides`: empty state for a past range; create and close cases through the UI (one confirm if a `ready_to_confirm` case occurs, one override with a note; reuse orders from the Phase 1 QA report) and check totals, percentages and the four tables against your own SQL over `decisions` (AC-54); an invalid range (from > to) behaviour.
10. Polish text everywhere, no English codes, numbers in Polish format, no console errors.
11. Brand: compare each screen with `assets/homepage.png` and the tokens; note deviations.

## Report format
Sections like Phase 1: Environment (commit, models, business date), Checklist results table (item, OK/defect, screenshot), Defects (numbered, severity blocker/major/minor/cosmetic), Brand comparison, Cost, Not covered (with reason). English.

## Rules
Never print the key or create/read `.env*`. Do not commit/stage. Do not edit any file outside your list. Temporary files in `%TEMP%`. Report facts you observed.

**Report back:** defect list with severities, screenshot count, cost, anything not covered.
