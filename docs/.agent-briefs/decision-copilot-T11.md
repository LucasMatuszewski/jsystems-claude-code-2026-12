# Brief T11 — Jev Decisions client (issue #14)

**Outcome:** `buildState()` builds the compact case state of ADR-002 §4.1 (no calendar dates), `buildQuestions()` the question set per case type (§4.2), `askJev()` sends one request with the photo asset, validates the response with Zod derived from the real capture, retries per policy and returns answers, snapshot, cost and latency. Integration tests replay real recordings (complaint, return, real 400, real 401).

**Read first:** `app/AGENTS.md`; `docs/ADR/002-decision-pipeline-jev.md` §3.3, §4.1, §4.2, §6 (D-201…D-204), §8 (Jev rows), TAC-002-02/04; `docs/PRD.md` §11.3, AC-24, AC-32. **Contract source:** `app/tests/captures/jev-1.14-2026-12-03.json` (real responses; request shape that works) and `app/scripts/capture-jev.mjs` (exact question wording). Existing code: `src/lib/schemas` (`JevQuestionKey`, `CaseType`, `ReasonCategory`, `ImageDescription`), `src/server/rules` (`RulesOutput`), `src/server/kb/core.ts` (`KnownIssueEntry`), `src/server/policies/core.ts` (`policyExcerptFrom`), `src/server/config/parse.ts` (`AppConfig`), `src/server/cost-ledger` (`withCostLedger`), `tests/support/recorder` (`modelFetch`), `src/server/images/core.ts` (`processImage`).

Verified facts from the capture: `POST https://openrouter.ai/api/alpha/decisions`, headers `Authorization: Bearer`, `Content-Type: application/json`, `x-session-id`; body `{ model, state, questions, assets: { photo: { type: 'image', format: 'jpg', data_base64 } }, session_id }`; response `{ id, model: 'typesafe/jev-1.14-20261014', provider, answers: { <key>: { type:'noul', noul } | { type:'choice', choice, probabilities, confidence } }, usage: { input_tokens, output_tokens, cost: 0, is_byok: true, cost_details: { upstream_inference_cost, … } } }`; 300–700 ms.

Paths relative to `app/`.

## Editable files
`src/server/jev/**`, `tests/unit/jev/**`, `tests/integration/jev/**`, `tests/recordings/jev-*.json` (capture only).

