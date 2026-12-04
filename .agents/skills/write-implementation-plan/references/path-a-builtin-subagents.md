# Path A — built-in subagents only

Use this path when the user wants delegation to stay inside the agent tool that runs the orchestrator (Claude Code, Codex, GitHub Copilot, OpenCode or another host), with no external CLI processes. Template: `assets/plan-template-builtin.md`.

## When it fits
- One tool, one subscription/billing, one permission model.
- The host's own safety checks apply to every worker automatically.
- Simplest to audit: every worker's diff lands in the same checkout through the same tool.

## 1. Discover the host's delegation mechanism (during planning)
Read the host's current docs (Context7 or vendor docs) and `--help`; do not rely on memory. Record in the Baseline table what you verified:

| Question | Record |
|---|---|
| How is a subagent started? | Tool or command name |
| Can the model be chosen per subagent? | Allowed values (e.g. Claude Code `Agent` tool `model: "sonnet" \| "haiku" \| "opus"`) |
| Can it run in the background / in parallel? | Yes/no, how results come back |
| Does it get a fresh context? | Yes → the brief must be self-contained |
| Can its tools/permissions be narrowed? | e.g. custom agent definition with a tool list (Claude Code `.claude/agents/*.md`); only create one for a recurring role |
| Which instruction files does it load? | e.g. Claude Code: `CLAUDE.md` (root and nested); Codex/OpenCode/Copilot: `AGENTS.md` — verify for the version installed |

Known examples (verify the installed version before relying on them):
- **Claude Code** — `Agent` tool with `subagent_type: "general-purpose"` and a `model` override; `run_in_background` for parallel windows; custom roles in `.claude/agents/*.md`.
- **Codex, Copilot, OpenCode** — check whether the installed version offers built-in subagents or custom agents (docs, `--help`). If it does not, Path A degrades to **sequential execution in the orchestrator session**, one row at a time, each row started from its brief as if it were a fresh context.

## 2. Model tiers
Assign the cheapest model that can pass acceptance on the first try, and an escalation path:

| Tier | Typical rows |
|---|---|
| Strongest (orchestrator model) | Contracts, prompts that decide quality, threshold tuning, independent review, anything on the critical path that failed twice |
| Mid (e.g. Sonnet) | Most implementation rows with TDD |
| Small (e.g. Haiku) | Fully specified, bounded rows: pure functions, simple routes, data files with a validator |

Escalation: small → mid → strongest after one or two failed acceptance rounds; record the reason in the row's Owner/model cell.

## 3. Workflow
1. **Plan approved** → orchestrator (strongest model, ideally a fresh session) loads the plan.
2. For each parallel window: write one brief per row from `assets/brief-template.md`, save it under the agreed briefs folder (e.g. `docs/.agent-briefs/<plan>-<task>.md`), commit it with the row.
3. Dispatch: critical-path rows in the foreground; parallel rows in the background. Tell each worker which rows run at the same time and which files they own.
4. Workers edit only their files, never stage, commit, push, switch branches or install dependencies; they return a summary of the diff and the command outputs.
5. Acceptance (orchestrator): read the full diff → reject edits outside the file list → reproduce Red and Green → typecheck/lint → runtime check for runtime rows → update Status with the commit hash → commit named paths only.
6. Dependencies and shared files (lockfile, schemas, migrations, config) are changed only by the orchestrator between windows.
7. At phase gates: manual QA on the real app, independent review by a fresh strongest-model subagent given the diff and docs (not the orchestrator's conclusions), PR update; push only after the user's explicit OK.

## 4. Failure handling specific to this path
- The host refuses a model override → run the row with the default model or sequentially in the orchestrator.
- Background worker never returns → stop it, restore its files (`git restore -- <files>`, delete new files), re-dispatch in the foreground.
- Context exhaustion in the orchestrator → the plan and Status column are the state; a new session continues from them.
