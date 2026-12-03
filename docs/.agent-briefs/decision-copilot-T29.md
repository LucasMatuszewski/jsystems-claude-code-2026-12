# Brief T29 — Analytics chat UI (issue #32)

**Outcome:** page `/analytics` ("Analityka") with a full-width chat on `POST /api/analytics/chat`. Each assistant answer shows the summary text (Streamdown), the result table from the `runSql` tool output (scrollable, note "Wynik obcięty do N wierszy" when `truncated`), and a "Pokaż SQL" toggle that reveals the executed SQL. Empty state: three clickable example questions. Error state: "Nie udało się odpowiedzieć na to pytanie" when a `runSql` output has status `limit` or the last attempt failed. Header nav gets "Analityka" (between "Nowa sprawa" and "Statystyki nadpisań").

**Read first:** `app/AGENTS.md`; `docs/PRD.md` §9.4, §4.11, AC-47, AC-48, and line 277 (nav); `docs/ADR/004-frontend.md` §3.2 row `/analytics`, §3.4 (case chat pattern; "Analytics reuses the same pieces; suggestions are a horizontal row of `Button variant="outline" size="sm"` calling `sendMessage({ text })`"; errors → inline retry "Wyślij ponownie"); `docs/design-guidelines.md`, `assets/design-tokens.json`; look at `assets/homepage.png`.

Pattern to copy (read, do not edit): `src/components/chat/case-chat.tsx` and `message-parts.tsx` (useChat + DefaultChatTransport sending only `{ id, message }`, MessageScroller layout, Streamdown, Trace components, prompt input, waiting indicator "Agent analizuje…" with `shimmer`), the case page that mounts it, `src/app/stats/overrides/page.tsx` (page shell/brand), shadcn and AI Elements components under `src/components/ui/` (use, never edit).

Route contract (T28, done): request `{ id: sessionId, message: UIMessage }`. The assistant message has parts `text` and `tool-runSql` with `input: { sql, purpose }` and `output: { status: 'ok'|'rejected'|'error'|'timeout'|'limit', columns: string[], rows: Record<string, unknown>[], truncated: boolean, reasonCode?, error? }`. The session id is created on the client per page visit (`crypto.randomUUID()`); no history reload is needed for the PoC (state it in the report). Row limit for the note: the number of rows in the output when `truncated` is true.

Paths relative to `app/`.

## Editable files (nothing else)
`src/app/analytics/**` (new), `src/components/analytics/**` (new: `analytics-chat.tsx`, `result-table.tsx`, `sql-toggle.tsx`, `suggestion-chips.tsx` or similar), `src/components/layout/app-header.tsx` (one NavLink only), `tests/unit/analytics-ui/**` (new, optional pure mapping tests).

## Behaviour details
- Example questions (exactly three, Polish): "Który dostawca ma rosnącą liczbę reklamacji?", "Ile zwrotów przyjęto w ostatnim kwartale według kategorii?", "Które produkty mają najwięcej reklamacji?". Hidden after the first message.
- Show only the last `ok` tool result's table per assistant message; earlier failed attempts appear as one compact Trace line each ("Poprawiono zapytanie" / error text) — no raw SQL unless the toggle is open.
- The "Pokaż SQL" toggle shows the SQL of the `ok` call in a `CodeBlock`. Hidden when there is no `ok` call.
- Numbers in tables as returned (no reformatting other than `toLocaleString('pl-PL')` for numbers); `null` → "—".
- Desktop width ≥ 1280 px, brand: white rounded cards on #F5F5F5, maroon headings, pill buttons.

## Steps (UI task — test where it pays, real check required)
1. If you extract a pure function (for example `pickResult(parts)` → `{ table, sql, failures, limitReached }`), write its unit test first in `tests/unit/analytics-ui/`, show Red, then implement. Run `npx vitest run --project unit tests/unit/analytics-ui`.
2. Build the page and components. `npm run typecheck`, `npm run lint`, `npm run build` (no new warnings).
3. Real check with the Playwright CLI (`npx --yes @playwright/cli@latest --help` first; it is not on PATH): `npm run db:setup` into a fresh `%TEMP%` copy via `$env:DATABASE_PATH`, then `npm run dev -- -p 3800`. Screenshots (1440×900) in `%TEMP%\t29\`: empty state; click the suggestion "Który dostawca ma rosnącą liczbę reklamacji?" and wait for the answer; ask "Ilu dostawców ma produkty w bazie?"; type "pokaż SQL" and also use the toggle; ask "Jakie produkty ostatnio miały najwięcej reklamacji?" (expect a clarifying question). Read the browser console (no errors). At most 6 chat turns (real model, < $0.05). Stop the server.

## Rules
Do not run git commands. Do not edit package.json or files outside the list. Never create, read or print `.env*` files or keys. Do not run `npm run test:preflight`, eval or Playwright tests. If the spec and the code disagree, stop and report.

**Finish with:** changed files, unit Red/Green if any, typecheck/lint/build output, screenshot paths with one line each describing what the app displayed, console result, and anything not done.
