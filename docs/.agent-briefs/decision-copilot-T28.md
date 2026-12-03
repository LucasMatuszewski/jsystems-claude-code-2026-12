# Brief T28 — Analytics text-to-SQL chat route (issue #31)

**Outcome:** `POST /api/analytics/chat` (AI SDK chat request `{ id: sessionId, message }`) streams a UI message stream. The agent model (`models.agent`, the same as the case chat) answers questions in Polish about the local database through one tool, `runSql({ sql, purpose })`, executed by the SQL guard (`src/server/sql-guard`, done in T27). The agent asks one clarifying question for an ambiguous period ("ostatnio", "niedawno") and runs no query; it makes at most 2 corrected attempts after an SQL error; it answers with a short summary and a Markdown table; it shows the executed SQL only when asked ("pokaż SQL"). Messages are persisted in `analytics_messages` per session.

**Read first:** `app/AGENTS.md` (AI SDK 7 naming table, recordings rules — binding); `docs/ADR/001-*.md` §3.5 (analytics agent: `streamText`, single tool, `stopWhen: isStepCount(4)`, instructions content), §3.6 (timeouts 60 s per step, `maxRetries: 2`); `docs/ADR/000-*.md` §6 row 9; `docs/ADR/003-*.md` §3.4, §5 (`sqlGuard.run`); `docs/ADR/006-*.md` (integration = recorded-real replay through the injected `fetch` seam); `docs/PRD.md` §4.11, §11.6, AC-47, AC-48, AC-53. AI SDK docs bundled in `node_modules/ai/docs/` (chatbot persistence, tool calling, `validateUIMessages`).

Pattern to copy (read, do not edit): the case chat — `src/server/llm/agent/chat/core.ts` (request parsing, `validateUIMessages`, `convertToModelMessages`, `streamText` with `instructions`, `onEnd` persistence, `void result.consumeStream()`, `createUIMessageStreamResponse({ stream: toUIMessageStream(...) })`, the "id already stored → 400" check), `src/app/api/cases/[id]/chat/route.ts`, `src/server/llm/tools/core.ts`, `src/server/llm/prompts/chat-case.ts`, and `tests/integration/chat/chat.test.ts` (how replay recordings and `modelFetch(scenario)` are used, how capture runs).

Existing contracts (use, do not change): `runSqlGuard(sql, { sessionId, attempt }, { dbPath, rowLimit, timeoutMs, repo })` → `SqlGuardResult { status, columns, rows, truncated, rowCount, reasonCode?, error?, durationMs }`; repository methods `appendAnalyticsMessages(sessionId, messages)`, `getAnalyticsAudit(sessionId)`, `appendAnalyticsAudit(row)`; config `analyticsRowLimit`, `analyticsQueryTimeoutMs`, `businessDate`, `databasePath`.

Paths relative to `app/`.

## Editable files (nothing else)
`src/app/api/analytics/**`, `src/server/analytics/**` (handler, tool, history loading — a read query for `analytics_messages` may live here using the reader connection), `src/server/llm/prompts/analytics-*.ts`, `tests/integration/analytics/**`, `tests/recordings/analytics-*.json` (only via `npm run test:capture -- analytics`).

## Design rules
- Instructions (English, answers in Polish): schema description of the sample tables (`customers`, `products`, `orders`, `order_items`, `complaints`) and the app tables useful for questions (`cases`, `decisions`) — derive columns from the real DB (`PRAGMA table_info` on a `createTestDb()` copy), not from memory; business date as "today"; ambiguous period → ask one clarifying question and do not call the tool; every number in the answer must come from a tool result; answer = 1–3 sentence summary + Markdown table (or "Brak wyników"); mention when the result was truncated; show the SQL only on request; refuse data modification and anything outside the database in one sentence.
- Correction cap in code, not only in the prompt: count `runSql` calls per request; a call after 2 failed attempts (status error/rejected/timeout) does not execute and returns `{ status: 'limit', error: 'Limit poprawek wyczerpany' }`; the prompt says to then report in Polish that the question could not be answered. Attempt numbers 1..n go into the audit.
- Tool output to the model: `{ status, columns, rows, truncated, reasonCode?, error? }` (rows framed as data). The UI part keeps `sql` (tool input) so the UI can show it on request.
- Session id = request `id` (validate: non-empty string ≤ 100 chars, else 400). History comes from `analytics_messages`, not from the client.
- Errors: invalid body → 400 `{ error: { code: 'VALIDATION', message } }` in Polish.

## TDD steps
1. Write `tests/integration/analytics/analytics.test.ts` first with scenarios (each a recording):
   - `analytics-clarify`: "Jakie produkty ostatnio miały najwięcej reklamacji?" → text only, 0 audit rows (AC-47).
   - `analytics-answer`: "Ilu dostawców ma produkty w bazie?" (or another question with an SQL-checkable answer) → one `runSql` tool part, 1 audit row status ok, the answer text contains the number computed by your own SQL in the test.
   - `analytics-correction`: a question that leads to an SQL error and a corrected attempt → audit rows with attempts 1..2, the first not ok, the last ok (the spec row's Red: "replay with SQL error → corrected attempt → audit rows 1..2"). If the real model does not produce an error naturally, steer it with the question (for example by naming a column that does not exist: "policz zamówienia według kolumny order_status") and say so.
   - `analytics-show-sql`: a follow-up "pokaż SQL" in the same session after `analytics-answer` → the text contains the exact `sql` of the earlier tool call (AC-48).
   - Unit-level (no model): the correction cap — call the tool's execute 3 times with failing SQL → third returns `limit` and is not executed (2 audit rows).
   - 400 on missing id / message, 0 fetch calls.
2. Run `npx vitest run --project integration tests/integration/analytics` → Red (module missing). Keep the output.
3. Implement. Capture: `npm run test:capture -- analytics` (real calls; expected cost < $0.05). Replay green. Never edit recordings by hand.
4. `npx vitest run --project unit`, `npx vitest run --project integration`, `npm run typecheck`, `npm run lint`.
5. Real check: start `npm run dev -- -p 3700` with `$env:DATABASE_PATH` pointing to a fresh copy you make with `npm run db:setup` into `%TEMP%` (do not touch `data/lab.db`), send one request with `curl.exe` and show the first stream lines. Stop the server.

## Concurrent work
None in parallel. T29 (UI) follows and will consume your route.

## Rules
Do not run git commands. Do not edit package.json. Never create, read or print `.env*` files or keys; recordings must not contain `Authorization` or `sk-or-`. Do not run `npm run test:preflight` separately (capture runs it). Do not run eval or Playwright. If the spec and code disagree, stop and report.

**Finish with:** changed files, Red output, capture cost (ledger), Green output, typecheck/lint, the real curl excerpt, and anything the model did differently from the scenario intent.
