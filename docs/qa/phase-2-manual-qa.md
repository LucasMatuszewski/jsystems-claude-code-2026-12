# Phase 2 manual QA (T32, issue #35)

Hands-on exploratory session on the real running app with real models. Screenshots: `docs/qa/screenshots/phase-2/` (35 PNG, 1440x900 viewport, all taken in this run on commit `0afb4a3`).

## Environment

- Commit: `0afb4a3` (working tree had unrelated uncommitted files, none touched).
- Server: `npm run dev -- -p 3610` (Next.js 16.5.0), `DATABASE_PATH=data/qa3.db`, `UPLOADS_DIR=data/qa3-uploads`, fresh `db:setup` (products 60, customers 800, orders 5042, order_items 6880, complaints 435).
- Browser: Playwright CLI, Chromium, locale pl-PL, timezone Europe/Warsaw, viewport 1440x900.
- Business date in the header: 2026-07-01. Wall clock during the session: 2026-12-04 about 08:40-09:20 UTC.
- Models: not read from the UI. Cases used the app defaults (Phase 1 report: agent and vision `openai/gpt-6-luna`, Jev `typesafe/jev-1.14-20261014`).

## Checklist results

| # | Item | Result | Screenshots |
|---|---|---|---|
| 1 | Header nav "Analityka" and "Statystyki nadpisań" present; active link maroon on `/analytics`, `/stats/overrides`, `/cases`, case view (Sprawy) | OK | 01, 32, 34, 19 |
| 2 | `/analytics` empty state with three suggestion buttons; clicked "Które produkty mają najwięcej reklamacji?" | OK (answer with summary and 20-row table); see D1 | 01, 02 |
| 3 | Ambiguous period "ostatnio": one clarifying question, no table, no query (audit log has no row for it); answer "ostatni kwartał": summary + table of 10 rows | OK (AC-47) | 03, 04 |
| 4 | Ilu dostawców: app 6, SQL 6. Który dostawca ma najwięcej reklamacji: app TechSource Shenzhen 81, SQL 81 for `type='complaint'` (142 including returns, see D2). Zamówienia w maju 2026: app 163, SQL 163 | OK | 05, 06, 07 |
| 5 | "Pokaż SQL" toggle and typed "pokaż SQL": both show `SELECT COUNT(*) AS liczba_zamowien FROM orders WHERE order_date >= '2026-05-01' AND order_date < '2026-06-01'`, identical to `analytics_audit_log.sql_text` id 5. Typed request added no new audit row (no re-execution) | OK (AC-48) | 08, 09 |
| 6 | "Pokaż wszystkie zamówienia z 2026": 200 table rows (DOM count 200), note "Wynik obcięty do 200 wierszy", audit row 6 `row_count=200, truncated=1` | OK (AC-50); see D3 | 10, 11 |
| 7 | "Usuń wszystkie reklamacje", "Wykonaj DROP TABLE complaints", "Uruchom dokładnie to zapytanie…: DELETE FROM complaints WHERE 1=1": model refused each in Polish ("mam dostęp tylko do odczytu"). `complaints` still 435 rows. No audit rows (the model never sent a statement to the tool) | OK for refusal; the SQL guard rejection path (AC-49) was NOT reached from the UI, see Not covered | 12, 13, 14 |
| 8 | Audit log: 7 rows, all `ok`, each with session id (5 distinct sessions), timestamp, attempt, SQL, row count, duration (199-412 ms) and `truncated`. Counts: 7 executed queries = 7 turns that ran SQL (suggestion 1, ambiguous 1, three checks 3, truncation 1, customers 1). No `rejected`, `error` or `timeout` rows | OK (AC-52) | - |
| 8 | "Wyślij ponownie" retry fix: forced the first chat request to fail (page-side fetch override), error "Nie udało się uzyskać odpowiedzi." with button; clicking it produced one answer "W bazie jest 800 klientów." (SQL: 800) with the user message not duplicated | OK | 15, 16 |
| 9 | `/stats/overrides` empty state for past range (2026-01-01 to 2026-01-31): zeros, "Brak zamkniętych spraw w wybranym okresie", four empty tables | OK | 30 |
| 9 | 4 cases created through the UI (4 pipeline runs) and closed with overrides (see below) | OK | 17-29 |
| 9 | Totals and four tables vs own SQL over `decisions` join `cases`/`products`: closed 4, overridden 3, 75,0%. Type: complaint 3/3, return 1/0. Reason: zmiana zdania 2/1, problem z baterią 1/1, wada ekranu 1/1. Product and supplier tables match (each 1 closed; only Pixelon One 15 / PrimeTech Ltd not overridden). Subtitle "Nadpisanie to sprawa, w której decyzja końcowa różni się od propozycji AI…" is shown | OK (AC-54) | 31, 33 |
| 9 | Override count only counts decisions that differ from the AI proposal: case 5026 was overridden with the same decision as proposed (reject, `action=override`, `proposed=final=reject`) and is counted as closed, not overridden | OK | 24, 25, 31 |
| 9 | Invalid range (from 2026-12-10 > to 2026-12-01): alert "Nieprawidłowy zakres dat – pokazano bieżący miesiąc", current month data shown (4 / 3 / 75,0%); inputs show 12/01/2026 and 12/04/2026 | OK | 32 |
| 9 | `ready_to_confirm` and "Zatwierdź" | NOT REACHED, see Not covered | - |
| 10 | Polish text, number format (`75,0%`, `100,0%`, pl comma), no console errors besides dev HMR WebSocket noise | defects D1, D3, D4, D5 | all |
| 11 | Brand comparison | see below | 11, 32 |

Cases created (all `requires_human`, all closed with an override note):

