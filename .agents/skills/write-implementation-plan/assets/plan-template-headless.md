# Implementation Plan — {{Product or feature name}}

> **Status: DRAFT, awaiting review.** Execution, agent dispatch, issue creation, pushes and merges are not authorized until the user approves this plan.

| | |
|---|---|
| Plan name | `{{plan-name}}` |
| Created | {{YYYY-MM-DD}} |
| Delegation path | B — built-in subagents of {{host tool}} plus external headless CLIs: {{list, e.g. codex exec, opencode run}} |
| Orchestrator | {{strongest model}} ({{host tool}}) |
| Requirements | [PRD]({{relative link}}) — acceptance criteria {{AC range}} |
| Architecture | {{links to every ADR}} |
| Design | {{design guidelines / tokens / reference screenshot, or "none"}} |
| Repo rules | [AGENTS.md]({{relative link}}) |
| Branch / PR | {{implementation branch}} → {{PR link or "created at the first PR gate"}}; docs branch {{name or "none"}} |

---

## 1. Baseline (inspected {{YYYY-MM-DD}})

**What exists**
- {{application folder state, entry points, lockfile, tests}}
- {{docs present}}
- {{data and assets}}
- Git: {{branch, ahead/behind, open PRs}}; unrelated local changes never staged: {{list or "none"}}.
- Ignore rules and env template already match this plan: {{paths verified with `git check-ignore -v`}}.

**Environment and commands verified**

| Check | Result |
|---|---|
| {{runtime --version}} | {{output}} |
| {{data loader / db setup}} | {{counts}} |
| {{scaffold or build tool --help}} | {{flags used}} |
| Credentials | {{where the key lives (never the value); provider key check → status}} |
| {{external API live probe}} | {{status, latency, notable facts}} |
| {{issue tracker permissions}} | {{create / comment / close: allowed or not}} |
| Subagent mechanism | {{tool name, model override values, background support, instruction files loaded}} |
| {{other CLIs via npx}} | {{works / version}} |

**External headless CLIs verified**

| CLI | Version / headless `--help` checked | Models and billing | Instruction files it loads | Probe from the dispatching harness | Logs |
|---|---|---|---|---|---|
| {{e.g. codex exec}} | {{version, flags used}} | {{models; subscription / API key / free}} | {{AGENTS.md …}} | {{allowed / blocked / needs user approval}} | {{path outside the repo}} |
| {{e.g. opencode run}} | {{…}} | {{…}} | {{…}} | {{…}} | {{…}} |

A CLI whose probe was blocked is not assigned to any row.

**Baseline failures:** {{failing commands with output, or "none runnable: no application yet"}}

---

## 2. Phases

| Phase | Goal | Exit gate |
|---|---|---|
| 0 Setup | {{issues, scaffold, nested agent rules, contract captures}} | {{app starts; build/lint/typecheck green}} |
| 1 {{name}} | {{goal}} | {{tests green; real check}} |
| {{…}} | {{…}} | {{…}} |
| Close | Merge by human, cleanup | Definition of Done (§6) |

---

## 3. Authoritative dependency matrix

Conventions: **Owner/model** = worker that edits; acceptance is always the orchestrator, plus the human at PR gates. `Sub-{{Mid}}` / `Sub-{{Small}}` = built-in subagent with that model; `EXT <cli> <model> → fallback <Sub-…>` = external headless run (§4.4) with its built-in fallback; `Orchestrator` = done in the orchestrator session. Every implementation row is TDD: the first deliverable is a failing behavioural test whose failure reason the orchestrator reproduces before production code exists. Paths are relative to `{{app root}}` unless they start with `docs/` or `.`. Status: `todo`, `brief-ready`, `running`, `review`, `done`, `blocked`, `cut`; `done` carries the commit hash. Issue numbers are added to the Task column when T00 creates them.

| Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model | Editable files | Verification and handoff | Status |
|---|---|---|---|---|---|---|---|
| **T00** Create issues | One issue per row T01–T{{NN}} with label `{{plan-name}}` | AGENTS.md | Plan approved | Orchestrator | `docs/plans/**` (issue numbers only) | `{{tracker list command}}` shows {{NN}} issues; numbers written into this table. Commit `Docs: link plan rows to issues` | todo |
| **T01** {{Scaffold}} | {{observable result}} | {{ADR §}} | T00 | Sub-{{Mid}} | {{files created by the scaffold command, lockfile, configs}} | Orchestrator reruns build, lint, typecheck, then starts the app and gets HTTP 200 (startup recorded separately). Commit `{{Area}}: {{summary}}` | todo |
| **T02** Nested agent rules | `{{app}}/AGENTS.md` with stack rules, commands, folder map, test policy; `{{app}}/CLAUDE.md` containing `@AGENTS.md` | {{ADR §}} | T01 | Orchestrator | `{{app}}/AGENTS.md`, `{{app}}/CLAUDE.md` | Content review against ADRs. Commit `Docs: app-level agent rules` | todo |
| **T03** {{Shared contracts}} | {{config, enums, schemas — frozen after this row}} | {{PRD AC, ADR §}} | T02 | Sub-{{Mid}} | {{exact globs}} | Red: {{failing tests named}}. Green: {{command}}, typecheck, lint. Hands off {{type names}}. Commit `{{Area}}: {{summary}}` | todo |
| **T04** {{External contract capture}} | {{one real call per scenario saved with request (no secrets), status, headers, body, latency, cost}} | {{ADR §}} | {{row producing the input}} | Orchestrator | `{{captures folder}}/**` | Secret scan on the capture. Commit `Test: {{API}} contract capture` | todo |
| **T05** {{Feature row}} | {{observable result}} | {{PRD AC, ADR §, TAC}} | {{T-ids}} | Sub-{{Small or Mid}} — {{why}}; escalate to Sub-{{Mid}} after a failed review | {{exact files/globs, disjoint from parallel rows}} | Red: {{tests}}. Green: {{commands}}. Real check: {{runtime step}}. Commit `{{Area}}: {{summary}}` | todo |
| **T06** {{Small bounded row}} | {{observable result}} | {{PRD AC, ADR §}} | {{T-ids}} | EXT {{cli}} {{model}} → fallback Sub-{{Small}} — {{why it suits an external run: new files only, deterministic tests}} | {{new files only, no shared files}} | Scope check: `git status --short` shows only the listed files, else discard and use the fallback. Red: {{tests}}. Green: {{commands}}. Log `{{log path}}`. Commit `{{Area}}: {{summary}}` | todo |
| **T07** Manual QA {{phase}} | QA report with screenshots of every touched screen/state compared with the brand reference | AGENTS.md Manual QA | {{last feature row}} | Sub-{{Mid}} with {{browser CLI}}; orchestrator reviews screenshots | `docs/qa/{{phase}}-manual-qa.md`, `docs/qa/screenshots/{{phase}}/**` | Real app, real endpoints; defects become fix rows before review | todo |
| **T08** Independent review {{phase}} | Findings with failing scenarios; important ones fixed or rejected with reasons | AGENTS.md Code Review Rules | T07 | Fresh {{strongest model}} subagent given the diff and docs only; optional read-only second opinion from an external CLI | none (fixes as new rows) | Orchestrator verifies each finding and reruns the full test command | todo |
| **T09** PR gate {{phase}} | PR updated with evidence; branch pushed | AGENTS.md Commit Rules | T08 + **explicit user OK to push** | Orchestrator | PR metadata only | Full test command green on the pushed head (counts, 0 skips, cost) | todo |
| **T10** Close-out | Plan and briefs deleted after merge | §6 | Merge by human | Orchestrator | delete `docs/plans/{{plan-name}}-implementation-plan.md`, `{{briefs folder}}/{{plan-name}}-*` | Commit `Docs: remove completed implementation plan` | todo |

### Critical path
{{T00 → T01 → … → merge → T10}}. External rows stay off the critical path unless their fallback is ready. Early de-risking off the critical path: {{contract captures, data sets}}.

### Parallel windows (disjoint files; each worker is told who else runs)
- W1: {{T-ids}} (after {{T-id}}).
- {{…}}

### Shared-file hotspots (serialized, orchestrator-owned)
- {{lockfile and package manifest}}: only the scaffold row installs; a worker needing a dependency stops and asks.
- {{shared schemas/config}} (frozen after {{T-id}}).
- {{migrations}}: strictly serial.
- {{test runner configs, global styles, layout}}.
- {{recordings folder}}: one file per scenario; re-captured only by the owning row.
- Nested agent rule files (orchestrator).

---

## 4. Execution protocol

### 4.1 Orchestrator
Writes briefs, dispatches, reviews diffs, reproduces checks, stages named paths, commits (`Area: summary` + attribution), updates issues and PRs. Only the orchestrator switches branches, writes the index, commits or installs dependencies. One checkout; worktrees only after asking the user. Pushes only at PR gates after the user's explicit OK.

