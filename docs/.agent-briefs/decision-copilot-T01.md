# Brief T01 — Next.js 16 scaffold + UI kit (issue #4)

**Goal / observable outcome:** `app/` is a Next.js 16 project (App Router, TypeScript strict, `src/` dir, npm) with shadcn (Base UI "base" style) components, the AI Elements building blocks and Streamdown installed; `npm run dev` serves the default page; the course checklist from the current `app/README.md` is preserved in the new `app/README.md`.

**Source of truth:** `docs/ADR/004-frontend.md` §3.1 steps 1–7 (read it fully before starting), `docs/ADR/000-main-architecture.md` §2–§3.

## Editable files
Everything created under `app/` by `create-next-app` and `shadcn add`; `app/README.md`; `app/package.json`, `app/package-lock.json`, `app/next.config.ts`, `app/tsconfig.json`, `app/components.json`, `app/vitest.config.ts` (stub), `app/playwright.config.ts` (stub). Nothing outside `app/` except a temporary copy of `app/README.md` in `%TEMP%`.

## Steps (PowerShell, repo root `D:\jsystems-claude-code-2026-12`)
1. Move `app/README.md` to `$env:TEMP\app-README.md`.
2. `npx create-next-app@16.5.0 app --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm --disable-git --no-agent-feedback --yes` (check `--help` first if a flag is rejected). Keep the generated `app/AGENTS.md` (T02 extends it; do not edit it). Do NOT create `app/CLAUDE.md` (T02 does).
3. Merge the moved README: course checklist section first, then the generated content; delete the temp copy.
4. `next.config.ts`: no `cacheComponents`; add `typedRoutes: true`. `tsconfig.json`: `"strict": true` and add `"noUncheckedIndexedAccess": true`.
5. In `app/`: `npx shadcn@latest init` (base style / Base UI, neutral base colour, CSS variables; non-interactive flags — see `npx shadcn@latest init --help`). Then add components (use `--dry-run` first, then real, add `--yes`/`--overwrite` flags as needed to stay non-interactive):
   - `button input textarea select label card badge table dialog radio-group sonner skeleton separator tooltip spinner`
   - `message-scroller message bubble input-group`
   - `attachment dropdown-menu`
   - `trace code-block`
   Expected: `src/components/ui/` contains message-scroller, message, bubble, input-group, attachment, trace, code-block (file names may be kebab-case `.tsx`). If any component name does not exist in the registry, report it with the CLI output; do not substitute something else silently. Docs: https://ui.shadcn.com/docs/ai-elements and the `.md` pattern pages listed in ADR-004 §2 (fetch with the web-fetch approach or `curl`).
6. Install runtime deps: `npm i ai@^7 @ai-sdk/react@^4 @openrouter/ai-sdk-provider@^3 zod@^4 sharp@^0.35 server-only streamdown`; follow streamdown.ai for its Tailwind `@source` line in `src/app/globals.css`. Dev deps: `npm i -D vitest @vitest/coverage-v8 @playwright/test tsx`.
7. `package.json` scripts (placeholders allowed where marked):
   - `dev` `next dev`, `build` `next build`, `start` `next start`, `lint` `eslint`, `typecheck` `tsc --noEmit`
   - `db:setup` `node scripts/db-setup.mjs`, `db:migrate` `node scripts/db-migrate.mjs`, `db:reset` `node scripts/db-reset.mjs` (scripts arrive in T06; reference them anyway)
   - `test:preflight` `node scripts/test-preflight.mjs` (T10), `test:unit` `vitest run --project unit`, `test:capture` `node -e "console.error('test:capture arrives in T10');process.exit(1)"` (placeholder), `test` `npm run test:preflight && vitest run && playwright test`
8. `vitest.config.ts` stub: `defineConfig({ test: { projects: [ { extends: true, test: { name: 'unit', include: ['tests/unit/**/*.test.ts'], environment: 'node' } } ] } })` with `@` alias to `src` (use `vite-tsconfig-paths` only if already present; otherwise `resolve.alias`). Add one trivial passing test `tests/unit/smoke.test.ts` so `npm run test:unit` runs green.
9. `playwright.config.ts` stub: `testDir: 'tests/e2e'`, no tests yet.
10. Make sure `eslint` ignores `.next`, `node_modules`, `data`, `eval/reports`, `playwright-report`, `test-results`.

## Verification to run and report (each separately, with outputs)
- `npm run build`, `npm run lint`, `npm run typecheck`, `npm run test:unit`
- Start `npm run dev` in the background, `curl -s -o NUL -w "%{http_code}" http://localhost:3000` → 200, then stop the server (kill the process you started, nothing else).
- `ls app/src/components/ui`

## Rules
- Docs lookup order: Context7 (`npx --yes ctx7@latest docs <id> "<question>"`, IDs `/vercel/next.js`, `/vercel/ai`), then `<tool> --help`, then vendor web pages.
- Never create, read or print `.env*` files or key values.
- Do not change scope, do not commit, do not stage, no git commands that write.
- Report anything that disagrees with the PRD/ADR instead of deciding it.
- No other workers run concurrently.

**Report back:** list of created/changed top-level files, the exact commands run with their exit codes, the component list, any deviation and why.
