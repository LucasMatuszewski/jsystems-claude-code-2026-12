# Implementation Plan — {{product or feature}}

> **Status: DRAFT, awaiting review.** This plan does not authorize implementation, agent dispatch, issue creation, commits, pushes or merges.

| | |
|---|---|
| Plan name | `{{plan-name}}` |
| Created / inspected | {{date}} |
| Delegation path | **B — built-in subagents plus explicitly listed headless CLIs** |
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

### Verified environment and host
| Check | Verified result / source / date |
|---|---|
| Runtime/package manager | {{versions}} |
| Build/test/lint/startup commands | {{exact commands and separate results}} |
| APIs/models | {{versions, safe live-probe result/date or reason not probed}} |
| Built-in subagents | {{mechanism/model/parallelism/permissions/instruction discovery}} |
| Tracker/repo permissions | {{only verified actions}} |

### Proposed external CLI verification
Every CLI used by a matrix row must have an allowed/approved probe from the dispatching harness. A blocked or unknown probe disqualifies that CLI from task assignment.

| CLI + model | Version and headless help | Billing/budget | Sandbox/approval scope | Instruction files | Harness probe | Log path |
|---|---|---|---|---|---|---|
| {{cli/model}} | {{result/date}} | {{result}} | {{exact supported mode}} | {{verified paths}} | {{allowed/blocked/approval needed}} | {{outside repo}} |

**Baseline failures and warnings:** {{results or none}}.

## 2. Phases and exit gates
| Phase | Goal | Exit gate |
|---|---|---|
| 0 — foundation | {{setup/contracts}} | {{verified build/startup gates}} |
| 1 — {{phase}} | {{observable scope}} | {{tests and real-flow evidence}} |
| {{…}} | {{…}} | {{…}} |
| Close-out | {{human merge and agreed cleanup}} | {{Definition of Done}} |

## 3. Authoritative dependency matrix

Columns are authoritative and fixed: **Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model | Editable files | Verification and handoff | Status**. Every implementation row is TDD: name test and expected Red reason; orchestrator reproduces Red and Green. Parallel rows own disjoint exact paths. Every `EXT` row names its verified built-in fallback. Status: `todo`, `brief-ready`, `running`, `review`, `done (<commit>)`, `blocked`, `cut`.

| Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model | Editable files | Verification and handoff | Status |
|---|---|---|---|---|---|---|---|
| T00 — {{setup/tracker if needed}} | {{outcome}} | {{links}} | Plan approval | Orchestrator | {{exact paths}} | {{verified check}} | todo |
| T01 — {{contract/shared task}} | {{observable result}} | {{ACs/ADR}} | {{T-IDs}} | Orchestrator or built-in Sub/model | `{{exact paths}}` | Red: {{test and why}}. Green: {{command}}. Freeze {{contract}} and hand off to {{rows}}. | todo |
| T02 — {{small isolated task}} | {{observable result}} | {{ACs/ADR}} | {{T-IDs}} | EXT {{CLI/model}} → built-in fallback {{agent/model}} | `{{new, exclusive paths}}` | Scope snapshot before/after; reject diff outside allowlist. Red: {{test/reason}}; Green: {{commands}}; runtime: {{real check}}; log: `{{outside-repo path}}`; max budget: {{cap}}. | todo |
| T{{NN}} — {{QA/review/close-out}} | {{outcome}} | {{links}} | {{T-IDs}} | Orchestrator / built-in reviewer | `{{paths}}` | {{evidence and handoff}} | todo |

### Critical path
{{T00 → … → merge; external critical-path row has a ready named built-in fallback}}.

### Parallel windows (exclusive paths)
- W1 after {{T-id}}: {{rows and each file owner}}.
- {{…}}

### Serialized shared-file hotspots
- {{lockfiles/manifests/schemas/migrations/global config/test runner/rules}} — {{single owner and sequence}}.

## 4. Execution protocol

### Built-in workers
{{Verified native mechanism or sequential orchestrator mode; model tiers; brief and acceptance rules.}}

### External headless workers
- Exact, already-verified launch recipes: {{commands including CLI/model, brief path, permission/sandbox flags, timeout/budget, output format and external log path}}.
- Before run: `git status --short` must match recorded baseline. After run: inspect status and full diff; any edit outside row allowlist rejects the whole run.
- No external worker may run git, install dependencies, read `.env*`, alter agent rules/shared config, or bypass approvals/sandbox. A blocked/interactively-required launch uses the built-in fallback or a command the user may choose to run manually.
- The orchestrator independently reproduces Red/Green, type/lint/full checks and real runtime flow; workers do not commit or push. Record usage/cost when available.

### Test, QA and tracking policy
- Unit: {{approved no-network behavior}}.
- Integration: {{approved recorded-real capture/fingerprint policy or N/A}}.
- Eval/E2E/manual QA: {{real endpoint/UI policy and commands}}.
- Credentials/cost cap/performance gates: {{canonical ADR references}}.
- Status and issue/commit policy: {{verified tracker capabilities}}.

## 5. Failure handling, rollback and fallback
- External CLI blocked, unavailable, over budget, out of scope or failing: reject its changes and assign the named built-in fallback.
- Row failure/regression: {{safe row-local recovery/revert policy}}.
- Provider outage/stale contract: {{stop, re-capture, degraded behavior}}.
- Scope changes: update PRD/ADR first and revise rows/dependencies.
- Approved cuts in order: {{priority and minimum shippable scope}}.

## 6. Definition of Done
1. Every row is accepted as `done (<commit>)` or explicitly approved `cut`.
2. Build, lint, typecheck and full suite pass with counts/skips reported; startup and real runtime checks are separately verified.
3. Requirements map to tests/evals/manual evidence; changed flows have QA screenshots/reports and visual comparison where relevant.
4. Independent review findings are fixed or rejected with reasons.
5. All unapproved external work is absent; user-approved PR/merge/cleanup actions are complete; no unapproved push occurred.
