# ADR: Hardware Service Decision Copilot — Main Architecture

**Date:** 2026-12-03
**Status:** Accepted
**PRD:** [docs/PRD.md](../PRD.md)

---

## 1. Overview

This ADR set turns the PRD for the Hardware Service Decision Copilot (PoC) into implementable technical decisions. The application is a single Next.js (App Router, TypeScript strict) project in `app/` that:

1. accepts a case form with one photo,
2. compresses the photo, gets a description from a multimodal LLM,
3. runs deterministic rules in code (dates, windows, order status, known-issue classification),
4. asks the Jev decision model (`typesafe/jev-1.14`, OpenRouter Decisions API) for typed judgments with probabilities,
5. routes the case in code using configurable thresholds,
6. has a reasoning LLM write the decision proposal (structured output) that becomes the first chat message,
7. continues as a streaming chat (AI SDK 7 `useChat`) with read-only tools,
8. records the human confirm/override and everything in between in a local SQLite file.

Phase 2 (analytics text-to-SQL with code guardrails, override statistics) reuses the same building blocks.

ADR files:

| File | Area |
|---|---|
| `000-main-architecture.md` | This file: component map, stack, contracts, env vars, cross-cutting decisions, diagrams |
| [`001-ai-llm-integration.md`](001-ai-llm-integration.md) | AI SDK 7, OpenRouter provider, vision step, decision agent, chat streaming and tools; evaluation of Chat SDK and Responses API |
| [`002-decision-pipeline-jev.md`](002-decision-pipeline-jev.md) | Rules, Jev Decisions API call, questions and state, thresholds, routing, consistency checks |
| [`003-database.md`](003-database.md) | `node:sqlite`, seed, migrations, app schema, read-only access, SQL guard, indexes, text-to-SQL |
| [`004-frontend.md`](004-frontend.md) | Project initialization, pages, shadcn AI Elements chat, form, panel, design tokens |
| [`005-knowledge-base-and-policies.md`](005-knowledge-base-and-policies.md) | Product cards, policy documents, known-issue table, KB retrieval option comparison |
| [`006-testing.md`](006-testing.md) | Testing strategy: unit, real-endpoint integration, evaluation set, E2E, manual QA |

Decisions taken with the user during this ADR (2026-12-03): separate optional `VISION_MODEL` / `AGENT_MODEL` falling back to `LLM_MODEL`; one request with streamed pipeline stages; one SQLite file; **integration tests replay mocks recorded from real OpenRouter LLM and Jev calls (never written from documentation); the evaluation set, E2E tests and manual QA always call the real endpoints; everything runs by one `npm test`, which fails if the key is missing** (revised 2026-12-03, see D-05); shadcn AI Elements + plain `useChat`; Phase 2 text-to-SQL with code guardrails; Jev receives the compressed photo **and** the image description.

---

## 2. Technology Documentation References

| Library | Context7 ID or official docs | Used for |
|---|---|---|
| Vercel AI SDK 7 (`ai`, `@ai-sdk/react`) | `/vercel/ai` | `generateText` + `Output.object`, `streamText`, `toUIMessageStream`, `createUIMessageStreamResponse`, `useChat`, tools |
| OpenRouter AI SDK provider | `/openrouterteam/ai-sdk-provider` | `createOpenRouter`, reasoning and usage options |
| OpenRouter docs | `/websites/openrouter_ai`, `/openrouterteam/docs`; https://openrouter.ai/docs | Auth, errors, Decisions API (alpha) |
| TypeSafe / Jev docs | `/typesafe-docs/typesafeai`; https://docs.typesafe.ai/llms.txt | Question types (`noul`, `choice`), probabilities, image limits, errors |
| OpenRouter Decisions API reference | https://openrouter.ai/docs/api/api-reference/alphadecisions/submit-a-decisions-request.md | Request/response shape of `POST /api/alpha/decisions` |
| Next.js 16 | `/vercel/next.js` | App Router, Route Handlers, `create-next-app` |
| shadcn/ui + AI Elements | https://ui.shadcn.com/docs/ai-elements | Chat, Message, Prompt Input, Tool, Attachment components |
| Node.js `node:sqlite` | https://nodejs.org/docs/latest-v24.x/api/sqlite.html | `DatabaseSync`, `readOnly`, `setAuthorizer` |
| sharp | https://sharp.pixelplumbing.com/ | Image decode, rotate, resize, JPEG encode |
| Zod 4 | https://zod.dev | Shared validation schemas, structured output schemas |
| Vitest | https://vitest.dev | Unit, integration and evaluation test projects |
| Playwright | https://playwright.dev/docs/intro | E2E tests and manual QA via Playwright CLI |

