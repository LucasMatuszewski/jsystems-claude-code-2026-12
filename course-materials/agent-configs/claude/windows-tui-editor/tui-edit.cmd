@echo off
rem Claude Code Ctrl+G on native Windows: open a terminal (TUI) editor in its own console.
rem Without this, Claude Code keeps a pending console read and the editor gets no keystrokes
rem (anthropics/claude-code#92757). "start /wait" gives the editor a separate console input
rem buffer and blocks until the editor exits, so Claude reads the saved prompt afterwards.
rem Setup: see README.md (people) or AGENTS.md (agents) next to this file.
rem Editor: micro from PATH by default; set TUI_EDITOR to another executable to change it.
setlocal
if not defined TUI_EDITOR set "TUI_EDITOR=micro"
start "Claude prompt" /wait "%TUI_EDITOR%" %*
exit /b %ERRORLEVEL%
