<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

---

# Project rules — Hardware Service Decision Copilot

Requirements: `../docs/PRD.md`. Architecture: `../docs/ADR/000-006`. Design: `../docs/design-guidelines.md`, `../assets/design-tokens.json`. Policies used in prompts: `../docs/policies/`. Commands run from `app/` in PowerShell, npm only.

## Folder map

| Path | Contents |
|---|---|
| `src/app/` | Pages and `/api` route handlers (Node.js runtime) |
| `src/components/ui/` | shadcn-generated components: do not hand-edit |
| `src/components/{chat,form,progress,cases,decision,layout,analytics}/` | App components |
| `src/lib/` | Client+server shared code: Zod schemas (`schemas/`), Polish labels (`labels/`). No server imports |
| `src/server/` | Server-only domain modules (`import 'server-only'` in entry files): `config`, `db`, `images`, `kb`, `policies`, `rules`, `routing`, `jev`, `llm/{provider,vision,agent,tools,prompts}`, `pipeline`, `sql-guard`, `analytics` |
| `config/` | `decision-thresholds.json`, `known-issues.json` (committed) |
| `db/migrations/` | Forward-only numbered SQL migrations |
| `scripts/` | `db-setup`, `db-migrate`, `db-reset`, `test-preflight`, capture helpers |
| `tests/{unit,integration,eval,e2e}/` | Test layers (ADR-006); `tests/recordings/` replay files; `tests/captures/` raw contract captures |
| `data/` | Git-ignored: `lab.db`, `e2e.db`, `uploads/` |
| `eval/` | `cases.jsonl` (committed), `reports/` (git-ignored) |

Boundaries: `src/server/rules` and `src/server/routing` import nothing from `ai`, `next`, `node:sqlite` or `fetch` (TAC-04). Only `src/server/db/case-repository` opens the writer connection (TAC-05). `"use client"` modules never import `src/server`.

## AI SDK 7 naming (mandatory)

| Use (v7) | Do not use (old) |
|---|---|
| `instructions` | `system` |
| `isStepCount(n)` | `stepCountIs(n)`, `maxSteps` |
| `onEnd` | `onFinish` |
| `createUIMessageStreamResponse({ stream: toUIMessageStream({...}) })` | `result.toUIMessageStreamResponse()` |
| `generateText({ output: Output.object({ schema }) })` → `output` | `generateObject` / `streamObject` |
| file part `{ type: 'file', mediaType: 'image/jpeg', data }` | `{ type: 'image' }` |
| `tool({ description, inputSchema, execute })` | `parameters` |

A unit test (`tests/unit/llm/naming-guard.test.ts`) fails on the old names. OpenRouter's own Vercel AI SDK guide page is stale (v5 names); use the provider README.

Docs lookup order: Context7 first (`npx --yes ctx7@latest docs <id> "<question>"` or the Context7 MCP), then `<tool> --help`, then vendor pages. IDs: AI SDK `/vercel/ai`; OpenRouter provider `/openrouterteam/ai-sdk-provider`; OpenRouter docs `/websites/openrouter_ai`; TypeSafe/Jev `/typesafe-docs/typesafeai`; Next.js `/vercel/next.js`. Match the version in `package-lock.json`.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm run lint`, `npm run typecheck` | ESLint, `tsc --noEmit` |
| `npm run db:setup` / `db:migrate` / `db:reset` | Build `data/lab.db` from the sample CSVs + migrations; `db:reset` also deletes `data/uploads` |
| `npm run test:unit -- <path>` | Vitest `unit` only: TDD inner loop, **never** completion evidence |
| `npm run test:capture -- <scenario>` | Re-record integration scenarios against the real endpoints |
| `npm run test:preflight` | Key present + live auth + credit ≥ cost cap; creates the cost ledger |
| `npm test` | preflight → Vitest unit + integration (replay) + eval (real) → Playwright E2E (real). The only verification command |

## Tests and recordings (ADR-006)

- Unit: no network. Integration: only OpenRouter chat and Jev Decisions HTTP traffic is replayed, through the injected `fetch` seam of the provider factory and the Jev client. Eval, E2E and manual QA: real endpoints, never mocked.
- Recordings in `tests/recordings/` come only from `npm run test:capture`; never write or edit them by hand, never derive a mock from documentation. After changing a prompt, Zod output schema, tool definition, model id or Jev question, re-capture the affected scenarios. A stale replay fails with "nagranie nieaktualne – uruchom npm run test:capture".
- No `msw`, `nock`, `vi.mock('ai')`, `vi.mock('@openrouter/...')` or mocked provider/Jev modules.
- Every real-call run is capped by `TEST_COST_CAP_USD` (default 1.00 USD) through the cost ledger; hitting the cap fails the run.
- Photos: only `../assets/example-images/*`. Tests and prompts never state what a photo shows.
- Business date in tests: `2026-07-01` unless the test sets another value. All dates are `YYYY-MM-DD` calendar strings; never use `new Date()` for business logic.
- Never weaken, skip or delete a test to get green.

## Secrets

`OPENROUTER_API_KEY` is a Windows user environment variable. Never create, read or print `.env*` files or key values; never log the key; recordings and captures must not contain `Authorization` headers or `sk-or-`.

## UI

All UI text and agent messages in Polish (labels in `src/lib/labels`). Desktop only, min width 1280 px. Brand tokens from `../assets/design-tokens.json` mapped into shadcn CSS variables in `src/app/globals.css`.
