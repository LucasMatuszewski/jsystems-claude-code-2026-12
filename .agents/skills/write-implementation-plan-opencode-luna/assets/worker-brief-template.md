# Brief {{plan-name}} {{task-id}} — {{task title}}

This brief is self-contained. Follow it even if previous chat context suggests otherwise. If it conflicts with canonical PRD/ADR/repo rules, stop and report evidence; do not choose which source wins.

## Goal and observable outcome
{{Copy the authoritative matrix outcome and how the reviewer observes it.}}

## Requirements and frozen contracts
- PRD: {{exact AC excerpts and links}}.
- ADR: {{decision sections and links}}.
- Contracts: {{verified signatures/shapes/captures; never invent external response data}}.

## Editable files — all other paths are read-only
- `{{exact paths/globs}}`
- Shared files, lockfiles, configs, schemas, migrations, instruction rules, dependency installation and git operations are out of scope unless explicitly listed.

## Concurrent tasks
{{Task IDs and their exclusive files; do not edit or depend on unverified intermediate work.}}

## Steps and verification (TDD)
1. Add the failing behavioral test: {{name, inputs, expected behavior}}.
2. Run `{{verified command}}`; expected Red is {{specific failure reason}}.
3. Implement the minimum change.
4. Re-run the same test for Green; run `{{typecheck/lint/full test commands}}`.
5. Runtime check (if applicable): {{verified startup command separately, and request/screen/flow}}.

## Rules
- Do not read/write/print `.env*` or credential values; use only synthetic data.
- Do not run git, stage/commit/push, switch branches, install packages or expand scope.
- Do not weaken, skip or delete tests to obtain a pass.
- Return files changed, tests and concise command evidence, remaining blockers, and any mismatch with the spec.

## Optional external headless run (Path B only; otherwise omit this section)
- CLI/model/version: {{verified value}}.
- Exact dispatch command: `{{verified command}}`.
- Permission/sandbox allowlist: {{value}}.
- Budget and timeout: {{value}}.
- Log path outside repository: `{{path}}`.
- Built-in fallback: {{worker/model}}.
- Orchestrator checks `git status --short` before and after; any out-of-scope edit rejects the entire external run.
