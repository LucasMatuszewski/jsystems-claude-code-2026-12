# Implementation Plan — {{product or feature}}

> **Status: DRAFT, awaiting review.** This plan does not authorize implementation, agent dispatch, issue creation, commits, pushes or merges.

| | |
|---|---|
| Plan name | `{{plan-name}}` |
| Created / inspected | {{date}} |
| Delegation path | **A — built-in subagents only** in {{host and version}}, or sequential orchestrator if native subagents are unavailable |
| Orchestrator/model | {{verified host/model}} |
| Requirements | {{PRD link and AC range}} |
| Architecture | {{links to all applicable ADRs}} |
| Design / data | {{design system, data README, sample assets, or none}} |
| Repo rules | {{root and relevant nested instruction links}} |
| Branch / PR | {{implementation branch and approved PR strategy}} |

## 1. Baseline ({{date}})

### Repository state
- App, entry points, lockfile, test infrastructure and relevant assets: {{verified inventory}}.
- Current PRD/ADRs/repo rules: {{links}}.
- Branch and `git status`: {{branch, baseline changes; preserve unrelated work}}.
- Ignore/env hygiene: {{paths and `git check-ignore -v` results; never expose secrets}}.

### Verified environment and tools
| Check | Verified result / source / date |
|---|---|
| Runtime and package manager | {{versions}} |
| Build/test/lint/type commands | {{exact commands and outcomes}} |
| App startup/runtime check | {{exact command and separately recorded result}} |
| External APIs/models (if applicable) | {{version/API facts, safe probe status, date; no secret values}} |
| Built-in delegation | {{native mechanism, model overrides, parallelism, permissions, context and instruction files}} |
| Tracker / repo permissions | {{only actions actually verified}} |

**Baseline failures and warnings:** {{existing results or none}}.

## 2. Phases and exit gates
| Phase | Goal | Exit gate |
|---|---|---|
| 0 — foundation | {{setup/contracts}} | {{verified build and startup gates}} |
| 1 — {{phase}} | {{observable scope}} | {{test and real-flow evidence}} |
| {{…}} | {{…}} | {{…}} |
| Close-out | {{human merge and agreed cleanup}} | {{Definition of Done}} |

## 3. Authoritative dependency matrix

Columns are authoritative and fixed: **Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model | Editable files | Verification and handoff | Status**. Every implementation row is TDD: name the behavioral test, expected Red reason and command; orchestrator reproduces Red and Green. Files are exact paths/globs. Parallel rows have disjoint file ownership. Status: `todo`, `brief-ready`, `running`, `review`, `done (<commit>)`, `blocked`, `cut`.

| Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model | Editable files | Verification and handoff | Status |
|---|---|---|---|---|---|---|---|
| T00 — {{setup/tracker if needed}} | {{outcome}} | {{links}} | Plan approval | Orchestrator | {{exact paths}} | {{verified check; no external CLI}} | todo |
| T01 — {{task}} | {{observable result}} | {{ACs/ADR decisions}} | {{T-IDs}} | {{built-in Sub/model or Orchestrator; escalation}} | `{{paths}}` | Red: `{{test}}` fails because {{reason}}. Green: `{{command}}`; type/lint: {{commands}}; runtime: {{actual check, if applicable}}. Handoff: {{contract/results}} | todo |
| T{{NN}} — {{phase QA/review/close-out}} | {{outcome}} | {{links}} | {{T-IDs}} | Orchestrator / built-in reviewer | `{{paths}}` | {{manual QA evidence, independent review, completion}} | todo |

### Critical path
{{T00 → … → merge/close-out; identify verified de-risking tasks off-path}}.

### Parallel windows (exclusive paths)
- W1 after {{T-id}}: {{rows and each file ownership}}.
- {{…}}

### Serialized shared-file hotspots
- {{lockfile/manifests/schemas/migrations/config/test runner/global UI/rules}} — {{single owner and sequencing}}.

## 4. Execution protocol

### Orchestrator and built-in workers
- Mechanism: {{verified host-native invocation / sequential mode}}; model tiers and escalation: {{verified values or host default}}.
- Briefs: write `{{brief path}}` from the worker-brief template immediately before dispatch; include exact files, requirements, contracts, failing test and commands.
- Workers edit only their assigned files. They do not git-stage/commit/push, switch branches, install dependencies, inspect secrets or decide scope/doc conflicts.
- Orchestrator reads the full diff, reproduces Red and Green, checks scope, runs applicable typecheck/lint/full tests, and validates runtime separately from build/tests.

### Test, QA and tracking policy
- Unit: {{approved no-network behavior}}.
- Integration: {{approved recorded-real capture/fingerprint policy or not applicable}}.
- Eval/E2E/manual QA: {{real endpoint/UI policy and exact commands}}.
- Credentials, real-call cost cap and performance gates/metrics: {{canonical ADR references and values}}.
- Issue/commit status: {{verified permissions, status-to-hash policy}}.

## 5. Failure handling, rollback and fallback
- Worker fails acceptance: {{row-local safe recovery and escalation}}.
- Regression after commit: {{revert strategy}}.
- Provider outage/stale contract/cost cap: {{stop/re-capture/degraded behavior}}.
- Scope or requirement changes: update canonical PRD/ADR first, then revise matrix and dependencies.
- Approved cuts in order: {{priority and minimum shippable scope}}.

## 6. Definition of Done
1. Every row is accepted as `done (<commit>)` or explicitly approved `cut`.
2. Build, lint, typecheck and full agreed test suite pass; skips and counts are reported; app startup and runtime are independently verified.
3. Requirements map to tests, eval cases or manual QA evidence; screenshots/reports cover changed flows and compare against the agreed visual reference.
4. Independent review findings are fixed or rejected with a concrete reason.
5. User-approved PR/merge/cleanup actions are complete; no unapproved push occurred.
