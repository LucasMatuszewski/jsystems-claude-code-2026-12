# Phase 1 manual QA (T24, issue #27)

Hands-on exploratory session on the real running app with real models. Screenshots: `docs/qa/screenshots/phase-1/` (38 PNG, 1440x900 viewport or full page).

## Environment

- Commit: `11fe33e` (working tree had unrelated uncommitted files, none touched).
- Server: `npm run dev -- -p 3600` (Next.js 16.5.0, Turbopack), `DATABASE_PATH=data/qa.db`, `UPLOADS_DIR=data/qa-uploads`, fresh `db:setup`.
- Browser: Playwright CLI, Chromium, locale pl-PL, timezone Europe/Warsaw, viewport 1440x900.
- Business date shown in the header: 2026-07-01. Wall clock during the session: 2026-12-03 about 21:50-22:15 UTC.
- Models (from `assessments` rows): agent `openai/gpt-6-luna`, vision `openai/gpt-6-luna`, Jev `typesafe/jev-1.14-20261014`.

## Checklist results

| # | Item | Result | Screenshots |
|---|---|---|---|
| 1 | `/cases` empty state | OK | 01 |
| 1 | Table with cases, status filter, type filter (dropdowns clicked), no-match filter | OK | 33, 34, 35, 36 |
| 2 | `/cases/new` empty form, empty-submit errors | OK (all required errors in Polish) | 02, 03 |
| 2 | Complaint without description, purchase date after business date | OK (both messages shown) | 04 |
| 2 | Unknown order number | OK (inline message, submit disabled); see D6 | 05 |
| 2 | Multi-item order (order 2) item picker | OK | 06 |
| 2 | Single-item order autofill (3586, 4868, 5026, 1511, 4895, 4903) | OK (category, model, date filled) | 10 |
| 2 | Mismatch warnings: category, model, date | OK | 08 |
| 2 | Non-completed order warning (order 15, cancelled) | OK | 09 |
| 2 | Oversize/unsupported photo message | NOT COVERED (no suitable file among the 5 examples, new files not allowed) | - |
| 3 | Pipeline progress mid-run and landing on case view | OK, but see D7 (steps already "gotowe" at 3 s) | 11, 12, 13 |
| 4 | Photos: phone-1.jpg (R2 return + chat photo), phone-2.jpeg (R3), phone-3.jpeg (R5), laptop-1.png (R1, R7), laptop-2.webp (R4, R6) | OK, all 5 uploaded and rendered in the case view | 13, 16-21, 25, 26 |
| 5 | `requires_human` states, decision panel sections (rules with values, known issue box, Jev rows with percentages, "niska pewność", routing reasons, photo description, "Otwórz oryginał" link) | OK | 13, 14, 16, 20 |
| 5 | `ready_to_confirm` | NOT REACHED in 7 runs, see D1 | - |
| 5 | `waiting_for_information` | did not occur (R4 produced "Potrzebne informacje" questions but status stayed `requires_human`, see D4) | 18 |
| 5 | `closed` after override | OK | 32 |
| 5 | `closed` after confirm | NOT COVERED (no `ready_to_confirm` case) | - |
| 6 | Chat: answer from case context | OK (return deadline 2026-07-04) | 22 |
| 6 | Chat: tool question (order 4918) with trace expanded | OK; see D5 | 23 |
| 6 | Chat: write request refused with "Mam dostęp tylko do odczytu" | OK | 24 |
| 6 | Chat: off-topic refused in one sentence | OK | 24 |
| 6 | Chat photo shown as attachment | OK (first attempt failed because of my own wrong selector; the retry worked) | 25, 26 |
| 7 | "Oceń ponownie" after new info: proposal #2 appended, #1 kept (AC-39) | OK | 27, 28, 29 |
| 8 | Override: short note gives error and counter "6 / 10 znaków minimum", valid note closes the case, list shows "Uznanie / przyjęcie (człowiek)" and "Zamknięta"; chat input disabled after closing | OK | 30, 31, 32, 33 |
| 8 | Confirm (`Zatwierdź`) | NOT COVERED (see D1) | - |
| 9 | Polish text, dates `YYYY-MM-DD`, times, console | defects D2, D3, D5; console clean except expected 404 (D6) | - |
| 10 | Brand comparison | see below | 01, 13 |

