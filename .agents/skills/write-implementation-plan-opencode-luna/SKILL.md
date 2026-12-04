---
name: write-implementation-plan-opencode-luna
description: Create a reviewable, execution-ready implementation plan from an agreed PRD and ADRs, including closed decisions, verified repository and tool facts, a dependency matrix, TDD, verification, rollback and Definition of Done. Provides two separate delegation paths: built-in subagents only (tool-independent), or built-in subagents plus explicitly verified external headless CLI agents. Use for implementation plans, execution plans, task breakdowns, dependency matrices, agent orchestration or preparing a fresh session to implement. Do not use to write the PRD or ADRs themselves.
---

# Write an implementation plan (opencode-luna)

Produce a plan that a **fresh orchestrator session** can execute without relying on this planning conversation. A plan records resolved, verified instructions, not the history of uncertainty. It is not permission to implement, dispatch agents, create tracker items, push or merge.

This skill captures lessons from a real PRD → ADR → implementation-plan exercise. Read `references/retrospective-lessons.md` and the workflow/template for the chosen path before drafting.

## Select one delegation path

If the user has not selected a path, ask with the host's interactive question facility (or a short numbered choice), at most four questions per round. Recommend Path A unless the user needs another model/tool or explicitly requests external CLIs.

| Path | Permitted workers | Read | Template |
|---|---|---|---|
| **A — built-in only** | Only the orchestrator tool's own subagents. If the host has no built-in subagents, work sequentially in the orchestrator session. Never launch another agent CLI. | `references/workflow-built-in-only.md` | `assets/plan-template-built-in-only.md` |
| **B — built-in + headless CLI** | Built-in subagents plus named external headless CLIs, but only for rows explicitly assigned to them and after the CLI is verified and probed from the dispatching harness. | Path A and `references/workflow-headless-cli.md` | `assets/plan-template-with-headless-cli.md` |

Never silently switch paths. A failed or unavailable external worker in Path B falls back to its named built-in worker or the orchestrator; it never justifies weakening sandbox, permission or approval controls.

## Principles

1. **Inspect before planning.** Confirm the actual repository, branch, commands, tests, package manager, runtime, entry points, data, dependencies, tracked docs and current working-tree changes. Do not infer framework, paths, commands or tool features from memory. Keep unrelated user changes untouched.
2. **Close decisions at their source.** Compare the request with the PRD, all relevant ADRs, root and nested agent instructions, design references, environment template and ignore rules. Resolve contradictions with evidence and focused user choices; update the canonical document (PRD for behavior, ADR for architecture/testing, repo rules for workflow, ignore/env files for hygiene) immediately after each answer. Do not put competing decisions into the plan.
3. **Ask only what is undecided.** Research first, recommend an option, and group no more than four independent questions per round. Do not make the user repeat requirements they already supplied. Propagate any policy answer consistently to every affected source and verify stale wording is gone.
4. **Verify claims that workers will rely on.** Match API/library docs to installed versions and lockfiles; check current releases if version choice matters; run commands or inspect their real `--help`; verify the host's built-in delegation mechanism. For external APIs, make safe, representative live probes only when authorized and credentials/data permit. Record what was checked and when. Never leave guessed command syntax, `TBD`, `UNVERIFIED` or unresolved dependencies in an approved plan.
5. **Protect secrets and data.** Never read, create, echo or commit `.env*` files or credentials. Check credential availability without revealing values. Use synthetic inputs for probes and captures. Keep agent logs and scratch evidence outside the repository unless the user approves a reviewed, sanitized artifact.
6. **Make tests honest.** Agree the test policy in the testing ADR. Recommended policy for systems with external services: unit tests do not use the network; integration tests replay responses captured from real authorized calls and verify request fingerprints; evals, E2E and manual QA exercise the real service. Never invent a mock response from docs, silently skip missing credentials, weaken a test, or disguise a pre-existing failure. Define real-call cost limits and which performance targets are gates versus reported metrics where applicable.
7. **Design executable work.** Every implementation task has an observable outcome, traceable requirement/decision, prerequisites, exact editable paths, owner/model, failing-first test with expected failure reason, green verification, runtime check when relevant and handoff. Parallel tasks must own disjoint files. Serialize shared files and mark their owner.
8. **Plan is not authorization.** Keep the plan in draft until review. Do not implement, dispatch, create issues, commit, push, open/merge PRs, or alter the user's working changes unless separately authorized under the repository's rules.
9. **Validate the deliverable.** Check links, file paths, AC/decision IDs, prerequisite IDs and cycles, row/file conflicts, status vocabulary, command evidence, ignore behavior and placeholders. If a checker exists, run it; fix all errors and inspect all warnings before presenting.

## Workflow