Versions checked with `npm view` on 2026-12-03: `ai` 7.0.188, `@ai-sdk/react` 4.0.193, `@openrouter/ai-sdk-provider` 3.1.0 (peer `ai ^7`), `next` / `create-next-app` 16.5.0, `zod` 4.6.7, `sharp` 0.35.6 (prebuilt `@img/sharp-win32-x64`), `shadcn` 4.24.0, `tailwindcss` 4.3.5. Node on the course VM: **v24.22.1**, npm 11.19.1, no pnpm.

---

## 3. System Architecture

### Architecture pattern
Modular monolith: one Next.js application serving UI (React Server Components + client components) and the backend (Route Handlers, Node.js runtime). Domain logic lives in framework-independent server modules under `src/server/`, so rules, routing and the SQL guard are unit-testable without Next.js. No separate backend service, no queue, no external database.

### Repository structure
```
app/                              Next.js project root (package.json here)
  AGENTS.md                       Generated by create-next-app, extended with project rules (AI SDK 7 names etc.)
  config/
    decision-thresholds.json      Jev thresholds (committed, tuned on the eval set)
    known-issues.json             Covered/excluded classification per product card (see ADR-005)
  data/                           Git-ignored: lab.db, uploads/
  db/migrations/                  Numbered SQL migrations (ADR-003)
  eval/
    cases.jsonl                   Labelled evaluation set (ADR-006)
    reports/                      Git-ignored evaluation reports
  scripts/                        db-setup, db-migrate, db-reset, test-preflight
  src/
    app/                          Routes: pages and /api route handlers
    components/                   UI (ui/ = shadcn, ai-elements/, case/, form/)
    lib/                          Shared (client+server): zod schemas, Polish labels, formatting
    server/                       Server-only domain modules (see Section 4)
  tests/
    unit/  integration/  eval/  e2e/
    recordings/                   Sanitized real request/response captures replayed by integration tests (ADR-006)
docs/policies/                    returns-policy.md, complaints-policy.md (ADR-005)
docs/ADR/                         This ADR set
course-materials/exercise-data/   Source CSVs, schema.sql, loader, kb/*.md (read-only input)
assets/example-images/            Real photos used by integration, eval and E2E tests
```

### Technology stack

| Layer | Technology | Reason |
|---|---|---|
| Runtime | Node.js 24.22.1 (course VM) | Has stable-enough built-in `node:sqlite` (no ExperimentalWarning printed on 24.22.1), satisfies Next 16 (`>=20.9`) |
| Framework | Next.js 16.5 App Router, TypeScript strict, npm | One deployable for UI + API; Route Handlers support streaming |
| Frontend UI | React 19, Tailwind CSS 4, shadcn/ui, AI Elements (shadcn) | Copy-in streaming chat components over plain `useChat`; tokens map to Tailwind theme |
| AI orchestration | AI SDK 7 (`ai`, `@ai-sdk/react`) | Streaming chat, structured output, tools, multimodal file parts, one API for all LLM calls |
| LLM provider | `@openrouter/ai-sdk-provider` 3.x | Same `OPENROUTER_API_KEY`; typed reasoning/usage options |
| Decision model | Jev `typesafe/jev-1.14` via plain `fetch` to `POST https://openrouter.ai/api/alpha/decisions` | Documented OpenRouter path, no extra SDK, Zod-validated response (ADR-002) |
| Database | SQLite file via built-in `node:sqlite` | No native build tools on Windows Server; read-only mode and authorizer available |
| Images | sharp 0.35 | Prebuilt Windows binaries; resize/convert to JPEG for both models |
| Validation | Zod 4 | One schema per contract, shared by form, route handlers and model outputs |
| Tests | Vitest 3.x/4.x (projects), Playwright | Unit/integration/eval in Vitest, E2E in Playwright, one `npm test` |