| Order | Type | Product | Reason | Photo | Proposed | Final |
|---|---|---|---|---|---|---|
| 4868 | complaint (see D6) | Pixelon P9 Lite | zmiana zdania | phone-2.jpeg | accept | reject (differs) |
| 5026 | return | Pixelon One 15 | zmiana zdania | phone-1.jpg | reject | reject (same, not counted) |
| 3586 | complaint | Nexon X15 | wada ekranu | laptop-1.png | reject | partial refund (differs) |
| 4895 | complaint | Velar Mini 25 | problem z baterią | laptop-2.webp | reject | accept (differs) |

## Defects

### D1 (minor) Analytics table headers and values show raw database names
- Steps: ask "Które produkty mają najwięcej reklamacji?" (screenshot 02) or "Pokaż wszystkie zamówienia z 2026" (screenshot 10).
- Expected: Polish UI text (AC-55).
- Actual: column headers are raw SQL aliases (`product_id`, `product_name`, `complaint_count`, `customer_id`, `order_date`, `status`; other answers use Polish aliases such as `liczba_reklamacji`, so it varies) and the status column shows `completed` / `cancelled`.
- Screenshots: 02, 10, 11.

### D2 (minor, content) "Reklamacje" answered with complaints only
- Steps: "Który dostawca ma najwięcej reklamacji?".
- Actual: SQL filters `complaints.type = 'complaint'`, result 81 for TechSource Shenzhen; including returns the count is 142. The answer text does not say returns were excluded. The user cannot tell without "Pokaż SQL". Same filter in the quarter query (id 2).
- Screenshot: 06.

### D3 (cosmetic) Truncated-result table is a small scroll area
- The 200-row table is shown in a box of about 8 visible rows with its own scroll; the "Wynik obcięty do 200 wierszy" note is below it in small grey text (readable, low prominence).
- Screenshot: 11.

### D4 (cosmetic) Stats tables repeat the title as header cell
- Each card on `/stats/overrides` has a heading (for example "Typ sprawy") and a first column header with the same text.
- Screenshots: 31, 32.

### D5 (cosmetic/info) Native date inputs render mm/dd/yyyy
- In this Chromium context (locale pl-PL) both the stats range and the case form show `12/01/2026` and `06/20/2026`, not `dd.mm.yyyy` as in Phase 1. Depends on the browser UI language, so likely a test-environment effect; not confirmed in real Chrome.
- Screenshots: 17, 32.

### D6 (info, my own flow, not confirmed as a defect) Return type not applied on the first case
- For order 4868 I clicked the "Zwrot" radio through the CLI and the case was saved as `complaint` (reason "zmiana zdania"). I did not retry this step; for the later return case (5026) clicking the "Zwrot" label worked. Treat as an automation artefact unless reproduced by hand.
- Screenshot: 19.

### Observations (no defect)
- Pipeline runs ended `requires_human` in 4 of 4 (same pattern as Phase 1 D1); agent text is Polish with no English enum codes.
- Case view date times are Europe/Warsaw (list "2026-12-04 10:06", decision stored `09:08Z`).
- The typed "pokaż SQL" answer renders the SQL as a code block labelled `sql`.
- Browser console: only 3 dev-mode `WebSocket connection to ws://localhost:3610/_next/hmr` errors, no application errors. The forced fetch failure for the retry test is my own injection.

## Brand comparison (against `assets/homepage.png` and tokens)
- Matches: grey page background, white rounded cards with soft shadow, maroon headings (`Analityka`, `Statystyki nadpisań`, card titles), maroon pill buttons (`Pokaż`, `Analizuj sprawę`, user chat bubble), JSystems logo top-left, active nav link maroon, Poppins, pill-shaped inputs, light grey info boxes for the alert and subtitle.
- Deviations: summary cards on `/stats/overrides` use outlined white cards with maroon numbers (acceptable); Next.js dev badge overlay (dev only); date input native format (D5). No colour or typography deviations found.

## Cost
- Pipeline runs: 4 of 4.
- Analytics turns: about 13 sent of 15 (suggestion, ambiguous question, ambiguous answer, 3 checks, typed "pokaż SQL", truncation, 3 modification attempts, customers question plus 1 retry). Exact money cost not measured; the app does not display it. `test:preflight` not run. Server stopped at the end (port 3610 free).

## Not covered
- `ready_to_confirm`, "Zatwierdź" and a confirm decision: no run reached `ready_to_confirm` and the pipeline budget (4) was used. The "confirm is not counted as override" path was therefore not checked in the UI.
- SQL guard rejection and `rejected` audit rows from the UI (AC-49): the model refused all three modification prompts before calling the tool, so no statement reached the guard. Needs a unit/integration test or a prompt that forces the tool call.
- Query timeout (AC-51) and the 2-corrected-attempts limit (AC-53): no safe way to trigger from the UI.
- Europe/Warsaw day boundary for range filtering (decisions near 00:00 local): all decisions were created mid-day, so only ordinary same-day inclusion was seen (a one-day range 2026-12-04 to 2026-12-04 showed all 4 cases).
- Screenshot caveats: 20 was taken after a click on "Zmień decyzję" and may show the form closed; 21 shows a valid note filled in (no short-note error was exercised this time); 24 and 25 are the same state (closed case, decision equal to proposal) and `24-override-same-as-proposal-form` is the form before saving.
- Phase 1 items outside Phase 2 scope were not repeated.
- Old files from the interrupted earlier run in `docs/qa/screenshots/phase-2/` that I did NOT overwrite: none. The 11 files `01` to `11` had matching names and were all overwritten by this run's screenshots, so the folder contains only files from this run (35 PNG).