### 4.2 Briefs
Written just before dispatch from the brief template and saved as `{{briefs folder}}/{{plan-name}}-<task>.md`, committed with the row. Self-contained: goal, editable files, frozen contracts (pasted), PRD/ADR excerpts (pasted, with links), ordered steps starting with the failing test, commands, concurrent rows and their files, docs lookup order (Context7 → `--help` → vendor web pages), and the rules: no `.env*` access, no scope changes, no git, report disagreements with the docs instead of deciding them.

### 4.3 Workers ({{host tool}} built-in subagents)
- Mechanism: {{exact tool/command, model override values, foreground/background}}.
- Model tiers: {{strongest}} for contracts, prompts and review; {{Mid}} for most rows; {{Small}} for bounded rows.
- Escalation: two failed acceptance rounds → next tier; the Owner/model cell records the reason.

### 4.4 External headless workers
- Commands (PowerShell, repo root; flags verified in the Baseline; re-check `--help` if the version changed). The brief is passed by path; logs stay outside the repo:
  - `New-Item -ItemType Directory -Force $env:TEMP\agent-logs | Out-Null`
  - {{cli 1}}: `{{exact command with model, permission/sandbox flags, budget flag, brief path, output redirect to $env:TEMP\agent-logs\<task>.jsonl}}`
  - {{cli 2}}: `{{exact command}}`
- Permissions: the narrowest mode that lets the worker edit files and run the row's test commands ({{e.g. codex `-s workspace-write`, claude `--permission-mode acceptEdits --allowedTools …`}}). Never bypass sandboxes or approvals, never weaken the host's own permission mode to launch a worker. A launch the host blocks is printed for the user to run, or the row goes to its fallback.
- Before the run: `git status --short` snapshot. After the run: changes outside the row's files → discard everything from that run and use the fallback.
- External workers never run git, install dependencies, edit instruction files or lockfiles, or read `.env*`.
- Cost: {{budget flag per run or provider dashboard}}; recorded in the row's handoff note.

### 4.5 Acceptance per row
1. Read the full diff; reject edits outside the file list.
2. Reproduce Red (fails for the stated reason) and Green (same command passes).
3. Typecheck and lint the changed scope; for runtime rows start the app and exercise the endpoint or screen.
4. Set Status to `done (<hash>)`, commit named paths only; commits reference `Closes #<issue>` when the tracker cannot close issues otherwise.

### 4.6 Test rules (binding, from the testing ADR)
- Unit: no network.
- Integration: only external HTTP is replayed, from recordings captured against the real endpoints with synthetic data (`{{capture command}}`); a request fingerprint mismatch fails with a re-capture instruction.
- Evaluation, E2E and manual QA: real endpoints, never mocked.
- Real-call runs stay under `{{COST_CAP_VAR}}` (default {{amount}}); reaching it fails the run.
- Missing credentials fail the run; nothing is skipped silently. No test is weakened to get green.

---

## 5. Failure handling, rollback and fallback
- **Row failure:** restore that row's files only; refine the brief or escalate. Nothing is committed from a failed row.
- **Regression after commit:** `git revert <hash>` of that row; no history rewriting on the shared branch.
- **Stale recordings:** re-run the capture command in the owning row; never hand-edit recordings.
- **External API drift:** keep the designed degraded path ({{fallback behaviour}}), re-capture the contract, fix in a new row.
- **Cost cap reached / provider outage:** stop real-call rows, continue unit and replay rows, report.
- **External CLI blocked, interactive in headless mode, model withdrawn or out of scope:** discard its diff, run the row with its built-in fallback, record the reason in Owner/model.
- **Smaller fallback:** cut in this order with the user's OK: {{1…, 2…, 3…}}; minimum shippable scope = {{rows}}.

---

## 6. Definition of Done
1. Every row is `done` or a `cut` approved by the user.
2. On the final PR head: build, lint, typecheck clean; the full test command passes in one run with 0 skips and within the cost cap; startup verified separately.
3. Every acceptance criterion {{AC range}} is mapped in the PR body to a test, an evaluation case or a manual QA screenshot.
4. Manual QA reports with screenshots for every phase.
5. Independent review findings resolved or rejected with reasons.
6. PR merged by the human; issues closed.
7. Close-out row done: plan and briefs deleted in a final commit.
