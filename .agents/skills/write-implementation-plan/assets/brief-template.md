# Brief {{plan-name}} {{T-id}} — {{row title}}

Saved as `{{briefs folder}}/{{plan-name}}-{{T-id}}.md` at dispatch time. You start with no memory of the planning conversation: everything you need is here or linked.

## Goal and observable outcome
{{copied from the matrix row, plus how a reviewer will see it working}}

## Files you may edit (everything else is read-only)
- {{exact paths/globs}}
New dependencies, shared schemas, migrations, lockfiles, configs and instruction files are out of scope: stop and report if you need one.

## Rows running at the same time
{{T-ids and the files they own — do not touch them}}

## Contracts you use (frozen)
{{pasted type names, signatures, response shapes from predecessor rows or captures}}

## Requirements (excerpts)
{{pasted PRD acceptance criteria and ADR sections, each with its link for traceability}}

## Steps (TDD)
1. Write the failing test(s): {{names, inputs, expected results}}.
2. Run `{{command}}` and confirm it fails for this reason: {{expected failure}}.
3. Implement the minimum to pass.
4. Run `{{test command}}`, `{{typecheck}}`, `{{lint}}`.
5. {{runtime check, if any: start command and request/screen to exercise}}

## Test rules
Unit tests use no network. Integration tests replay only recordings captured from real calls (`{{capture command}}`); never hand-write an external response. Use only the real sample files in `{{assets folder}}`.

## Looking things up
Library APIs: Context7 first (`{{Context7 IDs from the ADR}}`), matched to the installed version in the lockfile; CLI syntax: `<tool> --help`; web search last, vendor pages only.

## Rules
- Never create, read or print `.env*` files or key values.
- Do not run git (no add, commit, branch, push) and do not install packages.
- Do not change scope. If the code, docs or data disagree with this brief, stop and report the disagreement with evidence instead of deciding it.
- Do not weaken, skip or delete tests to get green.

## Return
A short report: files changed, tests added, the Red and Green command outputs (trimmed), typecheck/lint results, anything you could not do and why.

{{External headless runs only — the orchestrator fills this block:}}
## External run
- Command: `{{exact command}}`
- Log: `{{$env:TEMP\agent-logs\<task>.jsonl}}`
- Budget: {{amount or flag}}
- The orchestrator checks `git status --short` after the run; any change outside "Files you may edit" discards the whole run.
