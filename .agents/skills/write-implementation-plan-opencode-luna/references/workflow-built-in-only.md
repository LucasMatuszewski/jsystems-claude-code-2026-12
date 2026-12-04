# Path A workflow — built-in subagents only

Use when the user wants all agent work to remain inside the current host/tool, whether that host is Claude Code, Codex, OpenCode, Copilot or another agent environment. No external/headless CLI may be started as a worker.

## Before drafting

1. Identify the host and installed version; consult current vendor docs and built-in help. Confirm how native subagents start, whether model choice/parallel execution is available, what permissions/tools can be restricted, whether context is fresh, how output returns, and which repo instruction files they load.
2. Record the evidence and date in the plan baseline. Do not copy Claude-specific names or flags into another host's plan.
3. If no native subagent capability exists, explicitly use sequential orchestrator execution from the same self-contained task briefs. Do not emulate subagents by shelling out to another CLI.

## Dispatch and acceptance workflow

1. After the plan is approved, the orchestrator loads the plan and current status from the repository. Re-check the working tree; preserve unrelated edits.
2. Just before dispatch, create one brief for each task from `assets/worker-brief-template.md`, with only that worker's requirements, exact editable paths, frozen contracts, failing test, verified commands and concurrent owners. Save/commit it only as approved by repo conventions.
3. Run critical-path/shared-contract tasks in the foreground under orchestrator or suitable strongest built-in agent. Run independent tasks concurrently only when exact editable paths do not overlap. Tell every worker which tasks are parallel and who owns their files.
4. Workers do not stage/commit/push, switch branches, install packages, alter shared schemas/configs, or expand scope. They return changed paths, tests and command output, blockers, and any doc/code mismatch with evidence.
5. Orchestrator reads the full diff and verifies file scope. Independently reproduce the Red test before implementation and Green after; run applicable typecheck/lint/full tests, then actual startup and runtime checks separately. Reject out-of-scope work; do not hide failures by weakening tests.
6. Update row status only after acceptance. Commit named paths only under the repository's commit policy. Shared files (package manifest/lock, schemas, migrations, global config, agent instructions and test config) are serialized and orchestrator-owned unless the plan explicitly gives one task exclusive ownership.
7. At each phase gate: real manual QA for changed UI/CLI/API flows, fresh independent built-in review with the diff and canonical docs (not the orchestrator's conclusions), fix or explicitly reject findings, then request user authorization for any PR/push action.

## Model and fallback

Choose the least expensive/capable built-in model likely to pass the task's acceptance criteria. Keep contract design, ambiguous work, independent review and repeatedly failing critical tasks with the strongest appropriate built-in model. State the escalation threshold in the plan. If overrides/background work fail, use the host default or sequential orchestrator; never switch to an external CLI without the user's explicit Path B choice.

## Path A plan requirements

Use `assets/plan-template-built-in-only.md`. Its baseline records the exact built-in mechanism and limits. The task matrix has no EXT/external worker row or external launch command. If the host offers no subagents, say the orchestrator will do the work sequentially. The critical path and parallel windows must reflect the mechanism actually verified.
