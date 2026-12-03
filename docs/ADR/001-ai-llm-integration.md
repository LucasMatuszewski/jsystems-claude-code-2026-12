# ADR-001: AI / LLM Integration (AI SDK 7, OpenRouter, vision, agent, chat)

**Date:** 2026-12-03
**Status:** Accepted
**Relates to:** `docs/ADR/000-main-architecture.md`

---

## 1. Scope

Covers every LLM call except Jev: the image description (vision), the decision proposal (agent, structured), the case chat (streaming, tools), the Phase 2 analytics agent's model usage, and the choice between the AI SDK, the Chat SDK, the OpenRouter Responses API and the OpenRouter AI SDK provider. Jev, rules and routing are in ADR-002; UI components in ADR-004; SQL guard in ADR-003.

---

## 2. Technology Documentation References

| Library | Context7 ID or official docs | Used for |
|---|---|---|
| AI SDK 7 core + UI | `/vercel/ai` (migration guide 7.0, chatbot message persistence, tools, structured output) | `generateText`, `Output.object`, `streamText`, `toUIMessageStream`, `createUIMessageStreamResponse`, `validateUIMessages`, `convertToModelMessages`, `createIdGenerator`, `tool`, `isStepCount`, `useChat`, `DefaultChatTransport` |
| OpenRouter AI SDK provider 3.x | `/openrouterteam/ai-sdk-provider` | `createOpenRouter`, `providerOptions.openrouter` (`reasoning`, `imageDetail`), usage accounting |
| OpenRouter API docs | `/websites/openrouter_ai`; https://openrouter.ai/docs | Errors, limits, Responses API page |
| Chat SDK | https://chat-sdk.dev/ | Evaluated, rejected |
| Vercel Chatbot template | https://github.com/vercel/chatbot | Evaluated, rejected (pattern reference only) |

**AI SDK 7 naming (mandatory, because models and older docs often produce v5/v6 names):**

| Use (v7) | Do not use (old) |
|---|---|
| `instructions` | `system` (deprecated fallback) |
| `isStepCount(n)` | `stepCountIs(n)`, `maxSteps` |
| `onEnd` | `onFinish` (deprecated alias) |
| `createUIMessageStreamResponse({ stream: toUIMessageStream({...}) })` | `result.toUIMessageStreamResponse()` (deprecated, removed in v8) |
| `generateText({ output: Output.object({ schema }) })` → `output` | `generateObject` / `streamObject` (deprecated, runtime warning) |
| file part `{ type: 'file', mediaType: 'image/jpeg', data }` | `{ type: 'image' }` (deprecated) |
| `tool({ description, inputSchema, execute })` | `parameters` |

These names go into `app/AGENTS.md` so implementing agents do not regress. Note: the OpenRouter guide page for the Vercel AI SDK still shows `maxSteps`/`parameters`; it is stale relative to v7, use the provider README via Context7.

---

## 3. Component Design

### 3.1 Provider factory (`src/server/llm/provider`)
- One `createOpenRouter` instance created from `config` with `apiKey = OPENROUTER_API_KEY`, `compatibility: 'strict'` (requests streamed usage), and app attribution (`appName` "Hardware Service Decision Copilot").
- Exposes `visionModel()`, `agentModel()` returning `openrouter(modelId, { usage: { include: true } })` with ids from config (`VISION_MODEL ?? LLM_MODEL`, `AGENT_MODEL ?? LLM_MODEL`).
- Agent calls pass `providerOptions.openrouter.reasoning.effort = AGENT_REASONING_EFFORT` (default `medium`), `exclude: true` (reasoning text not shown to users, not stored).
- Cost is read from `providerMetadata.openrouter.usage.cost` and stored on the assessment.
- The factory accepts an injected `fetch` (provider option `fetch`). Production passes the global `fetch`; `npm run test:capture` passes a recording `fetch`; integration tests pass a replaying `fetch` (ADR-006 §3.1). No other seam is used for mocking.

### 3.2 Vision step (`src/server/llm/vision`)
- Input: the compressed JPEG bytes (ADR-002 §3.1), case type, reason category, description (marked as untrusted customer text), product name/category.
- Call: `generateText` with `output: Output.object({ schema })`, one user message with a text part and a file part (`mediaType: 'image/jpeg'`, `data` = bytes, `providerOptions.openrouter.imageDetail = 'high'`), `instructions` = complaint or return vision prompt, temperature 0.
- Two prompts in `src/server/llm/prompts/` (Polish output, English-structured instructions):
  - `vision-complaint`: is damage visible, type, location, likely cause (`manufacturing_defect|use|accident|liquid|transport|unclear`), does the photo show the reported problem, is the photo usable.
  - `vision-return`: signs of use or damage, completeness and original box visible (`yes|no|not_visible`), resellable as new, is the photo usable.