---

## 4. Module Structure & Dependencies

| Module (`src/server/...`) | Responsibility | Depends on | Used by |
|---|---|---|---|
| `config` | Reads and validates env vars and JSON config (business date, models, thresholds, limits) at startup; fails fast on invalid values | zod | everything server-side |
| `db/connections` | Creates the **writer** connection and the **reader** connection (read-only + authorizer) | `node:sqlite`, config | repositories, tools, sql-guard |
| `db/case-repository` | The only module that writes: cases, photos, assessments, rule results, Jev judgments, decisions, chat messages, analytics audit log | db/connections (writer) | pipeline, route handlers |
| `db/read-queries` | Fixed parameterized read queries (order with items, customer history, products, categories) | db/connections (reader) | order lookup API, rules, agent tools |
| `images` | Content-type sniffing, validation, EXIF rotate, resize, JPEG encode, storage under `data/uploads` | sharp, config | pipeline, chat route |
| `kb` | Loads `kb/*.md` and `known-issues.json`, maps product id → card, section search | config | rules, agent tools, prompts |
| `policies` | Loads `docs/policies/*.md` for prompt injection | config | vision, jev, agent |
| `rules` | Pure functions: date math, order check, return window, warranty, known-issue classification, hard outcome | none (pure; receives data) | pipeline, eval |
| `llm/vision` | Image description via `generateText` + `Output.object` | AI SDK, provider, prompts | pipeline |
| `jev` | Builds Decisions request (state, questions, asset), calls API with timeout/retry, validates response | config, fetch, zod | pipeline |
| `routing` | Applies hard rules, thresholds, flags and consistency checks → routing + reasons | rules output, jev output, config | pipeline |
| `llm/agent` | Decision proposal (structured) and chat system context; tool definitions | AI SDK, provider, kb, read-queries | pipeline, chat route |
| `pipeline` | Orchestrates stages, persists after every stage, emits stage events | all of the above | `POST /api/cases`, re-assess route |
| `analytics` (Phase 2) | Text-to-SQL agent, SQL guard, worker-thread executor, audit | AI SDK, sql-guard, case-repository | analytics route |
| `sql-guard` (Phase 2) | Single-statement + SELECT-only validation, row limit wrapper, timeout | `node:sqlite`, worker_threads | analytics |

Dependency direction: `app/api` route handlers → `pipeline` / repositories → domain modules (`rules`, `routing`, `jev`, `llm/*`, `images`, `kb`) → `config`, `db/connections`. `rules` and `routing` import nothing from AI SDK, Next.js or the database. Client code imports only `src/lib/*` (marked with no server imports; server modules use the `server-only` package). No circular dependencies.

---

## 5. Data Models

Conceptual; full column list in [ADR-003](003-database.md).

| Entity | Purpose | Key fields | Relations | Persistence |
|---|---|---|---|---|
| Sample data (`products`, `customers`, `orders`, `order_items`, `complaints`) | Provided business data | as in `schema.sql` | — | `data/lab.db`, read-only for the app |
| Case | One complaint or return handled in the app | id (UUID), type, order_id?, order_verified, product_id?, category, model_name, purchase_date_form, purchase_date_effective, reason_category, description, status, final_decision?, decision_source?, override_note?, business_date | has many photos, assessments, chat messages, decisions | `lab.db`, kept indefinitely (PoC) |
| Case photo | Uploaded image | original path, model JPEG path, detected format, size, width/height, source (form/chat) | belongs to case | files in `data/uploads/<caseId>/`, row in DB |
| Assessment | One run of the pipeline (initial, retry, re-assess) | seq, trigger, status, failed_stage, image description, routing, routing reasons, flags, proposal, model ids, Jev snapshot, cost | belongs to case; has rule results and Jev judgments | DB |
| Rule result | One deterministic rule outcome | rule name, result code, values (JSON), hard_outcome | belongs to assessment | DB |
| Jev judgment | One answered question | question key, type, value, probability, threshold, status (confident / low_confidence / refusal) | belongs to assessment | DB |
| Decision | Human action closing a case | action (confirm/override), proposed_decision, final_decision, decision_source, note | belongs to case and assessment | DB |
| Chat message | AI SDK `UIMessage` persisted | id, role, parts (JSON), seq | belongs to case | DB |
| Analytics audit entry (Phase 2) | Every generated SQL | session id, sql, status, reason, row count, truncated, duration, attempt | — | DB |