## Defects

### D1 (major) No `ready_to_confirm` case could be produced; every run needs a human
- Steps: created 7 cases through the form (complaint and return, orders 3586, 4895, 5026, 1511, 4868, 4903, 3586; all 5 photos), see list in screenshot 33.
- Expected: at least some clear cases (return in window, known issue) reach `ready_to_confirm` so `Zatwierdź` is usable (PRD flows, AC for confirm).
- Actual: all 7 cases ended `requires_human`. Jev "Następny krok" was either "Przekaż człowiekowi" or "Decyzja automatyczna" below its threshold (48%, 62%, 60% vs 67%). Even hard-rule cases (R3: 545 of 14 days, "Reguła nadrzędna: Odrzucenie") go to a human because Jev recommends it. The Confirm path is therefore unverified manually. Could be correct policy behaviour with these photos (two show a cracked screen); needs the PM/trainer to confirm whether a happy path exists with the example photos.
- Screenshots: 13, 16-21.

### D2 (minor) Decision time in the case view is UTC, the list is Europe/Warsaw (confirmed)
- Case 01a23deb: case view "Utworzono 2026-12-03 21:59", closed "Czas decyzji 2026-12-03 22:13"; list shows the same case at "2026-12-03 22:59". One hour offset (UTC+1 in December).
- Screenshots: 32, 33.

### D3 (minor) English enum code in agent text
- R7 (order 4903): proposal text says "Sprawa ma routing „requires_human”; skierować ją do pracownika". Polish UI text must not contain English codes.
- Screenshot: 21.

### D4 (minor) "Potrzebne informacje" questions shown while status is `requires_human`
- R4 (order 4895, battery complaint): proposal lists two "Potrzebne informacje" questions (product card, diagnostics) but the case is `requires_human`, not `waiting_for_information`. May be intended (routing decided by rules/Jev); mention for PM.
- Also in R4: Jev recommends "Odrzucenie" (81%) for a 12-day-old battery complaint with no damage indicated ("Uszkodzenie z winy użytkownika: nie 4%"). Content quality observation, not a UI defect.
- Screenshot: 18.

### D5 (cosmetic) Tool trace shows raw English JSON
- Expanded trace (chat, order 4918) shows `{ "found": true, "order": { "status": "completed", ... } }`, English keys and enum values, while the rest of the UI is Polish.
- Screenshot: 23.

### D6 (cosmetic) Browser console 404 when an unknown order number is typed
- `GET /api/orders/9999999` returns 404 and the browser logs "Failed to load resource ... 404". UI handles it correctly; no other console errors or warnings on list, new form, case view (R6) and not-found page.
- Screenshot: 05.

### D7 (cosmetic/info) Pipeline progress is hard to capture
- At about 3 s after submit three steps were already "gotowe" and only "Propozycja agenta" was "w toku"; a whole run took about 43 s. Screenshots 11 and 12 show the two available states.

### D8 (cosmetic) Breadcrumb "Sprawy" link on the case view is default blue and underlined, not brand maroon
- Screenshots: 13, 37 (see also 39).

### Known items, confirm/refute
- Case view time UTC vs list Warsaw: CONFIRMED (D2).
- Complaint accept labelled "Uznanie / przyjęcie": CONFIRMED (case view, override radio, list column). Wording works for returns too, but for complaints a user may expect "Uznanie reklamacji".
- Missing case returns HTTP 200 with "Nie znaleziono sprawy" page: CONFIRMED (`curl` shows 200 for `/cases/does-not-exist`). Minor.
- Date input renders in US format under English locale: NOT REPRODUCED. In a Chromium context with `locale: en-US` the field showed `19.06.2026` (dd.mm.yyyy), same as in pl-PL. Real Chrome with an en-US UI language may differ; not testable here. Screenshot 38.

