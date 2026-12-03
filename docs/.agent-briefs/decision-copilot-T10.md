# Brief T10 — Real-call recorder, replay, preflight, cost cap (issue #13)

**Outcome:** `npm run test:capture` records real model HTTP exchanges; integration tests replay them with a fingerprint check; `npm run test:preflight` fails without key, with a rejected key, or with remaining credit below the cap; a cost ledger stops real calls at `TEST_COST_CAP_USD`; Vitest has projects `unit`, `integration`, `eval`.

**Read first:** `docs/ADR/006-testing.md` (whole, especially §3.1, §3.2, §5, TAC-006-01/02); `docs/ADR/001-ai-llm-integration.md` §3.1 (`fetch` seam); `docs/ADR/002-decision-pipeline-jev.md` §3.3 (Jev cost fields: `usage.cost`, `usage.is_byok`, `usage.cost_details.upstream_inference_cost`); `app/AGENTS.md`. Frozen: `src/server/config` (`parseConfig`, `testCostCapUsd`).

Paths relative to `app/`.

## Editable files
`tests/support/recorder/**`, `tests/support/cost-ledger/**`, `src/server/cost-ledger/**` (new — see below), `tests/unit/recorder/**`, `tests/integration/recorder/**`, `tests/recordings/recorder-selftest.json` (produced only by capture), `scripts/test-preflight.mjs`, `scripts/test-capture.mjs`, `scripts/test-cost-summary.mjs`, `vitest.config.ts`, and the `"scripts"` block of `package.json` only (no dependency changes).

