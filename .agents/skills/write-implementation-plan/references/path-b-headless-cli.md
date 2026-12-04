# Path B — built-in subagents plus external headless CLI agents

Use this path when some rows may run in another agent CLI started as a headless process (for example `claude -p`, `codex exec`, `opencode run`, `copilot -p`), typically to use another model, a cheaper or free model, or to compare tools. Built-in subagents (Path A) remain available for every row. Template: `assets/plan-template-headless.md`.

## What changes compared with Path A
- Every external worker is a separate process with its **own permission model, billing and instruction files**; the orchestrator's host does not supervise it.
- File scope cannot be trusted to the worker: the orchestrator enforces it after the run with `git status --short`.
- The external process must be launchable from the orchestrator's harness. Some hosts block auto-approving external agents (observed: `opencode run --auto` blocked by Claude Code's auto-mode classifier). This is probed during planning, not discovered during execution.

## 1. Planning-time verification (record every result in the Baseline table)
For each CLI the plan may use:
1. `<cli> --version` and the headless subcommand's `--help` (flags change between releases).
2. Which models it can use (`opencode models`, provider docs) and how it is billed (subscription, API key, free tier).
3. Which instruction files it loads from the repo (`AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md`, …) and whether nested files are honoured.
4. **Probe from the dispatching harness**: one harmless run that creates a single file under the OS temp dir and prints its path. Record: allowed / blocked / needs user approval. Blocked → the CLI is not assigned to rows; the user may still run printed commands in their own terminal.
5. Output and logs: where JSON output goes, where the CLI keeps its own logs.

## 2. Command recipes (verified 2026-12-04 on Windows/PowerShell; re-check `--help` before use)
Pass the **brief path**, not the brief text: every CLI can read files, and long command lines hit OS limits. Logs go outside the repo.

Prepare once: `New-Item -ItemType Directory -Force $env:TEMP\agent-logs | Out-Null`

**Claude Code CLI (2.1.x)**
`claude -p "Read and execute the task brief at docs/.agent-briefs/<plan>-<task>.md. Edit only the files it lists. Do not run git commands." --model sonnet --permission-mode acceptEdits --allowedTools "Read,Edit,Write,Glob,Grep,Bash(npm run *)" --max-budget-usd 2 --output-format json --no-session-persistence > $env:TEMP\agent-logs\<task>.json`
- `--max-budget-usd` caps spend per run. Do not use `--bare` (it skips hooks, which are safety controls) or `bypassPermissions`.

**Codex CLI (0.166.x)**
`codex exec "Read and execute the task brief at docs/.agent-briefs/<plan>-<task>.md. Edit only the files it lists. Do not run git commands." -m <model> -s workspace-write -C <repo-root> --json -o $env:TEMP\agent-logs\<task>-last.md > $env:TEMP\agent-logs\<task>.jsonl`
- Sandbox `read-only` for research rows, `workspace-write` for editing rows. Never `--dangerously-bypass-approvals-and-sandbox`.

**OpenCode (2.2.x)**
`opencode run -m <provider>/<model> --agent build --title "<plan> <task>" -f docs/.agent-briefs/<plan>-<task>.md --format json "Execute the attached brief. Edit only the files it lists. Do not run git commands." > $env:TEMP\agent-logs\<task>.jsonl`
- `--auto` approves every permission not explicitly denied in OpenCode's config: prefer a deny list in the project's OpenCode config over `--auto`, and expect hosts to block `--auto` launches. Agent names: check `opencode run --help` and the docs; own logs in `~/.local/share/opencode/log`.
- Free models change often: re-run `opencode models` before assigning one.

**GitHub Copilot CLI (1.0.x)**
`copilot -p "Read and execute the task brief at docs/.agent-briefs/<plan>-<task>.md. Edit only the files it lists. Do not run git commands." --model <model> --allow-tool "<pattern>" --deny-tool "<pattern>" --output-format json --log-dir $env:TEMP\agent-logs > $env:TEMP\agent-logs\<task>.jsonl`
- Check `copilot --help` for the current tool-pattern syntax; allow only file writes and the row's test commands, deny `git push`. Avoid `--allow-all`.

## 3. Which rows to give an external CLI
Good: small, fully specified rows with disjoint new files and deterministic tests (simple routes, read queries, UI tables, data validators); read-only research or second-opinion reviews.
Avoid: contract-defining rows, rows touching shared files (lockfile, schemas, migrations, global config), prompt-quality rows, anything on the critical path without a built-in fallback.
Every external row names its fallback in the Owner/model cell, e.g. `EXT codex gpt-x → fallback Sub-Haiku`.

## 4. Workflow
1. Same brief as Path A (`assets/brief-template.md`) plus the external block: exact command, log path, budget, "no git, no installs, no network except the row's test commands".
2. Snapshot before dispatch: `git status --short` (must show only known unrelated files).
3. Run the recipe; long runs in the background with a time limit.
4. After the run, **scope check**: `git status --short` — any change outside the row's file list → discard the whole diff (`git restore -- <paths>`, remove new files) and escalate the row to its fallback.
5. Acceptance exactly as Path A (diff review, Red/Green reproduction, typecheck/lint, runtime check, commit by the orchestrator only).
6. Read the JSON log for cost/tokens and record them in the row's handoff note when the plan tracks cost.

## 5. Failure handling specific to this path
- Launch blocked by the host → print the exact command for the user to run in their terminal, or reassign to the fallback; never weaken the host's permission mode to get it through.
- CLI asks for interactive approval in headless mode → treat as failed run; adjust the allow list or reassign.
- External worker edits instruction files, lockfiles or git config → discard, reassign, note it in the row.
- Model unavailable (free tier rotated) → pick another verified model or the fallback.
