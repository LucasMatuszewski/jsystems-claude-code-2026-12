# Claude Code Ctrl+G with a terminal editor on native Windows (2026-12-03)

Participant-ready fix: [agent-configs/claude/windows-tui-editor/](../agent-configs/claude/windows-tui-editor/README.md) (README for people, AGENTS.md for agents, `tui-edit.cmd`).

## Symptom

Claude Code's **Ctrl+G** ("edit prompt in external editor") opens `$VISUAL`/`$EDITOR` with the prompt in a temp file. With a terminal (TUI) editor on native Windows the editor **renders correctly but receives no keystrokes**: typing, Esc and Ctrl+Q do nothing, and the editor process has to be killed. Observed with micro 2.0.15 and Fresh 0.5.4; upstream reports show the same with vim, nvim and Helix. GUI editors (`code --wait`, `notepad`, `gvim -f`) work. The same setup works on Linux.

Environment where it was diagnosed and fixed: Windows 11 Pro 10.0.26200, Windows Terminal 1.25, Git Bash and PowerShell 7, Claude Code 2.1.335 (native build), `CLAUDE_CONFIG_DIR` on a Dev Drive (`D:`). The course VMs use micro as the default `$EDITOR`, so every participant who presses Ctrl+G hits this.

## Root cause

Claude Code puts the console into raw mode and keeps a console read pending (in libuv/Bun, `ReadConsoleW`/`ReadConsoleInput` on a reader thread). Before spawning the editor it leaves raw mode and pauses stdin, then starts the editor synchronously with inherited stdio. On Windows the pending read is **not cancelled**: parent and child share one console input buffer and the parent's read consumes the keys meant for the editor. It is a race, which explains occasional reports of one key getting through.