## Design (binding)
**Cost ledger** — `src/server/cost-ledger/index.ts` (plain TS, no `server-only`, so both the app server and tests use it):
- Active only when env `COST_LEDGER_FILE` is set (production never sets it). File JSON: `{ runId, capUsd, createdAt, entries: [{ at, kind: 'llm'|'jev', url, model, costUsd }] }`.
- `costFromResponse(url, bodyText)`: OpenRouter chat completion JSON → `usage.cost`; SSE text → the last `usage.cost` found in `data:` events; Jev Decisions JSON → `usage.is_byok ? usage.cost_details.upstream_inference_cost : usage.cost`; unknown → 0 (and record `costUnknown: true`).
- `withCostLedger(fetchImpl)`: returns a `fetch` that, for URLs on `openrouter.ai` (except `/api/v1/key`), reads the ledger, throws `Error('przekroczono limit kosztu testów (X USD)')` **before** the call when the sum ≥ cap, otherwise calls, clones the response, adds the cost entry (file append under a simple lock: write temp + rename, retry on EBUSY), and returns the original response. Must work with streamed responses (read the clone fully in the background, do not delay the caller's stream).
- `ledgerTotal(file)`.
- The app's provider factory (T12) and Jev client (T11) will wrap their default `fetch` with `withCostLedger` when `COST_LEDGER_FILE` is set; E2E (T22) passes `COST_LEDGER_FILE` to the web server. You only implement and test the module.

**Preflight** — `scripts/test-preflight.mjs` (Node ESM, no TS): key from `process.env.OPENROUTER_API_KEY`; missing/empty → print `Brak OPENROUTER_API_KEY – testy wymagają prawdziwych endpointów`, exit 1 (TAC-006-01: < 10 s, no network). `GET https://openrouter.ai/api/v1/key` with Bearer; non-200 → print status, exit 1 (never print the key). If `data.limit_remaining` is a number < cap → exit 1 with a Polish message. Cap = `TEST_COST_CAP_USD` or 1.00. Creates the ledger file `<os.tmpdir()>/decision-copilot-ledger.json` with a fresh runId (overwrites the previous run), prints its path and the cap. Every real-call process in the run finds the ledger at that fixed path: `vitest.config.ts` sets `process.env.COST_LEDGER_FILE` to it for eval/integration-capture runs **only if the file exists and is younger than 6 h**; otherwise eval/capture setup throws "Uruchom npm run test:preflight".

**Recorder** — `tests/support/recorder/index.ts`:
- `modelFetch(scenario: string): { fetch: typeof fetch; done(): Promise<void> }`. Mode from env `RECORD_MODE` (`capture` | default `replay`).
  - capture: real `globalThis.fetch` wrapped with `withCostLedger`; records every exchange; `done()` writes `tests/recordings/<scenario>.json`.
  - replay: loads the file (missing → fail "brak nagrania <scenario> – uruchom npm run test:capture"); for each call, computes the fingerprint and compares with the next recorded exchange in order → mismatch throws `nagranie nieaktualne – uruchom npm run test:capture (<scenario>, wymiana N: <first differing field>)`; returns a `Response` with recorded status, headers and body (SSE bodies as a `ReadableStream` that yields the exact recorded text in a few chunks); `done()` fails if recorded exchanges were not used.
- File format: `{ scenario, capturedAt, appCommit (git rev-parse --short HEAD at capture), exchanges: [{ request: { method, url, headers (no authorization, cookie, x-api-key), body }, response: { status, headers (no set-cookie), body, bodyKind: 'json'|'sse'|'text' }, latencyMs, model, jevSnapshot? }] }`. Request body: parsed JSON with every base64 image replaced by `{ sha256, bytes, mediaType }` — detect `data:image/...;base64,` URLs anywhere in strings and Jev `assets.*.data_base64`.
- Fingerprint (normalised, ADR-006 §3.1): URL path, `model`, for chat completions: `messages[].role` + text content + image hashes, tool names, `response_format` schema hash; for Jev: question keys + question objects, `state` (JSON), asset hashes. Before comparing, replace UUIDs (`[0-9a-f]{8}-[0-9a-f]{4}-…`) with `<uuid>` and AI SDK ids (`msg_[A-Za-z0-9]+`, `call_[A-Za-z0-9]+`) with placeholders; ignore `session_id`, `x-session-id`, `stream_options`, `user`.
- `scanSecrets(text)`: true if it contains `sk-or-` or `authorization` (case-insensitive header key) — used by a unit test over every file in `tests/recordings/` and `tests/captures/`.

**Capture runner** — `scripts/test-capture.mjs`: runs preflight, then `npx vitest run --project integration [filters...]` with `RECORD_MODE=capture`; `npm run test:capture -- jev` passes `jev` as a Vitest file filter.

**Vitest projects** (`vitest.config.ts`, keep the `@` alias): `unit` (`tests/unit/**/*.test.ts`, node), `integration` (`tests/integration/**/*.test.ts`, node, `testTimeout` 30 000 in replay and 180 000 in capture), `eval` (`tests/eval/**/*.test.ts`, node, `testTimeout` 180 000, `maxConcurrency` 4, `fileParallelism` false). Set `passWithNoTests: true` per project only while a project has no files (the eval project gets files in T21). Silence the ESM/CJS warning by renaming to `vitest.config.mts` only if that keeps everything working (then update nothing else — vitest finds it automatically); otherwise leave it.

**Scripts block**: `"test:capture": "node scripts/test-capture.mjs"`, `"test": "npm run test:preflight && vitest run && playwright test && node scripts/test-cost-summary.mjs"`. `test-cost-summary.mjs` prints the ledger total and entry count per kind/model.

## TDD steps
1. Failing unit tests (no network: build `Response` objects and a fake *transport* function only for the recorder's own plumbing — real model bodies come only from the self-test recording below): replay with a changed request body fails with "nagranie nieaktualne"; unused exchange fails in `done()`; base64 image replaced by `{sha256, bytes, mediaType}`; UUID normalisation makes two requests with different case ids match; secret scan flags `sk-or-x` and an `Authorization` header; ledger at cap blocks the next call with "przekroczono limit kosztu testów"; BYOK cost read from `cost_details.upstream_inference_cost`; SSE cost parsing; preflight without key exits 1 in < 10 s with the exact message (spawn the script with an env lacking the key).
2. Red (report), 3. implement, 4. green: `npm run test:unit -- tests/unit/recorder`.
5. **Self-test with a real recording** — `tests/integration/recorder/selftest.test.ts`: one short real OpenRouter chat call via plain `fetch` to `https://openrouter.ai/api/v1/chat/completions` (model `openai/gpt-6-luna`, `max_tokens` 16, `usage: { include: true }`, message "Odpowiedz jednym słowem: tak"), through `modelFetch('recorder-selftest')`; asserts status 200 and a non-empty `choices[0].message`. Run `npm run test:preflight` then `npm run test:capture -- recorder` (one real call, ~$0.0001) to create `tests/recordings/recorder-selftest.json`, then `npx vitest run --project integration tests/integration/recorder` in replay mode → green. Never hand-write or edit that file.
6. `npm run typecheck`, `npm run lint`.

## Rules
Docs: Context7 MCP tools (ctx7 CLI quota exhausted) or vendor pages. The key is a Windows user env var already present in `process.env`; never print it, never create/read `.env*`. Do not commit/stage. No `msw`, `nock`, `vi.mock` of `ai`/provider/Jev modules. Report PRD/ADR disagreements instead of deciding. Concurrent workers are listed in the dispatch message.

**Report back:** files, Red excerpt, Green counts, capture + replay outputs, ledger total, typecheck/lint.
