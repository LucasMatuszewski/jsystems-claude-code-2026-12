---
name: write-implementation-plan
description: Create a reviewable, execution-ready implementation plan from an agreed PRD and ADRs - every decision closed first and fixed in the source docs, an authoritative task dependency matrix (outcome, links, prerequisites, owner/model, editable files, verification, status), TDD per task, recorded-real integration mocks, real-endpoint eval/E2E/manual QA, critical path, hotspots, rollback and Definition of Done - with agent delegation either to the host tool's built-in subagents only, or also to external headless CLI agents (claude -p, codex exec, opencode run, copilot -p). Use whenever the user asks for an implementation plan, execution plan, task or work breakdown, dependency matrix, agent orchestration or delegation plan, or says "plan before we implement", "split this into tasks for agents" or "prepare the plan for a new session", even without the word "plan". Not for writing the PRD or ADRs themselves.
---

# Write Implementation Plan

The plan is the single document a **fresh orchestrator session** executes. It contains decisions already made and verified, never a log of how they were reached. Everything an implementing agent could trip over (contradictions, unknown versions, unchecked commands, ignore rules, budgets) is resolved during planning, in the documents where it belongs.

`references/lessons-learned.md` lists the real corrections behind every rule below. Read it once when you first use this skill; it explains the why in more detail.

## Principles

1. **Close every decision before presenting the plan.** Collect every ambiguity, conflict and open question from the PRD, ADRs, AGENTS.md/CLAUDE.md, `.gitignore`, env template and the user's brief. Resolve each with the user, then write the answer into the source document. The plan has no "decisions", "contradictions", "open questions", "assumptions" or "first task" section: an implementer who sees two versions of the truth may follow the wrong one.
2. **Ask interactively, with a recommendation.** Use the host's question tool (Claude Code `AskUserQuestion`; elsewhere a numbered multiple-choice block): at most 4 questions per round, the recommended option first marked "(Recommended)", one line of trade-off per option. Research before asking so the recommendation carries evidence. When the user answers "Other" with a policy (for example "integration uses recorded real mocks"), apply it everywhere it touches, not only to the question asked.
3. **Verify, don't assume.**
   - Pin the **latest** released version of every model, API and library and record the check date. A version named in the brief is a starting point, not the answer.
   - Make one real request to each external API with representative input (synthetic data, real sample files).
   - Run every command the plan will use, or read its `--help`. Use `npx --yes <pkg>@latest` for tools that are not installed.
   - Look up docs in this order: Context7 → `<tool> --help` → vendor web pages.
   - No `UNVERIFIED`/`TBD`/"to confirm" may survive in the docs at approval.
4. **Secrets stay opaque.** Never read, create or print `.env*` files or key values. Check that a key exists through the provider's key endpoint. On Windows, a user environment variable is invisible to shells started before it was set: read it from the user scope or restart the shell. The application should have defaults for every variable except the credentials.
5. **Test policy (default — confirm it, then write it into the testing ADR):**
   - Unit tests make no network calls.
   - Integration tests replay only recordings captured from real calls. They check a request fingerprint, have a capture command, and a mismatch fails with an instruction to re-capture. Never hand-written from documentation.
   - Evaluation, E2E and manual QA always use real endpoints.
   - One test command runs everything; missing credentials fail, never skip.
   - A hard cost cap per real-call run is enforced in code.
   - Each performance target is explicitly either a gate or a reported metric.
6. **Self-contained.** A new session with no memory of the planning conversation must be able to execute the plan from the plan, PRD, ADRs and repo rules alone.
7. **Planning is not authorization.** Writing the plan does not authorize execution, dispatching implementation agents, creating issues, pushing or merging. Each needs the user's explicit OK.
8. **Validate mechanically.** Run `scripts/check-plan.mjs` before every presentation; it fails on forbidden sections, markers, broken numbering, unknown or cyclic prerequisites, wrong columns and external rows without a fallback.

## Choose the delegation path

Ask if the user has not said it (recommend Path A unless they want other models or tools):

| | Path A — built-in subagents only | Path B — built-in + external headless CLIs |
|---|---|---|
| Workers | The host tool's own subagents (Claude Code, Codex, Copilot, OpenCode…) | Same, plus separate processes: `claude -p`, `codex exec`, `opencode run`, `copilot -p` |
| Read | `references/path-a-builtin-subagents.md` | `references/path-b-headless-cli.md` (and Path A) |
| Template | `assets/plan-template-builtin.md` | `assets/plan-template-headless.md` |
| Extra planning work | Verify the subagent mechanism and model overrides | Also verify each CLI's version, flags, models, billing and instruction files, and **probe a harmless launch from the dispatching harness**: hosts may block auto-approved external agents |

## Workflow

### 1. Inputs and baseline
Read the PRD, every ADR, root and nested AGENTS.md/CLAUDE.md, `.gitignore`, the env template, design references, and the data README. Inspect the actual repository: application folder, build descriptors, lockfile, tests, entry points. Run `git status`, branches and open PRs. Record what exists, every verified command with its result, and baseline failures. Leave unrelated local changes untouched and never stage them.

### 2. Research and probes
For each technology in the ADRs:
- latest version and the API shapes the plan relies on (Context7);
- component and package names;
- scaffold command flags (`--help`);
- one live call per external API, saved as evidence in the scratchpad (not yet in the repo);
- the issue tracker's permissions (create / comment / close);
- the subagent mechanism (Path A);
- the external CLI probes (Path B).

### 3. Decision closure
List every item that is not yet decided. Always cover this checklist; skip an item only if a source document already answers it:

