# Brief T18 — Case form + pipeline progress (issue #21)

**Outcome:** `/cases/new` lets the support employee look up an order, pick an item, fill the form with instant Polish validation and mismatch warnings, attach one photo, submit, watch the 4 pipeline stages stream (NDJSON) and land on `/cases/{id}`; a failed stage offers "Spróbuj ponownie" and "Przejdź do sprawy".

**Read first:** `app/AGENTS.md`; `docs/ADR/004-frontend.md` §3.2 (`/cases/new` row), §3.3, §4 (`PipelineEvent`), D-403, §7 "Form submit and navigation"; `docs/PRD.md` §4.1, §4.6, §4.7, §9.2, AC-01…14; `docs/design-guidelines.md`. Existing code (do not modify): `src/lib/schemas` (`createCaseFormSchema(businessDate)`, `validatePhotoMeta`, `PipelineEventSchema`, enums), `src/lib/labels`, the API from T14 (`POST /api/cases` multipart → NDJSON, `GET /api/orders/{id}`, `POST /api/cases/{id}/assessments {mode:'retry'}`; read `src/server/pipeline/create-case.ts` for field names and error bodies), the layout and badge style of T17 (`src/components/layout`, `src/components/cases/status-badge.tsx`), shadcn components in `src/components/ui/` (do not edit; add missing ones only by reporting).

Paths relative to `app/`.

## Editable files
`src/app/cases/new/**`, `src/components/form/**`, `src/components/progress/**`, `tests/e2e/case-form.spec.ts`. You may remove the `as Route` cast for `/cases/new` in `src/components/layout/nav-link.tsx`, `src/components/cases/case-table.tsx`, `src/app/cases/page.tsx` once the route exists (only those casts).

## Requirements
- Server shell `src/app/cases/new/page.tsx` passes `businessDate` (config) to the client `CaseForm`; heading "Nowa sprawa".
- Fields (Polish labels from `src/lib/labels`): Typ (Reklamacja/Zwrot, radio or segmented), Numer zamówienia (optional), produkt z zamówienia (radio list when the order has several items), Kategoria sprzętu, Model, Data zakupu (`max` = business date), Kategoria przyczyny (options per type), Opis (required for complaints, counter), Zdjęcie (drop zone + picker, one file, accept jpeg/png/webp, client pre-check ≤ 10 MB, preview thumbnail).
- Order lookup on blur/Enter, debounced 300 ms: `OrderSummary` (status, date, customer history count + last cases); one item → autofill category/model/purchase date; 404 → field error "Nie znaleziono zamówienia o tym numerze" and submit disabled while the field holds that number.
- Client warnings under fields (`FieldWarning`, warning tint) when the form differs from the order: purchase date, category, model, order status not completed. Warnings do not block submit.
- Client validation with the same Zod schema (instant errors after touch, all errors on submit); server field errors (400 `fields`) mapped back onto fields; 413/415/422 shown on the photo field.
- Submit → `fetch` multipart, read the body with a stream reader line by line, parse each line with `PipelineEventSchema`; `PipelineProgress` shows 4 stages (Analiza zdjęcia, Reguły, Ocena Jev, Propozycja agenta) with running/done/failed states; `done` → `router.push('/cases/{id}')`; `error` → failed stage, message, buttons "Spróbuj ponownie" (POST `/assessments {mode:'retry'}`, read its NDJSON the same way) and "Przejdź do sprawy". Jev `failed` is shown as a warning but the flow continues (PRD §4.8). Submit button disabled while running.
- Accessible: labels bound to inputs, errors with `aria-describedby`, progress list `aria-live="polite"`. Desktop ≥ 1280 px, two columns allowed. No English enum codes in rendered text.

## TDD steps
1. `tests/e2e/case-form.spec.ts` (Playwright, real stack, no model calls): submit an empty complaint → Polish errors for required fields and the photo; purchase date after the business date → error; unknown order number → "Nie znaleziono zamówienia o tym numerze"; a multi-item order shows the item picker. Run it against a dev server you start on port 3400 with `DATABASE_PATH=data/e2e-t18.db` (after `node scripts/db-setup.mjs` with that env) through a temporary Playwright config in `%TEMP%` (`use.baseURL`). Red before implementing; report.
2. Implement. 3. Green spec.
4. Real check (one real pipeline run, ≈ $0.02): fill a complaint for a completed single-item order with `../assets/example-images/laptop-2.webp` and submit; take Playwright CLI screenshots (`npx --yes @playwright/cli@latest --help` first) at 1440×900 into `%TEMP%\t18\`: form with a warning, progress mid-run, landing page. 5. `npm run typecheck`, `npm run lint`, `npm run build`. Stop every server you started.

## Rules
Docs: Context7 MCP or the bundled Next docs (`node_modules/next/dist/docs/`). Never create/read/print `.env*` or keys. Do not commit/stage, do not edit `package.json`, `src/components/ui/**`, `src/lib/**`, `src/server/**`, `src/app/api/**`. If an API response does not match this brief, stop and report. Concurrent workers are listed in the dispatch message.

**Report back:** files, Red/Green outputs, screenshot paths, real-run outcome (case id, status), build/typecheck/lint.
