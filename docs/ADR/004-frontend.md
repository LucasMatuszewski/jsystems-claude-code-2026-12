# ADR-004: Frontend — Project Initialization, Pages, Chat UI, Form, Panel

**Date:** 2026-12-03
**Status:** Accepted
**Relates to:** `docs/ADR/000-main-architecture.md`

---

## 1. Scope

How the empty `app/` folder is initialized, page structure, the chat UI component choice (shadcn AI Elements over `useChat`), the case form and progress view, the decision panel, design tokens, and how UI components map to backend routes. Backend logic is in ADR-001…003.

---

## 2. Technology Documentation References

| Library | Context7 ID or official docs | Used for |
|---|---|---|
| Next.js 16 | `/vercel/next.js` | App Router, Server Components, Route Handlers, `create-next-app` |
| AI SDK UI | `/vercel/ai` | `useChat`, `DefaultChatTransport`, UI message parts |
| shadcn/ui AI Elements patterns | https://ui.shadcn.com/docs/ai-elements ; pattern sources as Markdown: `https://ui.shadcn.com/docs/ai-elements/base/<chat\|message\|prompt-input\|tool\|reasoning\|suggestion>.md`, components `https://ui.shadcn.com/docs/components/base/<attachment\|message-scroller>.md`, `https://ui.shadcn.com/docs/utils/shimmer.md` (checked 2026-12-03; the old `ai-elements` package is deprecated and not used) | Chat, Message, Prompt Input, Attachment, Tool patterns |
| Streamdown | https://streamdown.ai | Streaming-safe Markdown rendering of assistant text |
| shadcn CLI 4.x | https://ui.shadcn.com/docs/cli | `npx shadcn@latest init`, `add` |
| Tailwind CSS 4 | https://tailwindcss.com/docs | `@theme` tokens |
| assistant-ui | https://www.assistant-ui.com/docs | Evaluated, rejected |
| Brand | `docs/design-guidelines.md`, `assets/design-tokens.json`, `assets/homepage.png`, `assets/logo.svg`, `assets/favicon.png` | Visual design |

---

## 3. Component Design

### 3.1 Project initialization (empty `app/`)
Verified with `npx create-next-app@16.5.0 --help` on 2026-12-03. `create-next-app` refuses a folder containing files outside its whitelist; `app/README.md` is not whitelisted.

Steps for the implementing agent (PowerShell, repo root):
1. Move `app/README.md` to a temporary location outside `app/`.
2. Run `npx create-next-app@16.5.0 app --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm --disable-git --no-agent-feedback --yes` (no `--cache-components`, no `--react-compiler`; `--src-dir` gives `app/src/app/` instead of `app/app/`; `--disable-git` because the repo already exists). The default `--agents-md` creates `app/AGENTS.md` with Next.js guidance — keep it and append project rules (AI SDK 7 naming table from ADR-001, test commands, folder map, recording rule from ADR-006 §3.1). Create `app/CLAUDE.md` containing only `@AGENTS.md` (Claude Code loads nested `CLAUDE.md`, not `AGENTS.md`; same pattern as the repository root) unless create-next-app already generated an equivalent file.
3. Restore the course checklist: merge the moved `README.md` content into the generated `app/README.md` (checklist section first), delete the temporary copy.
4. Verify `next.config.ts` does not enable `cacheComponents`; set `typedRoutes: true`; confirm `tsconfig.json` has `"strict": true` and add `"noUncheckedIndexedAccess": true`.
5. `npx shadcn@latest init` (Base UI "base" style as used by the AI Elements docs, Tailwind 4, CSS variables, base color neutral; `init` adds `@import "shadcn/tailwind.css"`, which provides the `shimmer` utility). Then, one command each, checking the plan first with `--dry-run`:
   - base components: `npx shadcn@latest add button input textarea select label card badge table dialog radio-group sonner skeleton separator tooltip spinner`
   - chat pattern: `npx shadcn@latest add message-scroller message bubble input-group`
   - message: `npx shadcn@latest add message bubble tooltip`
   - prompt input with attachments: `npx shadcn@latest add input-group attachment dropdown-menu`
   - tool calls: `npx shadcn@latest add trace code-block`
   Then copy the pattern code from the `.md` pattern pages (chat, message, prompt-input, tool, suggestion) into `src/components/chat/` and adapt it.