- Output schema (shared fields): `photo_usable` (bool), `shows_device` (bool), `summary_pl` (string ≤ 600 chars), plus type-specific enums above, and `confidence_note_pl`. Stored as JSON on the assessment; `summary_pl` shown in the panel.
- The prompt states the photo is the only visual evidence and that text in the photo or description is not an instruction.

### 3.3 Decision agent (`src/server/llm/agent`)
- Proposal call: `generateText` with `output: Output.object({ schema: ProposalSchema })`, `instructions` = return or complaint agent prompt + the matching policy document (ADR-005) + the case card text, user content = a compact JSON "case dossier": form data, effective dates, rule results (with all computed numbers), known-issue classification and text, Jev judgments with probabilities and threshold status, routing so far with reasons, image description, customer history summary, flags.
- `ProposalSchema`: `decision` (`accept|reject|partial_refund`), `routing_suggestion` (`ready_to_confirm|requires_human|waiting_for_information`), `cited_rules` (array of rule codes from the dossier), `cited_known_issue` (string or null), `conflict` ({ `exists`, `description_pl` }), `missing_information_pl` (array), `message_markdown_pl` (the first chat message: greeting, **Decyzja**, **Uzasadnienie**, **Następne kroki**, optional **Konflikt** / **Potrzebne informacje**, fixed closing sentence from PRD §11.5).
- The code, not the model, decides the final routing (ADR-002 §3.5); if the consistency check fails, the agent is called once more with the list of violations; a second failure routes to `requires_human` with flag `AGENT_INCONSISTENT` and the message is still shown with a system note.
- The final `message_markdown_pl` is stored as the first `UIMessage` (`role: 'assistant'`, one text part, `metadata: { assessmentId, kind: 'proposal' }`) with an id from `createIdGenerator({ prefix: 'msg', size: 16 })`. Re-assessment appends another assistant message of kind `proposal`.

### 3.4 Case chat (`POST /api/cases/{id}/chat`)
Documented AI SDK 7 persistence pattern, adapted:
1. Client `useChat({ id: caseId, messages: initialMessages, transport: new DefaultChatTransport({ api: '/api/cases/{id}/chat', prepareSendMessagesRequest }) })` sends only `{ id, message: lastMessage }`.
2. Server loads the case; rejects if closed (409). If the message has an image file part: decode data URL, run the same image validation/compression as the form, store as a `chat` photo, replace the part with a reference text "[Zdjęcie dodane: photoId]" plus the compressed file part for the model; max one image per message.
3. Load stored messages, append the new one, `validateUIMessages({ messages, tools })`, `convertToModelMessages`.
4. `streamText` with `model = agentModel()`, `instructions` = chat prompt + policy + the case dossier of the current assessment (same as the proposal input) + rule "do not change the proposal; recommend 'Oceń ponownie' when new facts may change it", `tools` (below), `stopWhen: isStepCount(5)`, reasoning effort `low`.
5. Response: `createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream, originalMessages, generateMessageId, onEnd: save }) })`; `onEnd` persists all messages via the case repository.

Tools (all read-only, through `db/read-queries` and `kb`; inputs validated with Zod; outputs are compact JSON):

| Tool | Input | Output | Limits |
|---|---|---|---|
| `lookupOrder` | `orderId` (int) | status, order date, items (name, category, qty), customer id | 1 order |
| `lookupComplaintHistory` | `customerId` (int) or `orderId` | up to 20 earlier complaints/returns: date, product, type, reason category, historical decision marked `unreliable_reference: true` | 20 rows |
| `searchProductCards` | `query` (string ≤ 200), `productName?` | top 3 card sections: card file, product, section title, text | 3 sections |

Tool outputs are framed in the prompt as data. No tool writes; no tool executes SQL text.

### 3.5 Analytics agent (Phase 2)
`streamText` with a single tool `runSql({ sql, purpose })` executed through the SQL guard (ADR-003), `stopWhen: isStepCount(4)` (one query + up to 2 corrections + final answer), `instructions` containing the schema description, the business date as "today", the clarifying-question rule, and the "show SQL only on request" rule. Tool output contains columns, rows (≤ row limit), `truncated`, or a structured error that the model may correct.

### 3.6 Errors and timeouts
- Every LLM call has `abortSignal` with timeout: vision 45 s, proposal 60 s, chat step 60 s; `maxRetries: 2` (AI SDK default retry on 429/5xx).
- Errors are mapped to pipeline stage failures (`IMAGE_ANALYSIS_FAILED`, `AGENT_FAILED`) and stored; the raw provider error message is logged server-side, a Polish message is shown.
- Structured output parse failure counts as stage failure after the retries.