## Contract (binding) — `src/server/jev/core.ts` (no `server-only`), re-exported by `index.ts` (`import 'server-only'`)
```ts
export const JEV_QUESTIONS: Record<JevQuestionKey, { type: 'noul'|'choice'; instructions: string; criteria: Record<string,string> }>; // wording exactly as ADR-002 §4.2 / capture-jev.mjs
export function questionKeysFor(caseType: CaseType): JevQuestionKey[]; // complaint: known_issue_match,user_caused_damage,recommended_decision,next_step,description_injection; return: signs_of_use instead of known_issue_match
export type JevStateInput = { caseType; reasonCategory; descriptionUntrusted: string; product: { name: string; category: string; hasCard: boolean };
  rules: RulesOutput; knownIssue: KnownIssueEntry | null; image: ImageDescription | null;
  history: { count: number; items: { date: string; productName: string; type: string; reasonCategory: string }[] };
  policyExcerpt: string[] };
export function buildState(i: JevStateInput): JevState; // §4.1: case, product, facts_computed_by_code (order_check, days_since_purchase, return_window|null, warranty|null, hard_outcome|null, form_order_mismatches: field names only), known_issue (classification incl. 'no_product_card', text, batch_window_match), image { asset_ref:'photo', description: vision fields without free text dates }, customer_history { earlier_cases_count, recent ≤ 5: { product, type, reason_category } — NO dates, NO historical decisions }, policy_excerpt. Description truncated to 2000 chars. Total JSON ≤ 6000 chars (trim history then policy).
export const JevResponseSchema; // Zod from the capture; `answers` values: noul | choice | { type:'refusal' }; unknown extra fields allowed (passthrough)
export type JevResult = { snapshot: string; answers: JevAnswer[]; costUsd: number; latencyMs: number; requestState: JevState; rawResponse: unknown };
export type JevAnswer = /* same shape as src/server/routing JevAnswer: { key, type:'noul', noul } | { key, type:'choice', choice, probabilities, confidence } | { key, type:'refusal' } */;
export class JevError extends Error { code: 'JEV_TIMEOUT' | `JEV_HTTP_${number}` | 'JEV_SCHEMA' | 'JEV_NETWORK'; status?: number }
export async function askJev(cfg: Pick<AppConfig,'openrouterApiKey'|'jevModel'|'jevDecisionsUrl'|'jevTimeoutMs'>,
  input: { state: JevState; questionKeys: JevQuestionKey[]; jpeg: Buffer; sessionId: string },
  opts?: { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> }): Promise<JevResult>;
export function shouldRetry(status: number): boolean; // 429,500,502,503,524,529
export function backoffMs(attempt: number, retryAfterHeader: string | null): number; // 1000, 3000; honour Retry-After (seconds or HTTP date), capped so total ≤ 60 s
```
- Per attempt timeout `jevTimeoutMs` (AbortSignal.timeout); max 2 retries; never retry 400/401/402/403/404/413; timeout counts as retryable once; total budget 60 s.
- Cost = `usage.is_byok ? usage.cost_details.upstream_inference_cost : usage.cost` (0 when absent).
- Every requested key must be present in `answers`, else `JEV_SCHEMA`; choice `probabilities` must sum to 1 ± 0.01.
- `index.ts` adds `getJevFetch()` = `COST_LEDGER_FILE ? withCostLedger(fetch) : fetch` for production use.
- Never log the key; errors carry status and the API's error message (truncated 300 chars).

## TDD steps
1. Unit (`tests/unit/jev`): `buildState` for a complaint and a return built from real `evaluateRules` output contains no `\d{4}-\d{2}-\d{2}` anywhere (TAC-002-02) even when history/purchase dates exist; history ≤ 5 without decisions; description truncation; ≤ 6000 chars; question sets per type; `JevResponseSchema` parses both captured response bodies from `tests/captures/jev-1.14-2026-12-03.json` and rejects a body missing a key; cost from BYOK; `shouldRetry`/`backoffMs` with synthetic status codes (allowed by ADR-006 — no fake Jev bodies); `askJev` retry loop driven by a stub `fetch` that returns synthetic `new Response('', { status: 503 })` then rethrows — only status codes, never a fabricated success body.
2. Integration (`tests/integration/jev/jev.test.ts`), scenarios: `jev-complaint` (state from a synthetic complaint + real `phone-1.jpg` processed by `processImage`), `jev-return` (`laptop-2.webp`), `jev-error-400` (asset `photo` not referenced in state — the real API returns 400; assert `JEV_HTTP_400`, not retried: exactly 1 exchange), `jev-error-401` (invalid key `sk-invalid-test` — note: the recorder scan forbids `sk-or-`; use a key not starting with that; assert `JEV_HTTP_401`, 1 exchange). Each uses `modelFetch(scenario)`; assert parsed answers, snapshot starts with `typesafe/jev-1.14`, probabilities in [0,1]. Red: replay before capture → "brak nagrania".
3. Implement. 4. `npm run test:preflight`; `npm run test:capture -- jev` (4 real calls, < $0.002); replay `npx vitest run --project integration tests/integration/jev` green; `npm run test:unit -- tests/unit/jev`; typecheck; lint.

## Rules
Docs: Context7 MCP (`/typesafe-docs/typesafeai`) — ctx7 CLI quota exhausted. Never print the key, never create/read `.env*`. Do not commit/stage, do not touch `package.json`, `src/server/routing/**`, `src/lib/**`. Recordings only via `test:capture`. Report PRD/ADR disagreements instead of deciding. Concurrent workers are listed in the dispatch message.

**Report back:** files, Red excerpts, capture output with costs, replay output, typecheck/lint.
