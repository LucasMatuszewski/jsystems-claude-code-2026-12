# Path B workflow — built-in subagents plus external headless CLI agents

Use only when the user explicitly chooses this path. Built-in subagents remain an allowed fallback; external commands are separate processes with different permissions, context, billing, logs and instruction discovery.

## Verify every proposed external CLI before assigning a task

For each CLI/model combination, verify and record:

1. CLI version and the current headless subcommand's real `--help` output/flags.
2. Model availability, capability fit, billing/quota source and per-run budget/timeout support.
3. Workspace sandbox, approval/permission mode and exact file-write/tool allowlist; never bypass the sandbox or use blanket auto-approval to overcome a block.
4. Which root and nested instruction files it loads and whether that is supported by the installed version.
5. Log/result format and a path outside the repo for logs.
6. A harmless no-secret launch from the exact harness that will dispatch it, writing at most one test file under an approved OS temp directory. Record allowed, blocked or user-approval-required and remove only that probe file.

If a CLI is blocked, cannot be safely scoped, or requires interaction in headless mode, do not assign it. Use the named built-in fallback or print a safe command for the user to run in their own terminal. Never weaken the host's guardrails.

## Suitable and unsuitable rows

- Good external work: small, bounded, deterministic tasks with new/disjoint files, clear tests, read-only research and second opinions.
- Keep built-in/orchestrator-owned: shared contract/schema decisions, migrations, global config, lockfiles, agent rules, critical-path architecture, high-judgment prompt/eval tuning and any row with no verified fallback.
- Every EXT matrix row names a built-in fallback and a unique allowlist. The worker brief gives the exact tested command, model, permission flags, timeout, spend cap, and external log path.

## Dispatch, scope enforcement and acceptance

1. At dispatch time, write the self-contained brief. Do not pass long command-line prompt text when a verified CLI can take the brief by path.
2. Snapshot `git status --short` and confirm it contains only documented baseline changes. Launch the exact command verified during planning. Keep logs outside the repo.
3. After every external run, inspect `git status --short` and the full diff. Any file outside the task allowlist, attempted git/index/branch operation, package install, secret read, or instruction/shared-config change rejects the whole run; discard only that run's changes safely and reassign to fallback. Never discard unrelated pre-existing user changes.
4. Orchestrator independently reproduces the failing-first test and passing test, checks type/lint and runtime as applicable, reads the full diff, verifies contracts and records cost/token evidence when available. Workers never commit or push.
5. If CLI/model is withdrawn, over budget, timed out, blocked or fails acceptance, record the reason and use the built-in fallback. Do not expand another task's file scope to absorb it without updating the plan and obtaining approval if scope changes.

## Path B plan requirements

Use `assets/plan-template-with-headless-cli.md`. Include a verified CLI table, probe result from the dispatching harness, billing/budget, permission controls and log paths. Explicitly prohibit external assignment for any CLI with a blocked/unknown probe. Keep external rows off the critical path unless the built-in fallback is ready and the task's dependency is still safe. Every external row has a fallback and scope-check step.
