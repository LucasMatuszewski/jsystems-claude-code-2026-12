# Retrospective lessons

These rules generalize corrections from the PRD → ADR → implementation-plan session. Keep the lessons, not project-specific customer, course or domain details.

| Failure pattern | Prevention encoded in this skill |
|---|---|
| A plan preserved contradictions, unresolved decisions or a vague "first task," leaving a new session to choose between competing truths. | Resolve each conflict with the user and fix the canonical PRD, ADR, repo rule or config first. The plan is the execution source, not a decision log. |
| Recommendations were written as prose and required the user to ask for an interactive choice. | Research first; present concise choices through the host's question tool, recommend one, state tradeoffs, and group at most four per round. |
| A specifically named model/version was treated as current without checking it. | Treat requested versions as candidates; verify release/model availability and required capabilities at planning time, record date/source, and update the ADR if the decision changes. |
| Research/implementation was deferred for API shapes, component names, CLI flags or runtime commands that could have been checked during planning. | Verify current docs against installed versions; run commands or inspect actual help. Probe real external contracts safely when authorized. Do not delegate discovery of foundational facts to implementation rows. |
| Test policy changed between "real calls everywhere" and mocked integration tests; mocks were based on docs rather than observed behavior. | Agree test policy once in the testing ADR. For applicable external APIs, capture real responses with synthetic data and replay/fingerprint them in integration tests; keep E2E/manual flows real. |
| Real-call budget and performance pass/fail behavior were left vague. | Set a bounded cost limit and explicitly classify performance targets as gates or reported metrics before work is planned. |
| Secret inspection was proposed as a way to verify setup. | Keep `.env*` and credentials opaque; verify presence/validity without reading or logging values. |
| Commands depended on tools that were absent, or invented subcommands/flags. | Check installed tools and their help during planning. Record the verified command and fallback; do not assume a package manager or shell. |
| Plan said briefs should be committed although ignore rules hid them; runtime data could also leak into Git. | Verify exact paths with `git check-ignore -v`, repair ignore/allow rules at the source, and keep generated data/logs out of scope. |
| Nested agent instruction files differed by tool and some workers missed the applicable rules. | Inspect which instruction files each tool/version actually loads; create/link nested rules only when approved, and make them consistent across participating tools. |
| Removing/reordering tasks left stale requirement IDs or dependency links. | Run a validator after edits; verify every referenced AC/decision/path and check the dependency graph for missing IDs and cycles. |
| External headless execution looked valid on paper but the dispatching host blocked its launch. | In Path B, probe a harmless run from the actual dispatching harness before assigning work. Blocked means built-in fallback/user-run command, never weaker safety. |
| Tracker permissions were assumed from partial access. | Test only the tracker actions actually needed (create/comment/close); plan an explicit commit/reference fallback for unavailable actions. |
| Recorded external responses became stale as provider behavior changed. | Capture contracts early, include status/headers/body/request fingerprint/date/version without secrets, and re-capture through the approved command rather than editing a fixture by hand. |
| Plan approval was confused with implementation, push, or publication authorization. | State the plan's authorization boundary, leave it draft until reviewed, and separately obtain approval for consequential actions required by the user's policy. |
| A fresh implementation session needed details that existed only in the planning conversation. | Put decisions, commands, contracts, ownership, tests, rollback, and handoff in the plan/briefs with links to canonical docs. |
| Different delegation models were conflated. | Make the user choose Path A or B. Path A strictly forbids external agent CLIs; Path B verifies each CLI, scopes it, records logs/budget and names a built-in fallback. |

The first repository search for the referenced session also missed it because it checked the default profile but not the redirected Claude home. General prevention: discover the active tool's configured storage location before searching, then search the session ID in likely project/session stores; do not assume `%USERPROFILE%` is the data root. This is a research lesson, not a reason to include private session transcripts in a plan.
