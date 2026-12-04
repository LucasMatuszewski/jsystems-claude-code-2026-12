# Implementation Plan — Hardware Service Decision Copilot (PoC)

> **Status: APPROVED by the user on 2026-12-03.** Execution starts in a new session with T00. Pushes still need an explicit user OK at T26 and T32; merging is done by the human.

| | |
|---|---|
| Plan name | `decision-copilot` |
| Created | 2026-12-03 |
| Orchestrator | Claude Opus 5.5 (this session) |
| Requirements | [PRD](../PRD.md) (phases and confirmed business rules: §12), acceptance criteria [PRD §6](../PRD.md) |
| Architecture | [ADR-000](../ADR/000-main-architecture.md), [001](../ADR/001-ai-llm-integration.md), [002](../ADR/002-decision-pipeline-jev.md), [003](../ADR/003-database.md), [004](../ADR/004-frontend.md), [005](../ADR/005-knowledge-base-and-policies.md), [006](../ADR/006-testing.md) |
| Design | [design-guidelines.md](../design-guidelines.md), [design-tokens.json](../../assets/design-tokens.json), [homepage.png](../../assets/homepage.png) |
| Repo rules | [AGENTS.md](../../AGENTS.md) |
| Branch / PR | `app-implementation` → PR [LucasMatuszewski/jsystems-claude-code-2026-12#2](https://github.com/LucasMatuszewski/jsystems-claude-code-2026-12/pull/2), which grows into the whole-application PR |

---

## 1. Baseline (inspected 2026-12-03)

**What exists**
- `app/` contains only `README.md` (course checklist). No `package.json`, source, tests, entry points or lockfile.
- Docs: `docs/PRD.md`, `docs/ADR/000–006`, `docs/design-guidelines.md`; `assets/` (tokens, logo, favicon, homepage screenshot, 5 example photos in `assets/example-images/`).
- Data: `course-materials/exercise-data/` (schema, CSVs, `load-sqlite.mjs`, `kb/*.md`).
- No `.claude/agents/` (no named roles).
- Git: branch `app-implementation` with the PRD, ADR, ignore-rule and plan commits, pushed to `origin`. `.mcp.json` (modified) and `.mcp.json.tmp` (untracked) are unrelated local changes: never staged.
- `.gitignore` already commits `docs/.agent-briefs/` and ignores `app/data/` and `app/eval/reports/`; `.env.example` lists every variable with its default.

**Environment and commands verified**

| Check | Result |
|---|---|
| `node --version` / `npm --version` | v24.22.1 / 11.19.1 (no pnpm) |
| `node course-materials/exercise-data/load-sqlite.mjs` (scratch dir) | products 60, customers 800, orders 5042, order_items 6880, complaints 435 |
| `npx --yes create-next-app@16.5.0 --help` | flags as used in ADR-004 §3.1 |
| `OPENROUTER_API_KEY` | set as a Windows user environment variable; `GET /api/v1/key` → 200. Terminals and tools started before it was set must be restarted |
| Jev `typesafe/jev-1.14`, `POST /api/alpha/decisions` with an example photo | 200 in ~0.8 s, image accepted without extra headers, BYOK cost field present (ADR-002 verified facts) |
| OpenRouter `GET /api/v1/models/openai/gpt-6-luna/endpoints` | image+text+file input; tools, structured outputs, reasoning |
| `gh auth status`; `gh repo view --json hasIssuesEnabled,viewerPermission` | logged in; issues enabled; permission ADMIN |
| `opencode --version`; `opencode models`; `opencode run --help` | v2.2.5; `openrouter/openai/gpt-6-luna` and free models listed; flags `-m`, `-f`, `--agent`, `--format json`, `--auto`, `--title` |
| `npx --yes ctx7@latest --help`; `npx --yes @playwright/cli@latest --help` | both work (no global binaries) |

**Baseline failures:** none runnable — there is no application yet, so `npm test`, `npm run build` and startup cannot run.

---

## 2. Phases

| Phase | Goal | Exit gate |
|---|---|---|
| 0 Setup | Issues created, scaffold with UI kit, app-level agent rules, Jev contract capture | App starts (`npm run dev`), build/lint/typecheck green, Jev capture committed |
| 1A Core | Config, rules, KB/policies, DB, images, routing — no network | Unit tests green incl. 100 % branches on rules/routing |
| 1B Models | Recorder + cost cap, Jev client, vision, agent, pipeline, chat, decision APIs | Integration (replay) green; one real pipeline run against `npm run dev` |
| 1C UI | Case list, form + progress, case view with chat and panel | Real flow exercised in dev |
| 1D Quality | Eval set + runner, E2E, threshold tuning, manual QA, review | `npm test` green within the $1 cap; manual QA report; review findings closed; PR #2 updated |
| 2 Analytics | SQL guard, analytics chat, override statistics | `npm test` green incl. Phase 2 E2E-3; manual QA; review; PR #2 updated |
| Close | Merge by human, cleanup | Definition of Done (§6) |

---

## 3. Authoritative dependency matrix

Conventions: **Owner/model** = worker that edits; review and acceptance are always the orchestrator (Opus 5.5), plus the human at PR gates. "Sub-Sonnet" = Claude Code ad hoc subagent `model: sonnet` (Sonnet 5.5); "Sub-Haiku" = `model: haiku` (Haiku 5.5); "OC-Luna" = OpenCode headless `opencode run -m openrouter/openai/gpt-6-luna` (§4.3). Every implementation row is TDD: the first deliverable is a failing behavioural test whose failure reason the orchestrator reproduces (Red evidence) before production code. Paths are relative to `app/` unless they start with `docs/`, `assets/` or `.`. Status values: `todo`, `brief-ready`, `running`, `review`, `done`, `blocked`. Issue numbers are written into the Task column when T00 creates the issues.

| Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model | Editable files | Verification and handoff | Status |
|---|---|---|---|---|---|---|---|
| **T00** Create GitHub issues | One GitHub issue per row T01–T33 with label `decision-copilot` (PRD/ADR updates, ignore rules, env template and this plan are already committed and pushed) | AGENTS.md Commit Rules | Plan approved | Orchestrator (Opus) | `docs/plans/**` (issue numbers only) | `gh label create decision-copilot` if missing; `gh issue list --label decision-copilot` shows 33 issues; numbers written into the Task column. Commit `Docs: link implementation plan rows to issues` | done |
| **T01** (#4) Next.js scaffold + UI kit | `app/` is a Next 16 project with shadcn (base style) components, AI Elements building blocks and Streamdown installed; `npm run dev` serves the default page; course checklist preserved in `app/README.md` | ADR-004 §3.1 steps 1–7; ADR-000 §3 | T00 | Sub-Sonnet — multi-step CLI, Windows quoting | everything created under `app/` by create-next-app and `shadcn add`; `app/README.md`; `app/package.json`, `app/package-lock.json`, `app/next.config.ts`, `app/tsconfig.json`, `app/components.json`, `app/vitest.config.ts` (projects stub), `app/playwright.config.ts` (stub) | Orchestrator reruns: `npm run build`, `npm run lint`, `npm run typecheck`, then `npm run dev` + `curl http://localhost:3000` 200 (startup recorded separately from build). `tsconfig` strict + `noUncheckedIndexedAccess`; no `cacheComponents`; `src/components/ui/` contains message-scroller, message, bubble, input-group, attachment, trace, code-block; scripts `dev build start lint typecheck db:setup db:migrate db:reset test test:unit test:capture test:preflight` declared (placeholders allowed). Commit `Frontend: scaffold Next.js 16 app with UI kit` | done (ad331be) |
| **T02** (#5) App-level agent rules | `app/AGENTS.md` keeps the Next guidance and adds the AI SDK 7 naming table, test commands, folder map and recording rule; `app/CLAUDE.md` contains `@AGENTS.md` | ADR-004 §3.1 step 2; ADR-001 §2; ADR-006 §3.1 | T01 | Orchestrator (Opus) — shared rules file | `app/AGENTS.md`, `app/CLAUDE.md` | Content review against ADR-001/006; Context7 IDs from the ADRs copied in. Commit `Docs: app-level agent rules` | done (c1bae37) |
| **T03** (#6) Config, enums, labels, schemas | Server config fails fast on a missing key and bad values, applies all defaults of ADR-000 §7; thresholds JSON validated; shared Zod schemas and Polish labels for all enums | ADR-000 §5, §7; ADR-002 §3.4; ADR-004 §3.3, §4; PRD AC-01…08, AC-27, AC-55, AC-57 | T02 | Sub-Sonnet | `src/server/config/**`, `src/lib/schemas/**`, `src/lib/labels/**`, `config/decision-thresholds.json`, `tests/unit/config/**`, `tests/unit/schemas/**`, `tests/unit/labels/**` | Red: tests for missing `OPENROUTER_API_KEY`, defaults when optional vars are absent, invalid `BUSINESS_DATE`, complaint without description, purchase date after business date, label completeness. Green: `npm run test:unit -- tests/unit/config tests/unit/schemas tests/unit/labels`, typecheck, lint. Hands off exported types (`CaseType`, `Decision`, `CaseStatus`, `RuleCode`, `JevQuestionKey`, `RoutingReason`) — **frozen after this row**; changes go through the orchestrator. Commit `Backend: config, enums and shared schemas` | done (bb7e2b9) |
| **T04** (#7) Rules + date math | Pure rules return the codes and values of ADR-002 §3.2 for every edge date | ADR-002 §3.2, §8; PRD AC-19…23, §4.3, §12 business rules | T03 | Sub-Sonnet | `src/server/rules/**`, `tests/unit/rules/**` | Red first on day 14/15, month 24/25, 29 Feb → 28 Feb, cancelled/pending/no order, batch windows (X15 2025-09-30/2025-10-01; SonicWave 2024-10-31/2024-11-01), wrong item and transport damage outcomes. Green + `npx vitest run --project unit --coverage` 100 % branches on `src/server/rules`. Import check: no `ai`/`next`/`node:sqlite`/`fetch`. Commit `Backend: deterministic case rules` | done (32e1f60) |
| **T05** (#8) KB, known issues, policies | `known-issues.json` for 12 cards; KB loader + diacritic-insensitive search; `docs/policies/returns-policy.md`, `complaints-policy.md` | ADR-005 §3–§8; PRD §8, §12, AC-23, AC-30 | T03 (parallel with T04, T06, T07) | Sub-Sonnet writes; Orchestrator (Opus) reviews policy wording against PRD §8 and §12 | `config/known-issues.json`, `src/server/kb/**`, `src/server/policies/**`, `docs/policies/**`, `tests/unit/kb/**` | Red: parsing of 12 cards, product id ↔ `products`, search "pamięć nexon" and "bateria wyłącza się", batch boundaries, policy ↔ json coverage. Green; TAC-005-01 (< 50 ms). Commit `Backend: knowledge base and policies` | done (1441b19) |
| **T06** (#9) DB layer | `npm run db:setup` builds `data/lab.db` (sample data + app tables + indexes); writer/reader split; read queries; case repository; Vitest template DB | ADR-003 §3.1–§3.3, §3.5, §4, D-301…D-304; ADR-000 TAC-03, TAC-05 | T03 (parallel with T04, T05, T07) | Sub-Sonnet | `scripts/db-setup.mjs`, `scripts/db-migrate.mjs`, `scripts/db-reset.mjs`, `db/migrations/001_*.sql`, `db/migrations/002_*.sql`, `src/server/db/**`, `tests/unit/db/**`, `tests/support/db-template.ts` | Red: row counts, reader write attempts rejected, writer-import scan, query plans use indexes, case lifecycle (confirm twice → `CASE_CLOSED`). Green; `npm run db:setup` twice (idempotent); `db:reset` also deletes `data/uploads`; `git check-ignore app/data/lab.db`. Commit `Backend: SQLite setup, migrations and repositories` | done (559e206) |
| **T07** (#10) Image processing | Content-sniffed, rotated, metadata-free JPEG ≤ 1 MB, longer side ≤ 1568 px for each example photo | ADR-002 §3.1, §5, §8; PRD AC-05…07, AC-15, §12 photo limits | T03 (parallel with T04–T06) | Sub-Haiku — bounded, fully specified; escalate to Sonnet after a failed review round | `src/server/images/**`, `tests/unit/images/**` | Red with the 5 real files in `assets/example-images/` (never generated images), 11 MB buffer → `PHOTO_TOO_LARGE`, text renamed `.jpg` → unsupported. Green; orchestrator opens 2 output JPEGs to check rotation. Commit `Backend: image normalisation` | done (2d7fda2) |
| **T08** (#11) Routing + proposal consistency | Routing returns status + reasons per ADR-002 §3.5 (incl. `TRANSPORT_DAMAGE_USER_CAUSED`); `checkProposal` flags conflicts, foreign dates and wrong day counts | ADR-002 §3.4, §3.5; PRD §11.4, AC-22, AC-25, AC-26, AC-28, AC-30, AC-31 | T04 | Sub-Sonnet | `src/server/routing/**`, `tests/unit/routing/**` | Red: table-driven test per routing reason; threshold boundaries of ADR-002 §3.4; violations. Green, 100 % branches. Commit `Backend: routing and proposal checks` | done (3834b29) |
| **T09** (#12) Jev contract capture | `tests/captures/jev-1.14-<date>.json`: one real Decisions call per case type with the T07 JPEG of `phone-1.jpg` and `laptop-2.webp` (request without key, status, headers, body, latency, cost); response Zod notes for T11 | ADR-002 §3.3, verified facts, D-201…D-203; AGENTS.md mock-capture rule | T07 | Orchestrator (Opus) — paid call, contract owner | `tests/captures/**`, `scripts/capture-jev.mjs` | Capture contains no key and only synthetic case data; secret scan for `sk-or-`. Commit `Test: Jev 1.14 Decisions API contract capture` | done (90cd3a2) |
| **T10** (#13) Recorder, replay, preflight, cost cap | `npm run test:capture` records; integration replays with fingerprint check; `test:preflight` fails without key or with credit below cap; cost ledger stops real calls at `TEST_COST_CAP_USD`; Vitest projects unit/integration/eval | ADR-006 §3.1, §3.2, §5, TAC-006-01/02; ADR-001 §3.1 (`fetch` seam) | T02, T03 | Sub-Sonnet | `tests/support/recorder/**`, `tests/support/cost-ledger/**`, `tests/unit/recorder/**`, `scripts/test-preflight.mjs`, `vitest.config.ts` | Red: replay with a changed request fails with "nagranie nieaktualne"; unused exchange fails; base64 images replaced by hashes; secret scan; ledger at cap blocks the next call with "przekroczono limit kosztu testów"; BYOK cost read from `cost_details.upstream_inference_cost`. The harness self-test uses one recording of a real short OpenRouter chat call (never a hand-written body). Commit `Test: real-call recorder, replay and cost cap` | done (751a8ac) |
| **T11** (#14) Jev client | `askJev` builds state, questions and asset per ADR-002 §4, validates the response, retries per policy, returns cost | ADR-002 §3.3, §4.1, §4.2, D-201…D-204; PRD §11.3, AC-24 | T03, T09, T10 | Sub-Sonnet | `src/server/jev/**`, `tests/unit/jev/**`, `tests/integration/jev/**`, `tests/recordings/jev-*.json` | Red: response schema from the T09 capture; `buildState` contains no calendar dates (TAC-002-02); question set per case type; retry helper with synthetic status codes. `npm run test:capture -- jev` (complaint, return, real 400, real 401); integration replay green. Commit `Backend: Jev decisions client` | done (f03fca9) |
| **T12** (#15) Provider + vision | `describeImage` returns ImageDescription for complaint and return using `VISION_MODEL ?? LLM_MODEL` | ADR-001 §3.1, §3.2, §3.6, D-101, D-104; PRD AC-16…18 | T03, T07, T10 | Sub-Sonnet | `src/server/llm/provider/**`, `src/server/llm/vision/**`, `src/server/llm/prompts/vision-*`, `tests/integration/vision/**`, `tests/recordings/vision-*.json`, `tests/unit/llm/naming-guard.test.ts` | Red: schema parsing of recorded responses for the 5 photos; naming guard (TAC-001-05). Capture, then replay. Commit `Backend: OpenRouter provider and vision step` | done (fa29e68) |
| **T13** (#16) Decision agent proposal | `proposeDecision(dossier)` returns Proposal; one regeneration on violations; first message stored as UIMessage | ADR-001 §3.3, §4, D-104, D-105; ADR-002 §3.5; PRD §11.5, AC-29…31 | T05, T08, T12 | Sub-Sonnet writes; Orchestrator (Opus) reviews prompts | `src/server/llm/agent/proposal/**`, `src/server/llm/prompts/agent-*`, `src/server/dossier/**`, `tests/integration/agent/**`, `tests/recordings/agent-*.json` | Red: recorded hard-reject case → `reject` + headings + closing sentence; recorded inconsistent answer → second call with violations. Commit `Backend: decision agent proposal` | done (d8b2849) |
| **T14** (#17) Pipeline + case APIs | `POST /api/cases` streams NDJSON stages and persists each; `/assessments` retry and reassess; `GET /api/orders/{id}`; `GET /api/cases`, `/api/cases/{id}`, photos route | ADR-000 §6 rows 1–5, 8, D-02; ADR-002 §3.6; PRD §4.1–4.8, AC-09…14, AC-42 | T04, T06, T07, T08, T11, T12, T13 | Sub-Sonnet (escalate to Opus after 2 failed rounds on stream/persistence) | `src/server/pipeline/**`, `src/app/api/orders/**`, `src/app/api/cases/route.ts`, `src/app/api/cases/[id]/route.ts`, `src/app/api/cases/[id]/assessments/**`, `src/app/api/cases/[id]/photos/**`, `tests/integration/pipeline/**`, `tests/recordings/pipeline-*.json` | Red: replay for complaint happy path, Jev 400 → `requires_human`, vision failure → `analysis_error` + retry resumes. Then **one real run**: orchestrator starts `npm run dev`, posts a multipart case with `phone-1.jpg` via `curl`, records NDJSON output and DB rows. Commit `Backend: decision pipeline and case APIs` | done (6b202d8, fix ef921be) |
| **T15** (#18) Case chat route + tools | `POST /api/cases/{id}/chat` streams with read-only tools; messages persisted; closed case 409; chat photo handled | ADR-001 §3.4, D-105; PRD §4.9, AC-34…38 | T05, T06, T12, T13 (dossier) | Sub-Sonnet | `src/app/api/cases/[id]/chat/**`, `src/server/llm/agent/chat/**`, `src/server/llm/tools/**`, `src/server/llm/prompts/chat-*`, `tests/integration/chat/**`, `tests/recordings/chat-*.json` | Red: replay with tool part `output-available`, persistence order, 409 without model call (TAC-001-03), reasoning not stored. Real: `curl` one chat turn against `npm run dev`. Commit `Backend: case chat with read-only tools` | done (22ed96d) |
| **T16** (#19) Decision route | One-click confirm and override per AC-40/41; 409 rules | ADR-000 §6 row 7; PRD AC-40, AC-41, §12 | T06 (parallel with T11–T15) | Sub-Haiku (escalated 2026-12-03: the OpenCode `--auto` run was blocked by the Claude Code auto-mode classifier) — small, fully specified, no model calls | `src/app/api/cases/[id]/decision/**`, `tests/integration/decision/**` | Red: confirm on `requires_human` → 409; override note < 10 chars → 422; second action → 409. Orchestrator checks `git status` for files outside the list. Commit `Backend: confirm and override decisions` | done (fa9b5d7) |
| **T17** (#20) Theme, layout, case list | Brand tokens in the shadcn CSS variables; header with logo, nav, business date; `/cases` table with filters and empty state | ADR-004 §3.2, §3.6; PRD §9 header, §9.1, AC-43; design-guidelines | T01, T03, T06 (parallel with T11–T16) | Sub-Sonnet | `src/app/globals.css`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/icon.png`, `public/logo.svg`, `src/app/cases/page.tsx`, `src/components/layout/**`, `src/components/cases/**` | Red: Playwright smoke on the empty-state text. Real: `npm run dev`, Playwright CLI screenshot of `/cases` compared with `assets/homepage.png`. Commit `Frontend: brand theme, layout and case list` | done (b4606a0) |
| **T18** (#21) Case form + progress | `/cases/new` with order lookup, item picker, warnings, validation, photo, NDJSON progress → redirect | ADR-004 §3.3, §4, D-403; PRD §4.1, 4.6, 4.7, §9.2, AC-01…14 | T14, T17 | Sub-Sonnet | `src/app/cases/new/**`, `src/components/form/**`, `src/components/progress/**` | Red: Playwright test (real stack) for validation messages without submit. Real: fill and submit with `laptop-2.webp`; screenshots of warnings and progress. Commit `Frontend: case form and pipeline progress` | done (e4cc0b0) |
| **T19** (#22) Case view | `/cases/[id]`: chat built from MessageScroller, Message/Bubble, Streamdown, Attachment, Trace/CodeBlock with the part mapping of ADR-004 §3.4; decision panel; decision bar; re-assess; closed state | ADR-004 §3.4, §3.5, D-401; PRD §4.4, 4.5, 4.9, 4.10, §9.3, AC-24, AC-39…41 | T15, T16, T17 (parallel with T18: disjoint files) | Sub-Sonnet | `src/app/cases/[id]/**`, `src/components/chat/**`, `src/components/decision/**` | Red: Playwright check that `Zatwierdź` is absent for `requires_human` (TAC-004-03), first message in server HTML (TAC-004-02). Real: open a case created in T14/T18, chat one turn with a tool call, confirm. Commit `Frontend: case view with chat and decision panel` | done (ab0c019) |
| **T20** (#23) Evaluation set | `eval/cases.jsonl` ≥ 30 lines with fixed and constrained expectations; validator unit test | ADR-006 §3.3; PRD AC-44, AC-45, §12 | T05, T06 (parallel with Phase 1B/1C) | Sub-Sonnet (queries `data/lab.db` for real order ids); Orchestrator (Opus) reviews every label against `docs/policies` | `eval/cases.jsonl`, `tests/unit/eval/**` | Red: validator fails on an empty file; then green on ≥ 30 lines covering every tag of ADR-006 §3.3; order ids, dates and photos exist. Commit `Test: labelled evaluation set` | done (8c876a8) |
| **T21** (#24) Eval runner, report, gates | Vitest `eval` project runs the set on real endpoints, writes `eval/reports/*.{json,md}` with per-category errors, cost and P50/P95 latency, applies the gates of ADR-006 §3.3 | ADR-006 §3.3, D-601; PRD AC-33, AC-46 | T10, T14, T20 | Sub-Sonnet | `tests/eval/**` | Red: runner fails on a deliberately wrong expected label (then reverted). Real run: orchestrator runs `npx vitest run --project eval` after `npm run test:preflight`, reads the report and the cost total. Commit `Test: evaluation runner and gates` | done (43d9646) |
| **T22** (#25) E2E Phase 1 | E2E-1 complaint, E2E-2 return, E2E-3 Phase 1 `DROP TABLE` chat attempt on the real stack and models | ADR-006 §3.4; PRD AC-55, AC-56; ADR-000 TAC-07 | T18, T19 | Sub-Sonnet | `tests/e2e/**`, `playwright.config.ts` | Red: each spec first asserts one PRD criterion not yet visible and fails for that reason; then green with real models; no console errors; no key in responses. Commit `Test: Phase 1 end-to-end tests` | done (7c5828b, prompt fix 74906a7) |
| **T23** (#26) Threshold tuning | `decision-thresholds.json` chosen from eval reports; full `npm test` green within the cost cap | ADR-002 §3.4; PRD AC-27, AC-46 | T21, T22 | Orchestrator (Opus) — judgment on evidence | `config/decision-thresholds.json` | One `npm test` per candidate threshold set (each under the $1 cap); report summary (errors per category, P95, cost) in the commit message. Commit `Backend: tune Jev thresholds on eval set` | done (thresholds kept; see ADR-002 §3.4) |
| **T24** (#27) Manual QA Phase 1 | QA report with screenshots of every touched screen and state, all 5 photos uploaded, brand comparison | AGENTS.md Manual QA; ADR-006 §3.5; design-guidelines | T23 | Sub-Sonnet with Playwright CLI (`npx --yes @playwright/cli@latest`); Orchestrator reviews screenshots | `docs/qa/phase-1-manual-qa.md`, `docs/qa/screenshots/phase-1/**` | Real app on `npm run dev` and real models; defects become fix rows (T24-fix-n) before T25. Commit `Docs: Phase 1 manual QA report` | done (c31746b, fixes 6b90e9f 5f00ccc) |
| **T25** (#28) Independent review Phase 1 | Findings against PRD/ADR with concrete failing scenarios; important findings fixed or rejected with reasons | AGENTS.md Code Review Rules | T24 | Fresh Opus 5.5 subagent given the diff and docs, not the orchestrator's conclusions | none (findings); fixes as new rows | Orchestrator verifies each finding, fixes via workers, reruns `npm test` | done (fixes F1–F4, F6, F7; F5 open for user decision) |
| **T26** (#29) Phase 1 PR gate | PR #2 retitled "Hardware Service Decision Copilot PoC", body lists Phase 1 evidence; branch pushed | AGENTS.md Commit Rules | T25 + **explicit user OK to push** | Orchestrator | PR metadata only | `npm test` green on the pushed head (counts, 0 skips, cost, model ids in the PR body); `gh pr view 2` | done (pushed 976bbc3, PR #2 retitled) |
| **T27** (#30) SQL guard + audit | Guard rejects non-SELECT and multi-statement SQL, limits rows, times out in a worker, audits every attempt; migration 003 + `ix_orders_date` | ADR-003 §3.4, §4, D-303, TAC-003-02/04; PRD §11.6, AC-49…52 | T26 | Sub-Sonnet | `src/server/sql-guard/**`, `db/migrations/003_*.sql`, `src/server/db/case-repository/analytics*` (new files only), `tests/unit/sql-guard/**` | Red: every ADR-003 §8 guard row incl. `SELECT 1; DROP TABLE orders`, literal with `;`, long CTE timeout. Green, 100 % branches. Commit `Backend: SQL guard and analytics audit` | done (0c14c58) |
| **T28** (#31) Analytics agent route | `POST /api/analytics/chat` streams; clarifying question for "ostatnio"; ≤ 2 corrections; SQL on request | ADR-001 §3.5; ADR-000 §6 row 9; PRD §4.11, AC-47, AC-48, AC-53 | T27, T10 | Sub-Sonnet | `src/app/api/analytics/**`, `src/server/analytics/**`, `src/server/llm/prompts/analytics-*`, `tests/integration/analytics/**`, `tests/recordings/analytics-*.json` | Red: replay with SQL error → corrected attempt → audit rows 1..2. Commit `Backend: analytics text-to-SQL chat` | done (4832182) |
| **T29** (#32) Analytics UI | `/analytics` chat with summary, table, truncation note, SQL toggle, suggestion buttons | ADR-004 §3.2, §3.4, §7; PRD §9.4 | T28, T17 | Sub-Sonnet | `src/app/analytics/**`, `src/components/analytics/**` | Real: ask the two PRD example questions; screenshots. Commit `Frontend: analytics chat` | done (944db9b) |
| **T30** (#33) Override statistics | `/stats/overrides` and `GET /api/stats/overrides` per AC-54 | ADR-000 §6 row 10; PRD §4.12, §9.5, AC-54 | T26, T17 (parallel with T27–T29) | OC-Luna; escalate to Sub-Haiku on a failed review | `src/app/stats/**`, `src/app/api/stats/**`, `src/server/db/read-queries/stats*` (new files only), `tests/integration/stats/**` | Red: seeded closed cases (via repository) → expected percentages. Commit `Feature: override statistics` | done (ebdec66) |
| **T31** (#34) Phase 2 eval + E2E | Analytics eval questions with SQL-computed expected answers; E2E-3 Phase 2 (guard rejects `DROP TABLE`, audit row, 435 rows) | ADR-006 §3.4 E2E-3, ADR-003 §8; PRD AC-47…53 | T29, T30 | Sub-Sonnet | `eval/analytics-cases.jsonl`, `tests/eval/analytics*`, `tests/e2e/analytics*` | Real endpoints; `npm test` green within the cap. Commit `Test: Phase 2 evaluation and E2E` | done (9e451eb) |
| **T32** (#35) Phase 2 QA, review, PR gate | Manual QA report Phase 2; independent review; PR #2 updated and pushed | AGENTS.md; ADR-006 §3.5 | T31 + **explicit user OK to push** | Sub-Sonnet (QA), fresh Opus reviewer, Orchestrator (PR) | `docs/qa/phase-2-manual-qa.md`, `docs/qa/screenshots/phase-2/**` | Same as T24–T26 | done (pushed with Phase 2; PR #2 retargeted to ci/claude-pr-review) |
| **T33** (#36) Close-out | After the human merges PR #2: plan and briefs deleted, issues closed | §6 Definition of Done | Merge by human | Orchestrator | delete `docs/plans/decision-copilot-implementation-plan.md`, `docs/.agent-briefs/decision-copilot-*` | `git log` keeps them. Commit `Docs: remove completed implementation plan` | todo |

### Critical path
T00 → T01 → T02 → T03 → T04 → T08 → T13 (needs T12 ← T10, T07) → T14 → T18/T19 → T22 → T21/T23 → T24 → T25 → T26 → T27 → T28 → T29 → T31 → T32 → merge → T33.
Early de-risking off the critical path: T09 (Jev capture) as soon as T07 is green; T20 (eval set) in parallel with Phase 1B/1C.

### Parallel windows (disjoint files; each worker is told who else runs)
- W1: T04 ‖ T05 ‖ T06 ‖ T07 (after T03).
- W2: T08 ‖ T09 ‖ T10 ‖ T16 ‖ T17 ‖ T20 (after their prerequisites).
- W3: T11 ‖ T12, then T13, then T14 ‖ T15.
- W4: T18 ‖ T19.
- W5 (Phase 2): T27 ‖ T30, then T28 → T29.

### Shared-file hotspots (serialized, orchestrator-owned)
- `app/package.json`, `app/package-lock.json`, `app/components.json`: only T01 installs. A worker needing a dependency or a shadcn component stops and asks; the orchestrator installs serially and commits it alone (`Chore: add <dep>`).
- `src/lib/schemas/**`, `src/lib/labels/**` (frozen after T03), `src/server/config/**`: changed only by the orchestrator between windows.
- `src/components/ui/**` (generated by shadcn in T01): not edited by row workers.
- `db/migrations/**`: T06 (001, 002), T27 (003) — strictly serial.
- `vitest.config.ts` (T10), `playwright.config.ts` (T22), `src/app/globals.css` + `layout.tsx` (T17).
- `tests/recordings/**`: disjoint per-scenario file names; re-captures after prompt/schema changes are run by the owning task only.
- `docs/policies/**` (T05) and `config/decision-thresholds.json` (T03 creates, T23 tunes).
- `app/AGENTS.md`, `app/CLAUDE.md` (orchestrator).

---

## 4. Execution protocol

### 4.1 Orchestrator responsibilities
Note (2026-12-03): the course `gh` token can create issues but not comment on or close them; commit hashes are recorded in the Status column and commits carry `Closes #N`, so issues close when PR #2 is merged. Briefs, dispatch, diff review, reproduction of checks, staging named paths, commits (format `Area: summary` + attribution lines), GitHub issue updates, PR updates. Only the orchestrator switches branches, writes the Git index or commits; workers edit only their assigned files and return a summary of the diff and command outputs. One checkout; no worktrees (no same-file parallel edits are planned). If a worktree becomes necessary, ask the user first and remove it afterwards (`git worktree remove`, `git worktree prune`). Pushes happen only at T26 and T32 after an explicit user OK.

### 4.2 Briefs
Written just before dispatch and saved as `docs/.agent-briefs/decision-copilot-<task>.md` (committed with the row's commit). Each brief contains: goal and observable outcome; exact editable files (everything else read-only); the frozen contracts it uses (type names and signatures from predecessor rows, pasted); relevant PRD/ADR excerpts (pasted, with links); ordered steps starting with the failing test; test inputs and expected results; commands to run (`npm run test:unit -- <path>`, `npm run typecheck`, `npm run lint`, task-specific); concurrent rows and files it must not touch; docs lookup order — Context7 first (`npx --yes ctx7@latest docs <id> "<question>"` or the Context7 MCP, IDs from the ADR reference tables), then `<tool> --help`, web search last on vendor pages; the rules "never create, read or print `.env*` files or key values", "do not change scope, do not commit, do not stage", "report anything that disagrees with the PRD/ADR instead of deciding it".

### 4.3 Worker mechanisms
- **Claude Code ad hoc subagents** — Agent tool with `model: "sonnet"` or `model: "haiku"`, `subagent_type: general-purpose`; foreground for critical-path rows, background for parallel windows. No custom role files: every row is one-off and the brief carries the expertise.
- **OpenCode headless (T16, T30)** — run from the repo root in PowerShell:
  - `New-Item -ItemType Directory -Force $env:TEMP\agent-logs`
  - `opencode run -m openrouter/openai/gpt-6-luna --agent build --auto --title "decision-copilot T16" -f docs/.agent-briefs/decision-copilot-T16.md --format json "Execute the attached brief. Edit only the files it lists. Do not run git commands. Finish with a summary of changed files and command outputs." > $env:TEMP\agent-logs\decision-copilot-T16.jsonl`
  - Model: `-m openrouter/openai/gpt-6-luna`; free alternatives `opencode/mimo-v2.6-flash-free` or `opencode/deepseek-v4.1-flash-free` (re-check `opencode models` first; the free list changes). The key comes from the user environment variable.
  - The brief is attached with `-f`; the message only says to execute it. `--auto` approves only actions OpenCode's permission config does not deny, so file scope is enforced by the orchestrator: after the run, `git status --short` must show changes only inside the row's file list, otherwise the diff is discarded with `git restore -- <paths>` / removal of new files and the row escalates.
  - On first use, check `opencode run --help` and `opencode agent --help` for the current agent names before dispatch.
  - Output: JSON lines in `%TEMP%\agent-logs\` (outside Git); OpenCode's own logs in `C:\Users\labuser\.local\share\opencode\log`.
- **Escalation:** a worker that fails acceptance twice on a row, or reports a disagreement with the PRD/ADR, is replaced by the next model up (OC-Luna/Haiku → Sonnet → Opus subagent); the row's Owner/model cell records the reason.

### 4.4 Acceptance per row
1. Read the full diff; reject edits outside the brief's file list.
2. Reproduce Red (the test fails for the stated reason before the implementation exists) and Green (the same command passes).
3. Run typecheck and lint for the changed scope; for runtime rows, start the app and exercise the endpoint or screen (startup recorded separately from build and tests).
4. Update the row's Status, commit named paths only, close the GitHub issue with the commit hash.

### 4.5 Test rules (binding, from ADR-006)
- Unit: no network. Integration: only the OpenRouter and Jev HTTP traffic is replayed, and only from recordings made by `npm run test:capture` against the real endpoints. Eval, E2E and manual QA: real endpoints, never mocked.
- Every real-call run stays under `TEST_COST_CAP_USD` (default $1.00); hitting the cap fails the run.
- Photos: only `assets/example-images/*`; prompts and test data never state what a photo shows.
- No test is weakened, skipped or deleted to get green; a changed expectation needs a PRD/ADR reference.

---

## 5. Failure handling, rollback and fallback

- **Row failure:** worker diff rejected → that row's files restored (`git restore -- <assigned files>`, new files removed); brief refined or worker escalated (§4.3). Nothing is committed from a failed row.
- **Regression after commit:** `git revert <commit>` of that row (one commit per row); no history rewriting on the shared branch.
- **Stale recordings:** rerun `npm run test:capture -- <scenario>` in the owning row; recordings are never edited by hand.
- **Jev alpha API changes shape or rejects a request:** the pipeline keeps running with `JEV_UNAVAILABLE` routing to humans (ADR-002); the orchestrator re-runs T09 to capture the new contract, updates the client in a fix row and re-captures the Jev recordings.
- **Cost cap reached:** the run fails; the orchestrator reports the ledger total per stage and stops real-call rows until the cause (loop, retry storm, larger eval set) is fixed.
- **OpenRouter outage or key without credit:** stop eval, E2E and manual QA rows (they must be real); continue unit and replay-only rows; report status.
- **Model too weak for a prompt-heavy row (T13, T15, T28):** escalate the writer to an Opus subagent.
- **Smaller fallback (time, tools or model access run out):** deliver Phase 1 only, cutting in this order: (1) Phase 2 (T27–T32); (2) chat photo attachments and "Oceń ponownie" (PRD §4.5 step 4), keeping retry of failed stages; (3) case list filters. Minimum shippable PoC = T00–T26 without the cut parts, with the eval set and E2E-1/E2E-2 still on real endpoints. Each cut needs the user's OK and is recorded in PR #2 and PRD §12.

---

## 6. Definition of Done

1. Every row T00–T32 has Status `done` (or is a cut approved by the user under §5).
2. On the final PR head: `npm run build`, `npm run lint`, `npm run typecheck` pass with no new warnings; `npm test` passes in one run with 0 skipped tests and within the $1 cap — integration replays current recordings, eval gates pass on real endpoints, E2E-1/2/3 (Phase 1 and Phase 2) pass on real endpoints; startup via `npm run start` verified separately.
3. Every PRD acceptance criterion AC-01…AC-57 is mapped in the PR body to a test, an eval case or a manual QA screenshot.
4. Manual QA reports for Phase 1 and Phase 2 with screenshots compared against the brand reference.
5. Independent review findings resolved or rejected with reasons.
6. PR #2 merged into `main` by the human; GitHub issues closed with commit references.
7. T33 done: plan and briefs deleted in a final commit.