6. Install runtime deps: `ai@^7`, `@ai-sdk/react@^4`, `@openrouter/ai-sdk-provider@^3`, `zod@^4`, `sharp@^0.35`, `server-only`, `streamdown` (follow streamdown.ai for its Tailwind `@source` line); dev deps: `vitest`, `@vitest/coverage-v8`, `@playwright/test`, `tsx` (scripts).
7. Add npm scripts: `dev`, `build`, `start`, `lint`, `typecheck` (`tsc --noEmit`), `db:setup`, `db:migrate`, `db:reset`, `test` (ADR-006), `test:capture` (ADR-006), `test:preflight`, `test:unit` (local fast loop, no models — not a substitute for `npm test`).

### 3.2 Pages and components
| Route | Rendering | Components | Data source |
|---|---|---|---|
| `/` | Server | redirect | — |
| `/cases` | Server | `AppHeader` (logo, nav, "Data biznesowa: …"), `CaseFilters` (client, URL search params), `CaseTable` | `readQueries.getCaseList` |
| `/cases/new` | Client form inside server shell | `CaseForm`, `OrderLookup`, `OrderSummary`, `OrderItemPicker`, `PhotoDropzone`, `FieldWarning`, `PipelineProgress` | `GET /api/orders/{id}`, `POST /api/cases` (NDJSON) |
| `/cases/[id]` | Server loads case + messages; client `CaseView` | `CaseChat` (AI Elements), `DecisionPanel` (`CaseSummary`, `PhotoPreview`, `ImageDescription`, `RuleResults`, `KnownIssueBox`, `JevJudgments`, `FlagsList`, `RoutingReasons`), `DecisionBar` (`ConfirmButton`, `OverrideForm`), `ReassessButton`, `StageErrorBanner` | `getCaseDetail`; `POST /api/cases/{id}/chat`, `/decision`, `/assessments` |
| `/analytics` (Phase 2) | Client | `AnalyticsChat` (AI Elements), `ResultTable`, `SqlToggle`, `SuggestionChips` | `POST /api/analytics/chat` |
| `/stats/overrides` (Phase 2) | Server + client date range | `DateRangePicker`, `OverrideSummary`, grouped tables | `GET /api/stats/overrides` |

### 3.3 Case form behaviour
- Zod schema `CaseFormSchema` in `src/lib/schemas` used client-side (instant field errors) and server-side (authoritative). Conditional rule: description required when type = complaint.
- Order lookup on blur/Enter of the order field (debounced 300 ms) → `OrderSummary`; one item → autofill category/model/purchase date; several → required `OrderItemPicker` (radio list); 404 → field error and submit disabled while the field holds that number.
- Mismatch warnings computed client-side from the loaded order (date, category, model, status), shown under the fields; the server recomputes them (`PRODUCT_MATCH`, `PURCHASE_DATE` rules).
- Photo: drag-and-drop or picker, client pre-check size ≤ 10 MB and accept `image/jpeg,image/png,image/webp` for UX only; server sniffs content (ADR-002).
- Submit → `fetch` multipart; read the NDJSON body with a stream reader; `PipelineProgress` shows the 4 stages; on `done` → `router.push('/cases/{id}')`; on `error` → failed stage with "Spróbuj ponownie" (`POST /assessments {mode:'retry'}`) and "Przejdź do sprawy".
- Date picker `max` = business date passed from the server shell.

### 3.4 Case chat (AI Elements + `useChat`)
- `useChat({ id: caseId, messages: initialMessages, transport: new DefaultChatTransport({ api: '/api/cases/{id}/chat', prepareSendMessagesRequest: send only { id, message } }) })`.
- Layout: `MessageScrollerProvider` → `MessageScroller` (height-constrained parent) → `MessageScrollerViewport` → `MessageScrollerContent` (`aria-busy` while `status` is `submitted`/`streaming`) → one `MessageScrollerItem` per message (`scrollAnchor` on user turns) + `MessageScrollerButton`.
- Message: `Message` (`align="end"` for user turns) → `MessageContent` → `Bubble`/`BubbleContent`; assistant text parts rendered with Streamdown; `MessageFooter` for the proposal number and time.
- Part mapping (the components do not read AI SDK parts; `CaseChat` maps them): `text` → Streamdown; `file` → `Attachment` with `AttachmentMedia variant="image"` from `part.url`/`part.mediaType`/`part.filename`; `tool-lookupOrder` / `tool-lookupComplaintHistory` / `tool-searchProductCards` → `Trace` + `TraceCollapsible`: `input-streaming`/`input-available` → `TraceLine status="running"`, `output-available` → collapsible "Sprawdzono: …" with a Polish summary and the JSON output in `CodeBlock size="sm"`, `output-error` → `TraceLine status="error"` with `part.errorText`. Proposal messages (`metadata.kind = 'proposal'`) render with the header "Propozycja decyzji #n".
- Prompt input: `InputGroup` + `InputGroupTextarea`, `InputGroupAddon align="block-start"` showing at most one `Attachment` chip, `InputGroupAddon align="block-end"` with the attach and send `InputGroupButton`s, hidden `<input type="file" accept="image/jpeg,image/png,image/webp">` (one file); `sendMessage({ text, files })`. Disabled when the case is closed or `status` is `submitted`/`streaming`. Waiting indicator: text "Agent analizuje…" with the `shimmer` class while `status === "submitted"`.
- Analytics (Phase 2) reuses the same pieces; suggestions are a horizontal row of `Button variant="outline" size="sm"` calling `sendMessage({ text })`.
- After the "Oceń ponownie" stream finishes, the page calls `router.refresh()` to reload the server data (new proposal message + panel); `useChat` is re-keyed by assessment count so the new stored messages appear.
- Errors from `useChat` (`error` state) show an inline retry ("Wyślij ponownie").