1. Read the chosen path workflow and retrospective. Inspect the PRD, all related ADRs, agent rules, `.gitignore`, env template (not secret values), design references, data README, build files, lockfiles, tests and app entry points. Check `git status` and the target branch. Record pre-existing changes and baseline failures; never stage or overwrite them.
2. Create a concise inventory: what exists, verified commands/results, external dependencies, unknowns and relevant constraints. Search existing plans/templates/checkers to follow repo conventions and avoid duplicate artifacts.
3. Close only unresolved decisions. Cover as applicable: domain boundaries; versions and API behavior; credentials; storage; test and evaluation policy; cost/performance budgets; manual QA; worker path/models; branch/PR/push strategy; issue tracking permissions; brief storage/retention; ignore rules; rollback and fallback. Ask interactively with recommendation and tradeoffs.
4. Apply agreed changes to their canonical source documents before drafting. Re-check cross-document consistency, old wording, ignore rules (`git check-ignore -v`), linked IDs and actual commands. If a prerequisite cannot be safely verified, explain the blocker; do not fabricate evidence or label the plan ready.
5. Copy the template for exactly one path to the repo's established plan location (normally `docs/plans/<name>-implementation-plan.md`). Fill every placeholder. Include a dependency matrix, phases/gates, critical path, parallel windows, shared-file hotspots, execution/acceptance protocol, failure handling/rollback and Definition of Done. Keep the matrix authoritative; do not add a competing task list.
6. Build worker briefs from `assets/worker-brief-template.md` immediately before dispatch (only after plan approval). Briefs must stand alone, quote the exact file scope and relevant requirements/contracts, and specify the failing-first test, commands, concurrent file ownership, no-secrets/no-git rules and expected return. Path B briefs include the exact approved CLI recipe, budget and log path.
7. Validate mechanically and manually. Check each cited acceptance criterion, decision, error code and path against its source. Verify prerequisites exist and are acyclic; rows in a parallel window have no overlapping files. Ensure implementation rows prove Red then Green; runtime startup is recorded separately from compilation/tests; QA uses real flows where required; status is draft. Never leave `{{...}}`, `TBD`, `UNVERIFIED`, open decision logs or a vague "first task" section.
8. Present a concise review summary: source decisions fixed, phases/critical path, selected path, verification performed and any limitation. Do not claim readiness if a material verification is missing. Ask for approval or review. Approval authorizes only the scope the user explicitly approves; follow repo commit rules and never push unless asked.

## Path-specific rules

### Path A — built-in subagents only

- Use only the active host tool's native subagent/agent feature. The plan must not contain an external headless launch recipe or use another CLI to do agent work.
- Verify what the current host/version supports: start mechanism, model override, foreground/background execution, fresh context, permission/tool restrictions and instruction files loaded. Cite evidence/verification date.
- If native subagents are absent, state that the orchestrator will execute rows sequentially from self-contained briefs. This remains Path A, not permission to use shell-launched agents.
- Assign the least capable model likely to pass; document an escalation path. Keep contract-defining/shared-file work and independent review with the orchestrator or strongest suitable built-in agent.
- Follow `references/workflow-built-in-only.md` and `assets/plan-template-built-in-only.md`.

### Path B — built-in subagents plus external headless CLI agents

- Path A remains available. External execution is opt-in, named per row, and never the only fallback for critical-path work.
- For every proposed CLI, verify version, headless `--help`, model availability/billing, sandbox and approval flags, repo instruction discovery, output/log behavior and cost controls. Probe a harmless no-secret command **from the same harness that will dispatch it**. A blocked probe means no external assignment; use built-in fallback or give the user a command to run themselves.
- Before/after each external run, snapshot and compare `git status --short`. Reject/discard the whole run if it touches files outside the row's allowlist. External workers never run git, install packages, edit instruction files/shared configs, or read `.env*`.
- Put exact tested command, CLI/model, permissions, budget, timeout and external log path in both row and brief. Logs stay outside the repo by default. Do not use blanket auto-approval or bypass sandboxes.
- Follow `references/workflow-headless-cli.md` and `assets/plan-template-with-headless-cli.md`.

## Shared matrix contract

Both templates use these exact columns, in order:

`Task | Observable outcome | PRD/ADR links | Prerequisites | Owner/model | Editable files | Verification and handoff | Status`

Use a stable status vocabulary (`todo`, `brief-ready`, `running`, `review`, `done (<commit>)`, `blocked`, `cut`). Every implementation row begins with a named failing behavioral test and why it should fail; the orchestrator independently reproduces Red and Green. Use exact paths/globs, not vague module names. No simultaneous rows share editable files. Give external rows a built-in fallback. Status updates, issue links and commit hashes must not contradict one another.

## Files

- `references/retrospective-lessons.md` — generalized mistakes and prevention from the source session.
- `references/workflow-built-in-only.md` — tool-neutral built-in-only workflow.
- `references/workflow-headless-cli.md` — add-on workflow for verified external headless CLIs.
- `assets/plan-template-built-in-only.md` — Path A plan template.
- `assets/plan-template-with-headless-cli.md` — Path B plan template.
- `assets/worker-brief-template.md` — common brief with an optional Path B block.