## Other observations (no defect)
- Date formats on screen are `YYYY-MM-DD` everywhere except the native date input, which shows `dd.mm.yyyy` in pl-PL.
- Status labels, type labels, Jev question labels, routing reasons all Polish; the known-issue text from config lacks Polish diacritics ("pojemnosci", "wylaczenia"), that is data in `config/known-issues.json`.
- Known-issue box shows "znana wada objęta gwarancją" even where Jev says "nie" 1% for the match (R1, screenshot 13); the proposal explains the mismatch.
- Jev row "Zgodność ze znaną wadą" shows "—" with "niska pewność" at 41% (R6, screenshot 20), as designed.
- Photo description is collapsed by default ("Opis zdjęcia"), expands correctly (screenshot 14). I do not describe photo contents here beyond what the app displayed.
- The agent text in R6 states a photo-derived brand for the device (the app displayed it); not evaluated.

## Brand comparison (against `assets/homepage.png` and tokens)
- Matches: page background `#F5F5F5`-like grey, white rounded cards, maroon headings and primary pill buttons (`Nowa sprawa`, `Analizuj sprawę`, `Zapisz decyzję`), Poppins typography, JSystems logo top-left in the header, active nav link maroon, outlined pill radio group for type, rounded inputs.
- Deviations: breadcrumb link blue (D8); the Next.js dev badge overlay (dev mode only); secondary buttons (`Oceń ponownie`, `Zmień decyzję`) are outlined neutral rather than maroon, acceptable as secondary style; the homepage reference is dark in places while the app is light, tokens were followed.

## Cost
- Pipeline runs: 8 of 8 (7 initial analyses, 1 reassess).
- Chat turns: 6 of 10 (context question, tool question, write request, off-topic, text-only new-info message, photo message).
- `test:preflight` not run. Server stopped at the end (port 3600 free).

## Not covered
- Confirm (`Zatwierdź`) and `closed` after confirm; `ready_to_confirm` and `waiting_for_information` states (D1), pipeline budget exhausted.
- Oversize/unsupported photo message (no suitable example file).
- Real US-locale date rendering (see above).
- `analysis_error` state and retry (not triggered, no safe way to force a failure).

## Orchestrator triage (2026-12-03)

| Defect | Decision | Change |
|---|---|---|
| D1 `ready_to_confirm` never reached | Not a code defect: PRD §11.4 step 2 sends a hard-rule case to a human when Jev `next_step` says so, and the eval set may not assume photo content. Thresholds kept with evidence (ADR-002 §3.4). Confirm path is covered by `tests/e2e/case-view.spec.ts` (seeded `ready_to_confirm`). | — (product question for the PM) |
| D2 UTC in the case view | Fixed | `formatDateTime` in `src/lib/labels` (Europe/Warsaw) used by the list and the case view; unit test |
| D3 English code in agent text | Fixed | Prompt rule against internal codes; agent test asserts no status/decision codes; recordings re-captured |
| D4 missing information with `requires_human` | Correct per PRD §11.4 (a human condition beats step 3) | — |
| D5 raw JSON in the tool trace | As designed (ADR-004 §3.4: JSON output in `CodeBlock`) | — |
| D6 console 404 on unknown order | Browser logs the expected 404 of the lookup; UI handles it | — (cosmetic, left) |
| D7 fast progress steps | Rules and Jev take < 1 s; display is correct | — |
| D8 blue breadcrumb | Fixed | Maroon link in the case view and the not-found page |
| Known: "Uznanie / przyjęcie" | Fixed | `decisionLabelFor(caseType, …)`: "Uznanie reklamacji" / "Przyjęcie zwrotu" in list, panel, Jev rows and decision bar; unit test |
| Known: HTTP 200 for a missing case | Left: caused by streaming with `src/app/cases/loading.tsx`; the page body is correct | — (minor) |