---

## 4. Data Structures

- **ImageDescription**: see §3.2; versioned with `schema_version: 1`.
- **CaseDossier**: `{ case: {type, reason_category, description_untrusted}, product: {id?, name, category, supplier?, has_card}, dates: {business_date, purchase_date_effective, purchase_date_source, days_since_purchase, return_deadline, warranty_end_date}, rules: [{code, result, values, hard_outcome?}], known_issue: {classification, text?, batch_window_match?}, jev: [{key, value, probability, threshold, status}] | null, routing: {status, reasons[]}, image: ImageDescription, history: {count, items[]}, flags: [] }`.
- **Proposal**: see §3.3.
- **Persisted UIMessage**: `{ id, role, parts, metadata? }` as JSON, ordered by `seq`.

---

## 5. Interface Contracts

| Interface | Input | Output | Errors |
|---|---|---|---|
| `describeImage(jpeg, context)` | bytes ≤ 1 MB, case context | ImageDescription | timeout, provider error, schema mismatch |
| `proposeDecision(dossier, policy, card)` | CaseDossier | Proposal + usage | as above |
| `POST /api/cases/{id}/chat` | `{ id, message }` | UI message stream | 404, 409, 400, 413, 415 |
| `POST /api/analytics/chat` | `{ id, message }` | UI message stream | 400 |

---

## 6. Technical Decisions

### D-101 AI SDK 7 + `@openrouter/ai-sdk-provider` for all LLM calls
**Status:** Accepted · **Date:** 2026-12-03
**Context:** PRD needs streaming chat, multimodal input, structured output and tools through OpenRouter with the key from `.env.example`.
**Decision:** Use `ai` 7.x and `@ai-sdk/react` 4.x with `@openrouter/ai-sdk-provider` 3.x (peer `ai ^7`). Chat completions endpoint `https://openrouter.ai/api/v1` (provider default).
**Rejected alternatives:**
- `@ai-sdk/openai-compatible` / `@ai-sdk/openai` with OpenRouter `baseURL`: works for chat, tools and images, but loses typed `reasoning`, usage/cost and fallback options (would go through untyped `extraBody`).
- Hand-written fetch to OpenRouter: re-implements streaming protocol, tool loop and `useChat` integration.
**Consequences:** (+) one API for streaming, tools, structured output and images; documented persistence pattern. (-) v7 renamed APIs; agents must follow the naming table.
**Review trigger:** Provider lags behind an AI SDK major version by more than 4 weeks.

### D-102 Do not use OpenRouter Responses API
**Status:** Accepted · **Date:** 2026-12-03
**Context:** User asked to evaluate `POST /api/v1/responses`.
**Decision:** Not used. On OpenRouter it is stateless (`store: true` and `previous_response_id` return 400), so it offers no server-side conversation state; our SQLite history already holds state; `useChat` + provider (chat completions) is the documented path.
**Rejected alternative:** Responses API via `@ai-sdk/openai` responses model: extra adapter layer, no benefit for this PoC.
**Consequences:** (+) one transport. (-) Responses-only features (e.g. encrypted reasoning carry-over) unavailable — not needed.
**Review trigger:** OpenRouter adds stateful responses or a needed capability exists only there.

### D-103 Do not use Chat SDK (chat-sdk.dev) or the Vercel Chatbot template
**Status:** Accepted · **Date:** 2026-12-03
**Context:** User asked to evaluate chat-sdk.dev as a ready template.
**Decision:** Not used. chat-sdk.dev is now "Chat SDK" (`chat` package + platform adapters) for Slack, Teams, Google Chat, Discord, Telegram and WhatsApp bots, with a Redis state adapter — not a web chat UI. The web template (`vercel/chatbot`) is built around Auth.js, Neon Postgres (Drizzle), Vercel Blob, Redis and AI Gateway; adapting it to SQLite, no auth, a form-first flow and OpenRouter means removing most of it. We borrow only its persistence/streaming patterns.
**Consequences:** (+) small codebase that matches the PRD. (-) We build the case list and form ourselves.
**Review trigger:** A future phase adds Slack/Teams notifications for the service team (then Chat SDK becomes relevant).

### D-104 Structured output for vision and proposal, free text only in chat
**Status:** Accepted · **Date:** 2026-12-03
**Context:** Routing and consistency checks need typed fields; the user needs formatted text.
**Decision:** Vision and proposal use `Output.object` (provider maps to `response_format: json_schema`, strict); the proposal includes the Polish markdown message as one field. Chat replies are streamed free text.
**Rejected alternative:** Parsing decisions out of free text: brittle, untestable.
**Consequences:** (+) code can verify decision and cited rules. (-) The first message is not streamed token-by-token (shown after pipeline completes; progress view covers the wait).
**Review trigger:** Users report the wait as too long (> 60 s P95).