Enumerations (stored as English codes, displayed with Polish labels from `src/lib/labels`): case type `complaint|return`; decision `accept|reject|partial_refund`; status `analysing|ready_to_confirm|requires_human|waiting_for_information|analysis_error|closed`; decision source `ai|human`.

---

## 6. API / Interface Contracts

All handlers run on the Node.js runtime and set `maxDuration` 120 s for streaming ones. No auth (PRD Out of Scope). Errors use JSON `{ error: { code, message } }` with Polish `message` meant for display.

| # | Method + path | Input | Output | Errors |
|---|---|---|---|---|
| 1 | `GET /api/orders/{orderId}` | path: positive integer | order (id, status, order_date, customer_id), items (product id, name, category, quantity), customer history summary (count, last 5 complaints/returns with date, product, type, category) | 400 invalid id, 404 `ORDER_NOT_FOUND` |
| 2 | `POST /api/cases` | `multipart/form-data`: type, orderId?, orderItemProductId?, category, modelName, purchaseDate (YYYY-MM-DD), reasonCategory, description?, photo (file) | `application/x-ndjson` stream of events: `case-created {caseId}`, `stage {stage, status}` for `image`, `rules`, `jev`, `agent`, `done {caseId, status}` or `error {stage, code, message}` | 400 validation (field-level errors array, no case created), 413 photo > 10 MB, 415 unsupported format |
| 3 | `POST /api/cases/{id}/assessments` | JSON `{ mode: "retry" \| "reassess" }` | same NDJSON stream as #2 | 404, 409 case closed |
| 4 | `GET /api/cases` | query: status?, type? | list rows (PRD AC-43 fields), newest first | 400 invalid filter |
| 5 | `GET /api/cases/{id}` | — | case, photos (URLs), assessments with rule results and Jev judgments, current proposal, decision, flags | 404 |
| 6 | `POST /api/cases/{id}/chat` | AI SDK chat request: `{ id: caseId, message: UIMessage }` (last message only; optional one image file part) | AI SDK UI message stream (`createUIMessageStreamResponse`) | 404, 409 closed, 413/415 photo, 400 invalid message |
| 7 | `POST /api/cases/{id}/decision` | JSON `{ action: "confirm" }` or `{ action: "override", decision, note (≥10 chars) }` | updated case | 409 closed or confirm while `requires_human`/no proposal, 422 validation |
| 8 | `GET /api/cases/{id}/photos/{photoId}` | query `variant=original\|model` | image bytes | 404 |
| 9 | `POST /api/analytics/chat` (Phase 2) | AI SDK chat request `{ id: sessionId, message }` | UI message stream with tool parts `runSql` (sql, rows, truncated) | 400 |
| 10 | `GET /api/stats/overrides` (Phase 2) | query from, to (YYYY-MM-DD) | totals + groupings by type, reason category, product, supplier | 400 |

Pages (Server Components load data directly from repositories, not via these endpoints): `/` → redirect `/cases`; `/cases`; `/cases/new`; `/cases/[id]`; Phase 2 `/analytics`, `/stats/overrides`.

The NDJSON stream of #2/#3 is a plain `ReadableStream` response, not an AI SDK stream: the progress view is not a chat. The pipeline runs to completion even if the client disconnects, because the case state is persisted after each stage and the case page reads it.

---

## 7. Environment Variables

Read only on the server (`src/server/config`) from `process.env`. On the course VM `OPENROUTER_API_KEY` is set as a Windows **user** environment variable; no `.env` file is needed. Optionally, `app/.env.local` (git-ignored) overrides values for local experiments. `.env.example` in the repository root documents every variable. Agents never create, read or print `.env*` files or key values. Every variable except the key has a default, so the app runs with only `OPENROUTER_API_KEY` set. Processes started before the user variable was changed do not see the new value; restart the terminal/app after changing it.