- [anthropics/claude-code#92757](https://github.com/anthropics/claude-code/issues/92757) includes a 13-line Node repro without Claude Code (raw mode, `pause()`, `spawnSync(editor, {stdio: 'inherit'})`), a control matrix, and a later comment linking [nodejs/node#67782](https://github.com/nodejs/node/issues/67782): `spawnSync()` blocks before the deferred `pause()` takes effect, leaving a line-mode `ReadConsoleW` pending. Deferring the spawn (`setImmediate`), async `spawn()` or stopping the native read fixed that repro: these are fixes for the Claude Code/Node side, not user settings.
- Whether a given build/terminal combination triggers it varies: #92757 saw it only inside ConPTY multiplexers (psmux, wtmux), #73301 in WezTerm, #84264 and this machine in plain Windows Terminal.

### Hypotheses ruled out

- **Permissions on the temp folder, `CLAUDE_CONFIG_DIR` on a Dev Drive:** a permissions problem fails on open or save; here the editor opens the file and only keyboard input is missing.
- **The editor itself:** micro and Fresh fail identically; both work when started from the same shell directly. Switching TUI editors (done in an earlier session) cannot help.
- **A Claude Code setting or env var:** none documented or found. The env-vars reference documents `CLAUDE_CODE_NO_FLICKER`, `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN`, `CLAUDE_CODE_BS_AS_CTRL_BACKSPACE`, none of which touches child-process stdin; `"tui": "default"` and `"fullscreen"` both fail in #92757. A string search of the 2.1.335 binary found no editor/stdin switch. `externalEditorContext` and `editorMode: "vim"` do not change the handoff. Rebinding `chat:externalEditor` (keybindings) only changes the key.
- **No debug logs existed** because `claude --debug` had never been used; start with it next time (`<CLAUDE_CONFIG_DIR>/debug/`).

## Options, ranked

1. **Separate console via `start /wait` (chosen, verified).** A `.cmd` wrapper set as `VISUAL`/`EDITOR` runs `start "Claude prompt" /wait <editor> %*`. `start` without `/b` creates a new console, so the editor has its **own input buffer** that the pending parent read cannot reach. `/wait` waits for the editor process; with Windows Terminal as the default terminal, the console is handed off to a WT tab/window but the process being waited on is still the editor ([`start` docs](https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/start), Windows Terminal handoff code in `src/server/IoDispatchers.cpp`). Same approach reported working for Helix by a user in [#51363](https://github.com/anthropics/claude-code/issues/51363).
   - Verified 2026-12-03: wrapper blocks for the editor's lifetime and passes the file path (tested with a self-exiting program, 2.9 s for `ping -n 3`); the user then confirmed real Ctrl+G editing in micro works end to end.
   - Cost: the editor opens in a new tab/window, which may need a click or Alt+Tab. Opening is still much faster than VS Code.
   - Put the wrapper in a path without spaces. `.cmd` files as `EDITOR` failed to launch in 2.1.132 ([#57215](https://github.com/anthropics/claude-code/issues/57215), closed as not planned); the wrapper launched fine on 2.1.335. Fallback: `cmd.exe /d /c <wrapper path>`.
   - **A one-liner without the file** (`"EDITOR": "cmd.exe /d /c start /wait micro"`) is plausible because `start` treats an unquoted first argument as the program, but it was **not verified**: it depends on how Claude Code tokenizes `EDITOR` and quotes the appended temp-file path. Use the wrapper for course setups.
2. **Classic console host:** `start "" /wait "%SystemRoot%\System32\conhost.exe" micro.exe "%~f1"` skips the Windows Terminal handoff and opens a classic console window. `/wait` then waits for conhost, which lives as long as its client; the editor's exit code is not relayed.
3. **Windows Terminal split pane or tab:** `wt -w 0 split-pane ...` gives the editor its own ConPTY and stays in the window, but `wt.exe` returns immediately, so a wrapper must wait on a sentinel file written after the editor exits (PowerShell sketch from the consultation, not tested). Adds PowerShell startup time; `-w 0` means the most recently used window, not necessarily Claude's.
4. **GUI editor:** `"VISUAL": "code --wait"`, `notepad`, `gvim -f`. Reliable (recommended by upstream reporters and by a Claude Code maintainer in [#16342](https://github.com/anthropics/claude-code/issues/16342)), but slow to open for short prompt edits.
5. **Run Claude Code where the handoff works:** WSL with Linux tmux (reported working in #92757). Not applicable to native Windows course VMs.
6. **Not useful:** reopening `CONIN$` in the child (same input buffer); `FreeConsole()` alone (child loses the console); `winpty vim` (made vim start but Esc produced garbage in #58664); pinning an old release such as 2.1.132 (worked for one SSH/ConPTY reporter in #58664, loses later fixes).

## Related upstream issues

| Issue | Topic | State (checked 2026-12-03) |
|---|---|---|
| [#92757](https://github.com/anthropics/claude-code/issues/92757) | External editor gets no keyboard input in ConPTY multiplexers; Node repro | closed, not planned |
| [#73301](https://github.com/anthropics/claude-code/issues/73301) | Same symptom in WezTerm | closed, not planned (stale) |
| [#84264](https://github.com/anthropics/claude-code/issues/84264) | Terminal `$EDITOR` kills the Windows Terminal window | closed, not planned |
| [#58664](https://github.com/anthropics/claude-code/issues/58664) | Spawn regression 2.1.132 → 2.1.138 on Windows + Cygwin/MSYS2 | closed, not planned |
| [#51363](https://github.com/anthropics/claude-code/issues/51363) | Arrow keys not forwarded to Helix; `start /wait` wrapper | closed, not planned |
| [#57215](https://github.com/anthropics/claude-code/issues/57215) | `spawn EINVAL` on `.cmd` editor shims | closed, not planned |
| [#53595](https://github.com/anthropics/claude-code/issues/53595) | Backspace swapped after returning from nvim | closed, completed |

All Windows editor-input issues above were closed as **not planned**: there is no upstream fix to wait for. The [Claude Code changelog](https://code.claude.com/docs/en/changelog) up to 2.1.335 has nearby editor fixes (2.1.129 blank history, 2.1.216 GUI-editor focus garbage, 2.1.251 `/dev/tty` launch, 2.1.287-288 Windows stdin after self-restart, 2.1.335 Ctrl+G with no editor installed), none for this symptom.

## How the investigation was run (course notes)

- Earlier session: checked the editor and its config, found no logs, switched micro → Fresh without a hypothesis. Lesson: two different TUI editors failing identically points at the host process or console, not the editor; form and test a hypothesis before changing tools.
- This session: Claude Code read the previous session transcript (`<CLAUDE_CONFIG_DIR>/projects/<project>/*.jsonl`), compared installed versions (`~/.local/share/claude/versions/`), read upstream issues with `gh issue view --repo anthropics/claude-code`, and delegated research to two parallel `opencode run -m <model> --auto` agents (a design consultation and an issue/changelog sweep), then tested the wrapper locally.
- The OpenRouter workspace guardrail blocked Anthropic models in opencode (`Model blocked by guardrail`); OpenAI models worked. Check guardrails before planning multi-model delegation.