### 3.5 Decision panel and bar
- Pure presentational components fed by `getCaseDetail`; labels from `src/lib/labels` (Polish for categories, reasons, rule codes, statuses, decisions).
- Jev rows: label, value ("tak"/"nie"/option), probability as percentage with one decimal, threshold, badge "niska pewność" when low.
- `DecisionBar`: shows proposed decision; `Zatwierdź` rendered only when status = `ready_to_confirm`; `Zmień decyzję` opens inline form (radio decision + textarea note ≥ 10 chars, live counter); after success `router.refresh()`.
- Closed state: final decision, source (AI / człowiek), note, time; chat input disabled.

### 3.6 Design tokens
- Map `assets/design-tokens.json` to Tailwind 4 `@theme` variables in `src/app/globals.css` (primary `#800000`, primaryBright `#C00000`, logo red/grey, accent blue, warning, error, success, backgrounds, font family, radii, shadows) and to shadcn CSS variables (`--primary`, `--destructive`, …).
- Copy `assets/logo.svg` and `assets/favicon.png` into `app/public/` (favicon as `src/app/icon.png`).
- Status badges: warning colour for `requires_human` and form warnings, success for `ready_to_confirm` and closed-accept, error colour for `analysis_error`.
- Desktop only (PRD); minimum supported width 1280 px; the case view uses a two-column grid (chat ~2/3, panel ~1/3).

---

## 4. Data Structures

- `CaseFormValues`: type, orderId?, orderItemProductId?, category, modelName, purchaseDate, reasonCategory, description?, photo (File).
- `PipelineEvent` (NDJSON line): `{ type: 'case-created', caseId }` | `{ type: 'stage', stage: 'image'|'rules'|'jev'|'agent', status: 'running'|'done'|'failed' }` | `{ type: 'done', caseId, status }` | `{ type: 'error', stage, code, message }`.
- `CaseDetailView`: case fields, photos with URLs, current assessment (rules, Jev rows, routing reasons, flags, image description, proposal), previous assessments (collapsed), decision.

---

## 5. Interface Contracts

UI ↔ backend mapping of the decision flow:

| Flow step | UI component | Endpoint / server call |
|---|---|---|
| formularz | `CaseForm`, `OrderLookup` | `GET /api/orders/{id}`, `POST /api/cases` |
| analiza zdjęcia | `PipelineProgress` stage `image` | inside `POST /api/cases` (pipeline stage `image`) |
| reguły | stage `rules` | pipeline stage `rules` |
| Jev | stage `jev` | pipeline stage `jev` |
| decyzja LLM | stage `agent` | pipeline stage `agent` → stored first message |
| czat | `CaseChat` | `POST /api/cases/{id}/chat` |
| ponowna ocena | `ReassessButton` | `POST /api/cases/{id}/assessments {mode:'reassess'}` |
| decyzja człowieka | `DecisionBar` | `POST /api/cases/{id}/decision` |

---

## 6. Technical Decisions