| Variable | Purpose | Required | Example value |
|---|---|---|---|
| `OPENROUTER_API_KEY` | Key for all LLM and Jev calls | Yes | `sk-or-v1-...` |
| `LLM_MODEL` | Default OpenRouter model id | No (default `openai/gpt-6-luna`) | `openai/gpt-6-luna` |
| `VISION_MODEL` | Model for image description; falls back to `LLM_MODEL` | No | `openai/gpt-6-luna` |
| `AGENT_MODEL` | Model for decision proposal and chat; falls back to `LLM_MODEL` | No | `openai/gpt-6-luna` |
| `AGENT_REASONING_EFFORT` | OpenRouter reasoning effort for the agent | No (default `medium`) | `medium` |
| `JEV_MODEL` | Pinned decision model | No (default `typesafe/jev-1.14`) | `typesafe/jev-1.14` |
| `JEV_DECISIONS_URL` | Decisions endpoint | No (default) | `https://openrouter.ai/api/alpha/decisions` |
| `JEV_TIMEOUT_MS` | Per-attempt Jev timeout | No (default 20000) | `20000` |
| `TEST_COST_CAP_USD` | Hard cap on summed provider cost of one `npm test` run (ADR-006 §3.2) | No (default `1.00`) | `1.00` |
| `BUSINESS_DATE` | Date used for every calculation | No (default `2026-07-01`) | `2026-07-01` |
| `DATABASE_PATH` | SQLite file, relative to `app/` | No (default `data/lab.db`) | `data/lab.db` |
| `UPLOADS_DIR` | Photo storage, relative to `app/` | No (default `data/uploads`) | `data/uploads` |
| `ANALYTICS_ROW_LIMIT` (Phase 2) | Max returned rows | No (default 200) | `200` |
| `ANALYTICS_QUERY_TIMEOUT_MS` (Phase 2) | SQL timeout | No (default 5000) | `5000` |

Thresholds are **not** env vars: they live in `app/config/decision-thresholds.json` so tuning on the evaluation set is a reviewed, committed change (ADR-002). `.env.example` lists the optional variables above with their defaults.

---

## 8. Technical Decisions

### D-01 Single Next.js App Router project in `app/`
**Status:** Accepted · **Date:** 2026-12-03
**Context:** The course standard is TypeScript + AI SDK + `useChat`; the PoC needs UI, streaming routes, file upload and local DB on one Windows VM.
**Decision:** One Next.js 16 project (App Router, `src/` dir, npm) in `app/`, domain logic in `src/server/` as plain TypeScript modules.
**Rejected alternatives:**
- Separate Express/Spring backend + Vite SPA: two processes and contracts for a single-user PoC; no benefit here.
- Vercel `chatbot` template (see ADR-001): needs stripping of Auth.js, Postgres, Blob and Gateway; the form-first flow differs.
**Consequences:** (+) one `npm run dev`, shared Zod schemas, streaming built in. (-) Long pipeline runs inside a request handler; acceptable for local PoC.
**Review trigger:** Deploying to serverless with request time limits under 120 s, or more than one concurrent user group.

### D-02 Pipeline as one streamed request with per-stage persistence
**Status:** Accepted · **Date:** 2026-12-03
**Context:** PRD AC-33 targets up to 60 s (reported, not enforced); the user must see stages and be able to retry a failed stage.
**Decision:** `POST /api/cases` creates the case, then runs stages sequentially, writing the assessment after each stage and emitting NDJSON stage events. Retry/re-assess reuse the same orchestrator.
**Rejected alternatives:**
- Background job + polling: needs a job runner or in-process scheduler that survives hot reload; more moving parts.
- Server Actions: no incremental progress streaming for this use.
**Consequences:** (+) simple, observable, resumable from DB state. (-) A server restart mid-pipeline leaves status `analysing`; the case page then offers "Spróbuj ponownie" when an assessment is older than 3 minutes and still `analysing`.
**Review trigger:** Pipeline P95 above 120 s, or multiple app instances.