- **Branches and PRs:** which branch implementation runs on; whether the planning docs get their own branch and draft PR; the push policy (only at PR gates, after explicit OK).
- **Test policy** (principle 5), the **cost cap** value, and which performance targets are gates and which are only reported.
- **Credentials:** where they live (environment variable vs file), and the defaults for every other variable.
- **Versions:** pinned model, API and library versions (latest verified).
- **Domain rules** the PRD left as assumptions: dates and inclusivity, edge cases, retention, one-click vs. confirm.
- **Workers:** orchestrator model, worker model tiers, and the delegation path with its CLIs.
- **Issues and briefs:** one issue per row? Are briefs committed (where), and are the plan and briefs deleted after the Definition of Done?
- **Manual QA:** tooling (verified command) and the visual reference.
- **Repo hygiene:** ignore rules (briefs, runtime data, reports, test databases), the env template, and nested agent rules (`CLAUDE.md` containing `@AGENTS.md` next to every nested `AGENTS.md`).

Ask in rounds (principle 2). After each round, edit the source documents immediately:
- PRD: requirements and business rules;
- ADRs: technical decisions, with the date and "user decision";
- AGENTS.md: repository conventions;
- `.gitignore` / env template: hygiene. Verify with `git check-ignore -v <path>`. Negating a path inside an ignored directory requires rewriting the parent rule as `dir/*`.

Then grep the docs for the old wording of every changed decision and fix leftovers.

### 4. Draft the plan
Copy the template for the chosen path to `docs/plans/<plan-name>-implementation-plan.md` (or the location the repo uses) and fill every `{{placeholder}}`. Matrix rules:

- **Columns, in this order:** Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model | Editable files | Verification and handoff | Status.
- **TDD:** every implementation row names its failing-first test and the reason it should fail; the orchestrator reproduces Red and Green.
- **Files:** editable files are exact paths or globs. Rows in the same parallel window never share a file. Shared files (lockfile, schemas, migrations, global config, test-runner config, nested agent rules) are orchestrator-owned hotspots.
- **Real checks:** runtime rows include a real check (start the app, exercise the endpoint or screen); startup is recorded separately from build and tests.
- **Contracts early:** external contract captures get their own early row, right after their input exists.
- **Owner/model:** the cheapest model likely to pass on the first try, plus an escalation path. External rows name their built-in fallback: `EXT codex <model> → fallback Sub-Haiku`.
- **Tracking:** Status is one of `todo`, `brief-ready`, `running`, `review`, `done (<hash>)`, `blocked`, `cut`. T00 creates the issues; the last row is close-out.
- **Gates:** phase gates are manual QA → independent review by a fresh strongest-model subagent (given the diff and the docs, not your conclusions) → PR update and push after the user's OK.

Then write the critical path, parallel windows, hotspots, execution protocol, failure handling with an ordered list of cuts, and the Definition of Done.

### 5. Validate
Run:

`node <skill-dir>/scripts/check-plan.mjs docs/plans/<plan>.md --docs docs/PRD.md docs/ADR AGENTS.md`

Fix every error; read every warning. Also grep that each cited AC, TAC, decision ID, error code and file path exists. Renumbering after removing a row means updating every reference.

### 6. Present for review
Keep `Status: DRAFT, awaiting review`. In chat, summarize:
- what was decided and where it was written;
- the phases and the critical path;
- the delegation path;
- anything you could not verify, and why. This must be empty, or the plan is not ready.

Ask one question: approve, or review first.

### 7. On approval
1. Change the status line to `APPROVED by the user on <date>`. Rewrite T00 so it does only what remains (usually: create the issues).
2. Commit in logical groups, staging named paths only:
   - `Docs: finalize PRD and ADR decisions…`
   - `Chore: ignore rules and env template…`
   - `Docs: approved implementation plan…`
3. Push only if the user asked.
4. Offer the docs-only branch and a draft PR if that was agreed or the user wants reviewers to see the docs apart from the code.
5. Give a ready-to-paste prompt for the fresh orchestrator session:

> Execute `docs/plans/<plan>-implementation-plan.md` as the orchestrator, starting with T00. Follow its Execution protocol; write each brief from the brief template to `<briefs folder>` before dispatch; never push without my explicit OK.

### 8. During execution (rules the plan carries for the orchestrator)
- **Briefs:** written from `assets/brief-template.md` just before dispatch, and committed with their row.
- **Acceptance:**
  - read the full diff;
  - reject edits outside the file list (Path B: `git status --short` after every external run);
  - reproduce Red and Green;
  - run typecheck and lint;
  - do the runtime check;
  - commit named paths only.
- **Tracking:** the Status column carries the commit hash. If the tracker token cannot close issues, commits carry `Closes #N`.
- **Changed requirements:** a requirement that changes during execution is fixed in the PRD/ADR first. If a docs branch exists, cherry-pick the docs commit there too.

### 9. Close-out
After the human merges the final PR, delete the plan and the briefs in one commit. Git history keeps them.

## Files in this skill
- `references/lessons-learned.md` — the corrections behind each rule (read once).
- `references/path-a-builtin-subagents.md` — Path A workflow, mechanism discovery, model tiers.
- `references/path-b-headless-cli.md` — Path B workflow, verified CLI recipes, scope enforcement, failure handling.
- `assets/plan-template-builtin.md`, `assets/plan-template-headless.md` — plan templates (Path A / Path B).
- `assets/brief-template.md` — worker brief, with an extra block for external runs.
- `scripts/check-plan.mjs` — mechanical plan validator (Node 18+, no dependencies; `--template` allows placeholders, `--docs` scans source documents).
