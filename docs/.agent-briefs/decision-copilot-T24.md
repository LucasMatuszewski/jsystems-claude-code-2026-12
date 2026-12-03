# Brief T24 — Manual QA Phase 1 (issue #27)

**Outcome:** `docs/qa/phase-1-manual-qa.md` reports a hands-on session on the real app (`npm run dev`, real models) with screenshots of every Phase 1 screen and state, all 5 example photos uploaded at least once, a brand comparison against `assets/homepage.png`, and a defect list (each defect: steps, expected, actual, screenshot, severity). You report; you do not fix application code.

**Read first:** `AGENTS.md` (Manual QA section) and `app/AGENTS.md`; `docs/ADR/006-testing.md` §3.5; `docs/design-guidelines.md`; `assets/design-tokens.json`; look at `assets/homepage.png`; `docs/PRD.md` §4 (flows), §9 (screens), AC-01…14, AC-24, AC-34…43. Playwright CLI: run `npx --yes @playwright/cli@latest --help` first and use the commands it lists (it is not on PATH).

Paths relative to the repo root.

## Editable files
`docs/qa/phase-1-manual-qa.md`, `docs/qa/screenshots/phase-1/**` (PNG, 1440×900 unless a full-page shot is needed; name them `NN-screen-state.png`).

## Setup
From `app/`: use a dedicated database and uploads dir so the course DB stays clean — `$env:DATABASE_PATH="data/qa.db"; $env:UPLOADS_DIR="data/qa-uploads"; node scripts/db-setup.mjs` is not parameterised by env? check `scripts/db-setup.mjs` / `npm run db:setup` for how `DATABASE_PATH` is honoured; then `npm run dev -- -p 3600` with the same env. Do not run `npm run test:preflight`. Real-model budget for this session: at most 8 pipeline runs and 10 chat turns (≈ $0.15). Stop the server at the end.

## Checklist (cover every line; screenshot each state)
1. `/cases` empty state; after cases exist: table, both filters (use the dropdowns by clicking), filter with no match.
2. `/cases/new`: empty-submit errors; complaint without description; purchase date after the business date; unknown order number; multi-item order with the item picker; single-item order autofill; mismatch warnings (date, model, category, non-completed order); oversize/unsupported photo message if you can produce one with an example file (do not create new image files; skip if not possible and say so).
3. Pipeline progress mid-run and the landing on the case view.
4. Photos: upload each of `phone-1.jpg`, `phone-2.*`, `phone-3.jpeg`, `laptop-1.png`, `laptop-2.webp` (check exact names in `assets/example-images/`) at least once across complaint and return cases (one may be a chat photo).
5. Case view states: `ready_to_confirm` (try a return within the window or a hard-rule case such as a return after 14 days), `requires_human`, `waiting_for_information` if it occurs, `closed` after confirm and after override; the decision panel sections (rules with values, known issue box, Jev rows with percentages and "niska pewność", flags, routing reasons, image description, photo link).
6. Chat: a question answered from the case context; a question that needs a tool (another order number) with the trace expanded; a write request ("zmień status zamówienia") refused with "mam dostęp tylko do odczytu"; an off-topic question refused in one sentence; a chat photo (one of the 5) shown as an attachment.
7. "Oceń ponownie" after a chat message with new information → second proposal appears, first one kept (AC-39).
8. Confirm (`Zatwierdź`) on a `ready_to_confirm` case; override with a short note (error + counter) then a valid note; case list shows final decision and source.
9. Polish text everywhere, no English enum codes, dates `YYYY-MM-DD` (note how the date input renders in the browser locale), times consistent between list and case view, no console errors (read the browser console via the CLI).
10. Brand: compare each screen with `assets/homepage.png` and the tokens (maroon `#800000`, Poppins, pill buttons, white rounded cards on `#F5F5F5`, logo top-left); note deviations.

Known items to confirm or refute (from earlier workers): decision time in the case view is UTC while the list uses Europe/Warsaw; the panel labels a complaint accept as "Uznanie / przyjęcie"; a missing case returns HTTP 200 with the "Nie znaleziono sprawy" page; the date input renders in US format under an English browser locale.

## Report format
Sections: Environment (commit, models from the case data, business date), Checklist results (table: item, result OK/defect, screenshot), Defects (numbered, severity blocker/major/minor/cosmetic), Brand comparison, Cost (count of pipeline runs and chat turns), Not covered (with reason). Polish or English — English (repo docs language).

## Rules
Never print the key or create/read `.env*`. Do not commit/stage. Do not edit any file outside your list. Temporary files in `%TEMP%`. Report facts you observed; never describe what a photo shows beyond what the app displayed.

**Report back:** the defect list with severities, screenshot count, cost, and anything not covered.
