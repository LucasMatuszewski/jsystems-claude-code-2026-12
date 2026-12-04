# Ctrl+G with a terminal editor on Windows (micro, Fresh, vim)

In Claude Code, **Ctrl+G** opens your prompt in `$VISUAL` / `$EDITOR`. On native Windows, a terminal (TUI) editor opens and shows the prompt, but **no key works**: you cannot type, and Ctrl+Q does not close it. You have to kill the process. GUI editors (`code --wait`, `notepad`) work, and so does Linux.

**Cause:** Claude Code still has a console read pending when it starts the editor, and Windows cannot cancel it. The editor shares the same console, so Claude Code takes your keystrokes. Upstream bug: [anthropics/claude-code#92757](https://github.com/anthropics/claude-code/issues/92757), closed as not planned, so do not wait for a fix. It is not about folder permissions, the temp directory or a custom `CLAUDE_CONFIG_DIR`. Switching to another TUI editor does not help, and Claude Code has no setting or environment variable that changes it (checked 2026-12-03, version 2.1.335).

**Fix:** `tui-edit.cmd` starts the editor with `start "Claude prompt" /wait`. The editor gets its own console with its own keyboard input and Claude Code waits until you close it. The editor opens in a new Windows Terminal tab or window; click it or use Alt+Tab if it does not get focus.

Verified on 2026-12-03 with Claude Code 2.1.335, Windows Terminal 1.25, micro 2.0.15 on Windows 11. Details, rejected options and sources: [research note](../../../Research/claude-code-windows-ctrl-g-tui-editor-2026-12-03.md).

## Let your agent set it up

Give Claude Code (or another agent) this prompt from the course repository:

```text
Configure the Ctrl+G Windows TUI editor fix by following
course-materials/agent-configs/claude/windows-tui-editor/AGENTS.md
```

The agent copies the wrapper, edits your **user** `settings.json` and checks the result. Restart Claude Code afterwards.

## Manual setup

1. Copy `tui-edit.cmd` to a folder **without spaces** in its path, for example `C:\Users\<you>\.claude\bin\` (with a custom `CLAUDE_CONFIG_DIR`, use `<CLAUDE_CONFIG_DIR>\bin\`).
2. Open your user settings: `%USERPROFILE%\.claude\settings.json`, or `settings.json` inside `CLAUDE_CONFIG_DIR` when it is set. Add or merge the `env` block. Use your own path, with doubled backslashes:

   ```json
   {
     "env": {
       "VISUAL": "C:\\Users\\<you>\\.claude\\bin\\tui-edit.cmd",
       "EDITOR": "C:\\Users\\<you>\\.claude\\bin\\tui-edit.cmd"
     }
   }
   ```

   Set **both**: Claude Code reads `VISUAL` first. The `env` block applies only inside Claude Code, so Git and your shell keep their own `EDITOR`.
3. Optional, another editor: add `"TUI_EDITOR": "fresh"` (or a full path such as `"C:\\Program Files\\Vim\\vim92\\vim.exe"`) to the same `env` block. Default is `micro` from `PATH`.
4. Restart Claude Code, type a few words, press **Ctrl+G**, edit, save and quit (micro: Ctrl+S, Ctrl+Q). The edited text appears in the prompt.

## If something does not work

| Symptom | Fix |
|---|---|
| Ctrl+G does nothing or shows a launch error | Run the wrapper through `cmd.exe` explicitly: set both variables to `"cmd.exe /d /c C:\\Users\\<you>\\.claude\\bin\\tui-edit.cmd"`. |
| The editor window opens and closes at once | The editor is not on `PATH`: set `TUI_EDITOR` to its full path. |
| You prefer not to use a wrapper | Use a GUI editor: `"VISUAL": "code --wait"` or `"notepad"`. Slower to open, but has no console involved. |

To undo, remove the `env` entries and the copied `tui-edit.cmd`.
