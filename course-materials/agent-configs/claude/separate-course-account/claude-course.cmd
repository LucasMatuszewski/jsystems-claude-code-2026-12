@echo off
rem Claude Code on the course account: its own login, settings and history.
rem Variables change only for this run; the Windows user environment stays as it is.
setlocal
set "CLAUDE_CONFIG_DIR=%USERPROFILE%\.claude-course"
if not exist "%CLAUDE_CONFIG_DIR%" mkdir "%CLAUDE_CONFIG_DIR%"
rem Company keys, tokens and providers from the environment would override the course login.
for %%V in (ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN CLAUDE_CODE_OAUTH_TOKEN ANTHROPIC_PROFILE ANTHROPIC_BASE_URL CLAUDE_CODE_USE_BEDROCK CLAUDE_CODE_USE_VERTEX CLAUDE_CODE_USE_FOUNDRY) do set "%%V="
set "CLAUDE_EXE=%USERPROFILE%\.local\bin\claude.exe"
if not exist "%CLAUDE_EXE%" set "CLAUDE_EXE=claude"
"%CLAUDE_EXE%" %*