### D-03 Models: one provider, three roles, explicit model ids
**Status:** Accepted · **Date:** 2026-12-03
**Context:** `.env.example` defines `OPENROUTER_API_KEY` and `LLM_MODEL`; Jev must use the same key.
**Decision:** All LLM calls through `@openrouter/ai-sdk-provider`; `VISION_MODEL` and `AGENT_MODEL` optional, fallback `LLM_MODEL`; Jev pinned `typesafe/jev-1.14` (latest release) via plain fetch. Each assessment stores the exact model ids and the Jev snapshot id returned in the response.
**Rejected alternatives:** a single hard-coded model (no room to tune cost/quality); OpenRouter Responses API (ADR-001).
**Consequences:** (+) reproducible assessments, cheap model swap. (-) Two client paths (AI SDK and fetch) to maintain.
**Review trigger:** AI SDK provider gains a stable typed Decisions API (it exposes an alpha `decisionModel()` today).

### D-04 Deterministic core, models only judge
**Status:** Accepted · **Date:** 2026-12-03
**Context:** PRD: code computes every date and number; Jev never decides alone; a hard rule always wins.
**Decision:** `rules` and `routing` are pure modules; model outputs are inputs to routing, never the routing itself. The agent's proposal is validated in code (decision consistency, dates in text) before display (ADR-002).
**Consequences:** (+) unit-testable boundaries (day 14/15, month 24/25), injection cannot change hard outcomes. (-) Policy changes require code/config changes, not prompt edits.
**Review trigger:** Policies that need natural-language interpretation beyond the four Jev judgments.

### D-05 Recorded-real mocks for integration, real endpoints for eval, E2E and manual QA
**Status:** Accepted (user decision, revised 2026-12-03) · **Date:** 2026-12-03
**Context:** The user first required real endpoints in every model-related test, then revised it: integration tests use mocks, but only mocks recorded from real requests and responses (never written from documentation); E2E and manual QA never mock. The evaluation set tunes Jev thresholds, which is only meaningful on real model output.
**Decision:** `npm test` = preflight (key present + live auth check) → Vitest `unit` (no model calls) → Vitest `integration` (HTTP-level replay of recordings captured from the real OpenRouter chat and Decisions endpoints) → Vitest `eval` (real endpoints) → Playwright E2E (real stack, real endpoints). Recordings are created only by `npm run test:capture`, which calls the real endpoints and stores sanitized request/response pairs with capture metadata; a replay whose outgoing request no longer matches its recording fails with "nagranie nieaktualne – uruchom npm run test:capture". Missing key = failure, never skip. Details in ADR-006.
**Rejected alternatives:** real endpoints in integration tests (first decision; revised by the user: slow, costly, non-deterministic for code-path tests); hand-written mocks from documentation (forbidden by `AGENTS.md`); separate `npm run eval` (risk that the cheaper command becomes the habit).
**Consequences:** (+) integration tests are fast and deterministic yet shaped by real responses; model behaviour is still proven by eval and E2E on every `npm test`. (-) Recordings must be re-captured after prompt, schema or model changes; `npm test` still costs tokens (eval + E2E). This matches the root `AGENTS.md` test table (integration mocks only the external LLM API; E2E mocks nothing).
**Review trigger:** Token cost per `npm test` above an agreed budget, or flaky failure rate above 10 % over 5 runs.

---

## 9. Diagrams

