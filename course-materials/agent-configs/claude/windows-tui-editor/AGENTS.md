# Agent instructions: Ctrl+G TUI editor fix for Claude Code on Windows

Goal: make Claude Code's Ctrl+G (external prompt editor) work with a terminal editor on native Windows by routing `VISUAL`/`EDITOR` through `tui-edit.cmd`. Background for humans: `README.md` in this folder. Root cause: [anthropics/claude-code#92757](https://github.com/anthropics/claude-code/issues/92757).

Apply only on native Windows (not WSL, Linux or macOS). This changes the user's own Claude Code configuration, not the project repository: do not commit anything.

## Steps

1. **Find the config directory.** `$CLAUDE_DIR` = `CLAUDE_CONFIG_DIR` if it is set, otherwise `%USERPROFILE%\.claude`. Check both the process environment and the user environment (`[Environment]::GetEnvironmentVariable('CLAUDE_CONFIG_DIR','User')`).
2. **Choose the editor.** Use the editor the user names. Otherwise read `VISUAL`, then `EDITOR` from the user environment; if it is a terminal editor (micro, fresh, vim, nvim, nano, hx), use it, else default to `micro`. Resolve it with `where.exe <name>` and stop with a clear message if it is not installed.
3. **Copy the wrapper.** Copy `tui-edit.cmd` from this folder to `$CLAUDE_DIR\bin\tui-edit.cmd` (create `bin`). Keep CRLF line endings. If that path contains a space, ask the user for a folder without spaces (for example `C:\tools\claude`) and copy it there instead. `$WRAPPER` = the absolute path of the copied file; use it in every later step.
4. **Edit user settings.** Back up `$CLAUDE_DIR\settings.json` to `settings.json.bak` if it exists. Merge, do not overwrite: keep every existing key, add or update only these `env` keys (JSON-escaped backslashes):
   - `VISUAL` and `EDITOR`: `$WRAPPER`
   - `TUI_EDITOR`: only when the editor is not `micro`; use the name if `where.exe` finds it on `PATH`, else the full path
   Do not change the user's system `EDITOR`/`VISUAL` environment variables (`setx`) or project `.claude/settings.json`; the `env` block in user settings applies only to Claude Code.
5. **Validate.** Parse the edited `settings.json` (it must be valid JSON) and print the `env` block.
6. **Test the wait behaviour without a keyboard.** Run the wrapper with a program that exits on its own; it must block for about 2 seconds and return exit code 0:
   ```powershell
   $env:TUI_EDITOR = "$env:SystemRoot\System32\PING.EXE"
   Measure-Command { & cmd.exe /d /c "$WRAPPER" -n 3 127.0.0.1 }
   Remove-Item Env:TUI_EDITOR
   ```
   A new console window opens briefly. Under ~1 second means `start /wait` did not wait: report it and stop.
7. **Hand over the manual check.** You cannot press Ctrl+G yourself. Tell the user to restart Claude Code, type text, press Ctrl+G, edit in the new editor tab, save and quit, and confirm the text returned to the prompt.
8. **Report** the config path, the wrapper path, the editor, the backup file and the test result. Include the fallback: if Ctrl+G does nothing, set `VISUAL`/`EDITOR` to `cmd.exe /d /c $WRAPPER`.

## Do not

- Do not switch the user to a GUI editor unless they ask; this fix exists to keep a TUI editor.
- Do not edit `course-materials/` or commit in the course repository as part of this setup.
- Do not put credentials or tokens into the `env` block.
