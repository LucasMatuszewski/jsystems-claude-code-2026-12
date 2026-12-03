# Brief T19 — Case view: chat, decision panel, decision bar (issue #22)

**Outcome:** `/cases/[id]` renders the stored case server-side (first proposal message in the initial HTML), a streaming case chat with photo upload and tool traces, the decision panel (rules, Jev, flags, routing reasons, photo, image description), the decision bar (confirm / override), "Oceń ponownie" and the closed state.

**Read first:** `app/AGENTS.md`; `docs/ADR/004-frontend.md` §3.2 (`/cases/[id]` row), §3.4 (part mapping — binding), §3.5, D-401, TAC-004-02…04; `docs/PRD.md` §4.4, §4.5, §4.9, §4.10, §9.3, AC-24, AC-39…41; `docs/design-guidelines.md`. Existing code (do not modify): `src/server/db/read-queries.ts` (`getCaseDetail` — read its return type), `src/lib/labels` (`formatRoutingReason`, `formatProbability`, all labels), `src/lib/schemas`, API routes `POST /api/cases/{id}/chat` (T15, AI SDK UI message stream, body `{ id, message }`), `POST /api/cases/{id}/decision` (T16: read `src/app/api/cases/[id]/decision/handler.ts` for body and errors), `POST /api/cases/{id}/assessments {mode:'reassess'|'retry'}` (T14, NDJSON), `GET /api/cases/{id}/photos/{photoId}?variant=`. shadcn chat components in `src/components/ui/` (message-scroller, message, bubble, input-group, attachment, trace, code-block) and Streamdown — read their exports before use, do not edit them.

Paths relative to `app/`.

## Editable files
`src/app/cases/[id]/**`, `src/components/chat/**`, `src/components/decision/**`, `tests/e2e/case-view.spec.ts`. You may remove the `as Route` cast for `/cases/${id}` in `src/components/cases/case-table.tsx` once the route exists (only that cast).

## Requirements
- `page.tsx` (server, `force-dynamic`, async `params`): `getCaseDetail`; `notFound()` when missing; two-column grid (chat ~2/3, panel ~1/3). Pass stored messages as `initialMessages` and render them server-side (TAC-004-02).
- `CaseChat` (client) exactly per ADR-004 §3.4: `useChat` with `DefaultChatTransport` + `prepareSendMessagesRequest` sending `{ id, message }`; MessageScroller structure; part mapping text → Streamdown, file → Attachment, `tool-*` → Trace (running / "Sprawdzono: …" collapsible with CodeBlock JSON / error); proposal messages headed "Propozycja decyzji #n"; input with one image attachment, send on Enter, disabled when closed or streaming; "Agent analizuje…" while submitted; error → "Wyślij ponownie". Never render reasoning parts.
- `DecisionPanel`: case summary (type, order, product, dates), photo (model variant, link to original), image description, rule results (Polish rule names, result, values), known issue box, Jev rows (label, value tak/nie/option, probability via `formatProbability`, threshold, badge "niska pewność"), flags, routing reasons via `formatRoutingReason`; previous assessments collapsed; stage error banner for `analysis_error` with "Spróbuj ponownie" (retry NDJSON, then `router.refresh()`).
- `DecisionBar`: proposed decision; `Zatwierdź` rendered **only** when status = `ready_to_confirm` (TAC-004-03); `Zmień decyzję` inline form (radio decision + note ≥ 10 chars with live counter, Polish errors from the API); success → toast + `router.refresh()`. `ReassessButton` "Oceń ponownie" (hidden when closed or analysing) → NDJSON progress inline → `router.refresh()`, chat re-keyed by assessment count.
- Closed state: final decision, source (AI / człowiek), note, time; chat input disabled; no decision buttons.
- Status badge reuses `src/components/cases/status-badge.tsx`. All text Polish; no English enum codes rendered (TAC-004-04).

## TDD steps
1. `tests/e2e/case-view.spec.ts` (Playwright, real stack): seed cases on `data/e2e-t19.db` through a small setup script using `createCaseRepository` + stored stage outputs and a stored proposal message (no model calls): a `requires_human` case → `Zatwierdź` absent, `Zmień decyzję` present; a `ready_to_confirm` case → `Zatwierdź` present; the server HTML of the page (`request.get`) contains the first message text; a closed case → input disabled. Dev server on port 3500 with `DATABASE_PATH=data/e2e-t19.db`; temporary Playwright config in `%TEMP%`. Red first; report.
2. Implement. 3. Green spec.
4. Real check: on a case created by a real pipeline run (create one with `curl.exe` to `POST /api/cases` per the T14 brief, ≈ $0.02), open `/cases/{id}`, ask "Jakie wcześniejsze reklamacje miał ten klient?" and wait for the streamed reply with a tool trace, then override with a note; Playwright CLI screenshots at 1440×900 into `%TEMP%\t19\` (initial view, chat with trace, closed state). 5. `npm run typecheck`, `npm run lint`, `npm run build`. Stop every server you started.

## Rules
Docs: Context7 MCP `/vercel/ai` v7 (`useChat`, `DefaultChatTransport`, UI message parts) — ctx7 CLI quota exhausted. Never create/read/print `.env*` or keys. Do not commit/stage, do not edit `package.json`, `src/components/ui/**`, `src/lib/**`, `src/server/**`, `src/app/api/**`. If an API does not match this brief, stop and report. Concurrent workers are listed in the dispatch message.

**Report back:** files, Red/Green outputs, screenshot paths, real chat excerpt, build/typecheck/lint.
