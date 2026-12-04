# Brief T16 — Confirm and override decisions route (issue #19)

**Outcome:** `POST /api/cases/{id}/decision` accepts `{ "action": "confirm" }` or `{ "action": "override", "decision": "accept"|"reject"|"partial_refund", "note": "≥ 10 chars" }`, closes the case through the case repository and returns the updated case; error codes per ADR-000 §6 row 7.

**Read first:** `app/AGENTS.md`; `docs/ADR/000-main-architecture.md` §6 (row 7 and the error format `{ error: { code, message } }`); `docs/PRD.md` AC-28, AC-40, AC-41, §12 ("override requires a decision and a note; confirm/override closes the case; no reopening"). Next.js 16 route handlers: read `app/node_modules/next/dist/docs/` (search for "route handlers" / "RouteContext") — params are async: `const { id } = await ctx.params`.

Existing code you use (do not change it):
- `src/lib/schemas/decision.ts`: `DecisionRequestSchema` (discriminated union, Polish message `Notatka musi mieć co najmniej 10 znaków`).
- `src/lib/schemas/api-error.ts`: `apiError(code, message, fields?)`.
- `src/server/db/case-repository.ts`: `createCaseRepository(dbPath)`, `getCaseRepository()`, method `decide(caseId, action)` that throws `RepositoryError` with `code` in `CASE_NOT_FOUND | CASE_CLOSED | NOT_CONFIRMABLE | NOTE_TOO_SHORT` and returns the updated case row.
- `tests/support/db-template.ts`: `createTestDb()` → `{ path, cleanup }` (a fresh SQLite copy with sample data and app tables).

Paths relative to `app/`.

## Editable files (nothing else)
`src/app/api/cases/[id]/decision/route.ts`, `src/app/api/cases/[id]/decision/handler.ts`, `tests/integration/decision/decision.test.ts`.

## Implementation
- `handler.ts`: `export async function handleDecision(repo: CaseRepository, caseId: string, body: unknown): Promise<{ status: number; json: unknown }>`. Steps: parse with `DecisionRequestSchema.safeParse` → on failure 422 `apiError('VALIDATION', 'Nieprawidłowe dane decyzji', fields)` where `fields` = issues mapped to `{ path: issue.path.join('.'), message: issue.message }`. Call `repo.decide`. Map `RepositoryError`: `CASE_NOT_FOUND` → 404 'Nie znaleziono sprawy'; `CASE_CLOSED` → 409 'Sprawa jest już zamknięta'; `NOT_CONFIRMABLE` → 409 'Tej sprawy nie można zatwierdzić – wymaga decyzji człowieka'; `NOTE_TOO_SHORT` → 422 'Notatka musi mieć co najmniej 10 znaków'. Success → 200 `{ case: <updated case> }`. Any other error → rethrow.
- `route.ts`: `export const runtime = 'nodejs'`; `POST(req, ctx)` reads JSON (invalid JSON → 400 `apiError('BAD_JSON', 'Nieprawidłowe żądanie')`), calls `handleDecision(getCaseRepository(), id, body)`, returns `Response.json(json, { status })`.

## TDD steps
1. Write `tests/integration/decision/decision.test.ts` first. Setup per test: `createTestDb()`, `createCaseRepository(path)`, create a case with `createCase`, `startAssessment`, `saveStage(assessmentId, 'agent', { proposal: { decision: 'accept', ... } })` (look at the repository's stage types for the exact shape), `finishAssessment` with routing status `ready_to_confirm` or `requires_human`. Cases:
   - confirm on `ready_to_confirm` → 200, case status `closed`, final decision = proposal decision, decision source `ai`;
   - confirm on `requires_human` → 409 `NOT_CONFIRMABLE`;
   - override with a 9-character note → 422; with a 10+ character note → 200, `decision_source` `human`, note stored;
   - second action on a closed case → 409 `CASE_CLOSED`;
   - unknown case id → 404;
   - body `{ action: 'delete' }` → 422.
2. Run `npx vitest run --project integration tests/integration/decision` → it must fail because `handler.ts` does not exist (keep that output).
3. Implement `handler.ts` and `route.ts`.
4. Run the same command → green. Run `npm run typecheck` and `npm run lint` → clean.

## Rules
- Edit only the 3 files above. Do not run git commands. Do not edit `package.json`, `src/lib/**`, `src/server/**` or any test support file.
- Never create, read or print `.env*` files or API keys. This task makes no model calls.
- If something in the existing code does not match this brief, stop and report it instead of changing that code.

**Finish with:** the list of changed files, the failing test output, the passing test output, typecheck and lint output.