### 9.1 Architecture / Component Diagram
```mermaid
flowchart LR
  subgraph Browser
    P1[/cases list/]
    P2[/cases/new form + progress/]
    P3[/cases/:id chat + decision panel/]
    P4[/analytics - Phase 2/]
  end
  subgraph NextJS["Next.js app (Node.js runtime)"]
    API1[GET /api/orders/:id]
    API2[POST /api/cases<br/>POST /api/cases/:id/assessments<br/>NDJSON stages]
    API3[POST /api/cases/:id/chat<br/>UI message stream]
    API4[POST /api/cases/:id/decision]
    API5[POST /api/analytics/chat]
    PIPE[pipeline]
    IMG[images - sharp]
    RUL[rules - pure]
    JEV[jev client]
    ROUT[routing - pure]
    VIS[llm/vision]
    AGT[llm/agent + tools]
    KB[kb + policies]
    REPO[(case-repository<br/>writer connection)]
    RQ[(read-queries<br/>read-only connection)]
    GUARD[sql-guard + worker]
  end
  DB[(data/lab.db<br/>sample + app tables)]
  FS[(data/uploads)]
  OR[OpenRouter<br/>/api/v1 chat completions]
  DEC[OpenRouter<br/>/api/alpha/decisions<br/>Jev 1.13]
  P2 --> API1 & API2
  P3 --> API3 & API4
  P4 --> API5
  API2 --> PIPE
  PIPE --> IMG --> FS
  PIPE --> VIS --> OR
  PIPE --> RUL
  PIPE --> JEV --> DEC
  PIPE --> ROUT
  PIPE --> AGT --> OR
  PIPE --> REPO
  API3 --> AGT
  AGT --> RQ
  AGT --> KB
  RUL --> KB
  API1 --> RQ
  API4 --> REPO
  API5 --> GUARD --> DB
  REPO --> DB
  RQ --> DB
```

### 9.2 Data Flow Diagram
```mermaid
flowchart TD
  F[Form fields + photo] --> V{Zod validation}
  V -- invalid --> E400[400 field errors]
  V -- valid --> C[Case row status=analysing]
  F --> S[sharp: sniff format, rotate, resize, JPEG]
  S --> U[uploads: original + model.jpg]
  O[(orders, order_items, products)] --> R
  C --> R[rules: effective purchase date, days, warranty end, order check, known issue]
  K[known-issues.json + kb card] --> R
  U --> VI[vision LLM: structured image description]
  VI --> J
  R --> J[Jev state + questions + photo asset]
  H[(customer complaint history)] --> J
  J --> JR[Jev answers + probabilities]
  R --> RT[routing: hard rules, thresholds, flags]
  JR --> RT
  RT --> A[agent: structured proposal + Polish markdown]
  PO[policies md] --> A
  A --> CC{consistency check in code}
  CC --> AS[(assessment, rule_results, jev_judgments)]
  CC --> M[(chat_messages: first assistant message)]
  M --> CH[chat stream with tools]
  CH --> M
  AS --> D[human confirm / override]
  D --> DS[(decisions, case.final_decision)]
```

### 9.3 Sequence Diagrams

#### Decision flow: formularz → analiza zdjęcia → reguły → Jev → decyzja LLM → czat
```mermaid
sequenceDiagram
  autonumber
  actor SA as Support agent
  participant UI as CaseForm / PipelineProgress (client)
  participant OA as GET /api/orders/:id
  participant CA as POST /api/cases
  participant PL as pipeline
  participant IM as images (sharp)
  participant VL as Vision LLM (OpenRouter)
  participant RU as rules
  participant JV as Jev /api/alpha/decisions
  participant RO as routing
  participant AG as Decision agent LLM
  participant DB as case-repository / SQLite
  participant CV as /cases/:id (useChat)
  participant CH as POST /api/cases/:id/chat

  SA->>UI: enter order number
  UI->>OA: fetch order
  OA-->>UI: order, items, history (or 404)
  SA->>UI: fill fields, attach photo, "Analizuj sprawę"
  UI->>CA: multipart form
  CA->>CA: Zod validate, size/format check
  CA->>DB: insert case (analysing), assessment #1
  CA-->>UI: case-created {caseId}
  CA->>PL: run(caseId)
  PL->>IM: sniff, rotate, resize ≤1568 px, JPEG ≤1 MB
  IM->>DB: photo rows + files
  PL->>VL: generateText(Output.object) image + complaint/return prompt
  VL-->>PL: image description
  PL->>DB: save stage image
  PL-->>UI: stage image done
  PL->>RU: evaluate(order, purchase date, business date, known issue)
  RU-->>PL: rule results + hard outcome
  PL->>DB: save rule results
  PL-->>UI: stage rules done
  PL->>JV: state + 5 questions + photo asset
  JV-->>PL: answers with probabilities
  PL->>DB: save Jev judgments
  PL-->>UI: stage jev done
  PL->>RO: route(rules, jev, flags)
  RO-->>PL: routing + reasons
  PL->>AG: generateText(Output.object) with rules, Jev, image, form, policy
  AG-->>PL: proposal + markdown
  PL->>RO: consistency check(proposal)
  RO-->>PL: final routing (+ conflict)
  PL->>DB: save proposal, first assistant UIMessage, case status
  PL-->>UI: done {caseId, status}
  UI->>CV: navigate /cases/:id
  CV->>DB: (server component) load case + messages
  CV-->>SA: first message + decision panel
  SA->>CV: question in chat
  CV->>CH: {id: caseId, message}
  CH->>DB: load case context + history
  CH->>AG: streamText(instructions, messages, tools, isStepCount(5))
  AG-->>CH: tool calls (lookupOrder, lookupComplaintHistory, searchProductCards) and text
  CH-->>CV: UI message stream
  CH->>DB: onEnd save messages
```