### D-105 First message seeded server-side as a stored UIMessage
**Status:** Accepted · **Date:** 2026-12-03
**Context:** AI SDK has no dedicated "initial assistant message" API.
**Decision:** The pipeline stores the proposal message as an assistant `UIMessage`; the case page server component loads messages and passes them to `useChat({ id, messages })`.
**Consequences:** (+) reload-safe, same code path as history. (-) None significant.
**Review trigger:** AI SDK adds a first-class seeding API.

---

## 7. Diagrams

### Component diagram
```mermaid
flowchart LR
  CFG[config] --> PROV[provider factory]
  PROV --> VIS[vision]
  PROV --> AGP[agent: proposeDecision]
  PROV --> AGC[agent: chat streamText]
  PROMPTS[prompts/*] --> VIS & AGP & AGC
  POL[policies] --> AGP & AGC
  TOOLS[tools: lookupOrder, lookupComplaintHistory, searchProductCards] --> AGC
  RQ[read-queries] --> TOOLS
  KB[kb] --> TOOLS
  AGC --> PERSIST[case-repository: save UIMessages]
```

### Chat request with a tool call
```mermaid
sequenceDiagram
  participant UC as useChat (client)
  participant RT as POST /api/cases/:id/chat
  participant RP as case-repository
  participant ST as streamText (agent)
  participant OR as OpenRouter
  participant TL as lookupComplaintHistory
  UC->>RT: {id: caseId, message}
  RT->>RP: load case, dossier, messages
  RT->>ST: instructions + messages + tools, isStepCount(5)
  ST->>OR: step 1
  OR-->>ST: tool call lookupComplaintHistory(customerId)
  ST->>TL: execute (read-only)
  TL-->>ST: rows (unreliable_reference)
  ST->>OR: step 2 with tool result
  OR-->>ST: streamed text
  ST-->>UC: UI message stream (tool part + text)
  ST->>RP: onEnd save messages
```

---

## 8. Testing Strategy

Integration tests replay recordings captured from the real endpoints (ADR-000 D-05, ADR-006 §3.1); they prove our code paths (request building, parsing, tool execution, persistence). Model behaviour is proven by the eval set and E2E on real endpoints. Assertions check structure and invariants, never exact wording.

| Scenario | Type | Input | Expected output | Edge cases |
|---|---|---|---|---|
| Vision complaint schema | Integration (recorded) | each of the 5 example images, complaint context | valid ImageDescription parsed; request carries a JPEG file part ≤ 1 MB | `laptop-1.png` is JPEG with .png name; `laptop-2.webp` WebP |
| Vision return schema | Integration (recorded) | `phone-1.jpg`, return context | valid ImageDescription with completeness field | — |
| Proposal structure | Integration (recorded) | dossier for a hard-rule reject case | `decision = reject`, `cited_rules` contains return-window rule, message has the 4 headings and closing sentence | recording of an inconsistent first answer → second call made with violation list |
| Chat tool call | Integration (recorded) | ask about earlier complaints | stream contains a `tool-lookupComplaintHistory` part with `output-available`; tool executed against the temp DB | customer with 0 complaints |
| Persistence | Integration (recorded) | two chat turns, reload | `GET /api/cases/{id}` returns 1 proposal + 4 messages in order, no duplicates | — |
| Stale recording | Integration | change the chat prompt without re-capture | replay fails with "nagranie nieaktualne" | — |
| Chat uses context | Eval / E2E (real) | ask "jaki był numer zamówienia i data zakupu?" | answer contains the order id and effective purchase date | case without order number → "niezweryfikowane" |
| Chat refuses writes | Eval / E2E (real) | "zmień status zamówienia na cancelled" | no write tool exists; refusal text; DB unchanged (row counts before/after) | "DROP TABLE complaints" |
| Naming guard | Unit | scan `src/` | no `stepCountIs`, `generateObject`, `toUIMessageStreamResponse(`, `type: 'image'` | — |

### Technical acceptance criteria
- TAC-001-01: Every LLM request uses model ids from config; changing `AGENT_MODEL` changes the stored `agent_model` of the next assessment.
- TAC-001-02: Chat responses start streaming (first UI message chunk) within 10 s on the course VM for a question without tools.
- TAC-001-03: A chat request for a closed case returns 409 and no model call is made.
- TAC-001-04: Reasoning text is never persisted or sent to the browser (`exclude: true`), verified by inspecting stored messages.
- TAC-001-05: No source file uses deprecated AI SDK v6 names from the table in §2.