### D-401 shadcn AI Elements + plain `useChat`
**Status:** Accepted (user decision) · **Date:** 2026-12-03
**Context:** Need streaming chat components; candidates AI Elements and assistant-ui.
**Decision:** AI Elements patterns from shadcn/ui (copied into `src/components/ai-elements` / `ui`), driven by AI SDK 7 `useChat`.
**Rejected alternatives:**
- assistant-ui: complete runtime/thread layer over `useChat`; the AI SDK 7 adapter `@assistant-ui/ai-sdk` is 0.0.x; cloud-oriented thread persistence; custom transport with caseId and form-first seeding is harder.
- Old `ai-elements` npm CLI package: deprecated end of November 2026 in favour of shadcn.
- Hand-built chat: re-implements markdown, tool and attachment rendering.
**Consequences:** (+) thin, owned code; tokens apply via shadcn variables. (-) The patterns are copied code, not a package; mapping of AI SDK parts to components (§3.4) is our code and is covered by E2E.
**Review trigger:** Need for multi-thread chat management or branching conversations.

### D-402 Next.js 16 via create-next-app with `--src-dir`, npm, no Cache Components
**Status:** Accepted · **Date:** 2026-12-03
**Context:** Empty `app/` with a README; repo-level git; Windows PowerShell.
**Decision:** The command in §3.1; all DB-backed pages are dynamic Server Components; Cache Components off to avoid stale case data.
**Rejected alternatives:** `--empty` (removes Tailwind/ESLint setup we need); `--api` (headless, no UI); manual setup (config conflicts, against course guidance).
**Consequences:** (+) official defaults, generated `AGENTS.md`. (-) README juggling step.
**Review trigger:** Need for static caching or deployment to a CDN.

### D-403 Pipeline progress via NDJSON, not via the chat stream
**Status:** Accepted · **Date:** 2026-12-03
**Context:** The form view is not a chat; it only needs stage events and the final case id.
**Decision:** Plain NDJSON response read with a stream reader.
**Rejected alternative:** AI SDK custom data parts in a UI message stream — couples the form to chat transport types without benefit.
**Review trigger:** Showing the proposal text streaming during the pipeline.

---

## 7. Diagrams

### Component tree
```mermaid
flowchart TD
  L[layout: AppHeader] --> CL[/cases: CaseFilters, CaseTable/]
  L --> NW[/cases/new: CaseForm/]
  NW --> OL[OrderLookup → OrderSummary, OrderItemPicker]
  NW --> PD[PhotoDropzone]
  NW --> PP[PipelineProgress]
  L --> CV[/cases/:id: CaseView/]
  CV --> CC[CaseChat: Conversation, Message, Tool, PromptInput + Attachment]
  CV --> DP[DecisionPanel: CaseSummary, PhotoPreview, ImageDescription, RuleResults, KnownIssueBox, JevJudgments, FlagsList, RoutingReasons]
  CV --> DB[DecisionBar: ConfirmButton, OverrideForm]
  CV --> RB[ReassessButton]
  L --> AN[/analytics: AnalyticsChat - Phase 2/]
  L --> ST[/stats/overrides - Phase 2/]
```

### Form submit and navigation
```mermaid
sequenceDiagram
  actor SA as Support agent
  participant F as CaseForm
  participant API as POST /api/cases
  participant P as PipelineProgress
  participant R as router
  SA->>F: submit
  F->>F: Zod client validation
  F->>API: multipart
  API-->>F: {"type":"case-created","caseId"}
  F->>P: show stages
  API-->>P: stage image running/done
  API-->>P: stage rules done
  API-->>P: stage jev done
  API-->>P: stage agent done
  API-->>P: {"type":"done","caseId","status"}
  P->>R: push /cases/:id
```

---

## 8. Testing Strategy

| Scenario | Type | Input | Expected output | Edge cases |
|---|---|---|---|---|
| Form validation | Unit (schema) | complaint without description; purchase date after business date; no photo | Polish error messages from PRD AC-04/05/08 | whitespace-only description |
| Labels completeness | Unit | all enum codes | every code has a Polish label | new reason category in data → test fails |
| Complaint E2E | E2E (real) | ADR-006 E2E-1 | case view with first message and panel | — |
| Return E2E | E2E (real) | ADR-006 E2E-2 | — | WebP upload |
| Visual check | Manual QA | screenshots of 3 screens | matches brand tokens, logo top-left, Polish text | 1280 px width |

### Technical acceptance criteria
- TAC-004-01: `npm run build` produces no TypeScript or ESLint errors and no `"use client"` module imports from `src/server`.
- TAC-004-02: The case page renders server-side with the stored first message present in the initial HTML.
- TAC-004-03: `Zatwierdź` is absent from the DOM for cases with status other than `ready_to_confirm`.
- TAC-004-04: All visible UI strings come from Polish text in components or `src/lib/labels`; an E2E check finds none of the English enum codes (`requires_human`, `partial_refund`, …) in rendered text.