#### Error path: Jev unavailable, agent still runs
```mermaid
sequenceDiagram
  participant PL as pipeline
  participant JV as Jev
  participant RO as routing
  participant AG as agent
  participant DB as SQLite
  PL->>JV: request (attempt 1)
  JV-->>PL: 503
  PL->>JV: retry with backoff (max 2 retries, honour Retry-After)
  JV-->>PL: 503
  PL->>DB: jev stage failed, flag JEV_UNAVAILABLE
  PL->>RO: route(rules, jev = null)
  RO-->>PL: requires_human (reason: Ocena Jev niedostępna)
  PL->>AG: proposal with note "Ocena Jev niedostępna"
  AG-->>PL: proposal
  PL->>DB: status requires_human
```

#### Human decision
```mermaid
sequenceDiagram
  actor SA as Support agent
  participant CV as Case view
  participant DA as POST /api/cases/:id/decision
  participant DB as SQLite
  SA->>CV: Zatwierdź
  CV->>DA: {action: confirm}
  DA->>DB: check status = ready_to_confirm and proposal exists
  DB-->>DA: ok
  DA->>DB: insert decision (ai), case closed
  DA-->>CV: closed case
  SA->>CV: Zmień decyzję (reject, note)
  CV->>DA: {action: override, ...}
  DA-->>CV: 409 already closed
```

---

## 10. Testing Strategy

Full strategy in [ADR-006](006-testing.md). Summary:

| Layer | Type | Scope | Tools |
|---|---|---|---|
| Unit | No network | rules, date math, routing, consistency check, SQL guard, image processing on real example photos, config parsing, label maps | Vitest |
| Integration | Replay of recordings captured from the real OpenRouter LLM and Jev endpoints | pipeline end-to-end in-process on a temporary DB copy; chat route with tools; error paths | Vitest |
| Evaluation | Real models | ≥30 labelled cases from `eval/cases.jsonl`, per-category report, gates | Vitest (eval project) |
| E2E | Real stack, real models | one complaint, one return, one blocked `DROP TABLE` attempt | Playwright |
| Manual QA | Real app | Playwright CLI screenshots vs brand reference | Playwright CLI |

### Technical acceptance criteria
- TAC-01: `npm test` in `app/` runs unit, integration (recorded-real replay), eval (real) and E2E (real) in one command and exits non-zero when `OPENROUTER_API_KEY` is missing or rejected by OpenRouter.
- TAC-02: `npm run build` completes with TypeScript `strict: true` and zero ESLint errors.
- TAC-03: `npm run db:setup` on a clean checkout creates `data/lab.db` with 60 products, 800 customers, 5042 orders, 6880 order items, 435 complaints and all app tables.
- TAC-04: No file under `src/server/rules` or `src/server/routing` imports `ai`, `next`, `node:sqlite` or `fetch`.
- TAC-05: The only module that opens the writer connection is `db/case-repository` (checked by a unit test that scans imports).
- TAC-06: Every assessment row stores vision model id, agent model id, Jev snapshot id and Jev cost.
- TAC-07: No response body or client bundle contains `OPENROUTER_API_KEY` (E2E checks network responses and the built client chunks).
