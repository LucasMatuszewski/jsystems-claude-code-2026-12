# Osobne konto Claude Code na kurs (szkoleniowe obok firmowego)

Cel: pracować w Claude Code na koncie szkoleniowym tak, żeby firmowe logowanie, ustawienia i historia zostały nietknięte. Osobny katalog `CLAUDE_CONFIG_DIR` rozdziela logowanie, ustawienia i historię Claude Code na tym samym komputerze i koncie Windows.

Nie potrzebujesz dostępu do zmiennych środowiskowych Windows ani do PATH. Polecenie `claude-course` ustawia `CLAUDE_CONFIG_DIR` tylko dla uruchomionego procesu. Zwykłe `claude` dalej korzysta z `%USERPROFILE%\.claude`, czyli z konta firmowego.

Stan: dokumentacja sprawdzona 04.12.2026. Oba warianty Windows przetestowane na Claude Code 2.1.332, wariant Bash na 2.1.336 (bez logowania, tylko stan konta). [Zmienne środowiskowe](https://code.claude.com/docs/en/env-vars) · [Logowanie i poświadczenia](https://code.claude.com/docs/en/authentication).

## Co rozdziela `CLAUDE_CONFIG_DIR`

W katalogu `%USERPROFILE%\.claude-course` Claude Code trzyma osobno:

- logowanie (`.credentials.json`; na macOS osobny wpis w pęku kluczy dla tego katalogu),
- ustawienia (`settings.json`), stan globalny (`.claude.json`) i historię sesji (`projects\`),
- własne agenty, skille, komendy, pluginy i serwery MCP z zakresu użytkownika.

Nowy katalog jest pusty: nie ma w nim firmowych ustawień, skilli ani serwerów MCP. Ustawienia kursowe (np. [settings.json](../settings.json)) kopiujesz do `%USERPROFILE%\.claude-course\`, nie do `.claude`.

## Windows: plik `claude-course.cmd` (zalecane)

Plik [claude-course.cmd](claude-course.cmd) skopiuj do `%USERPROFILE%\.local\bin\`, gdzie instalator Claude Code umieścił `claude.exe`. Ten katalog jest już w PATH, więc `claude-course` działa od razu w PowerShellu i w `cmd`, bez edycji profilu i zmiennych. W PowerShellu z katalogu repozytorium kursu:

```powershell
Copy-Item "course-materials\agent-configs\claude\separate-course-account\claude-course.cmd" "$HOME\.local\bin\"
```

Jeśli `claude` jest zainstalowane inaczej (npm, WinGet), sprawdź `where.exe claude` i skopiuj plik do tamtego katalogu. Plik `.cmd` nie podlega zasadom wykonywania skryptów PowerShella (`ExecutionPolicy`).

## Windows: funkcja PowerShell (gdy pliki `.cmd` są zablokowane)

Wklej funkcję do okna PowerShella. Polecenie wklejone ręcznie działa też wtedy, gdy firma blokuje skrypty i `$PROFILE`, ale tylko w tym oknie: w nowym wklej je ponownie. Jeśli polityka pozwala, dopisz funkcję do `$PROFILE`.

```powershell
function claude-course {
    $names = 'CLAUDE_CONFIG_DIR', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN',
             'ANTHROPIC_PROFILE', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX',
             'CLAUDE_CODE_USE_FOUNDRY'
    $previous = @{}
    foreach ($name in $names) { $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
    try {
        foreach ($name in $names) { Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue }
        $env:CLAUDE_CONFIG_DIR = "$HOME\.claude-course"
        New-Item -ItemType Directory -Force -Path $env:CLAUDE_CONFIG_DIR | Out-Null
        claude @args
    }
    finally {
        foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process') }
    }
}
```

## Linux, macOS, WSL, Git Bash

Dopisz funkcję do `~/.bashrc` (lub `~/.zshrc`) albo wklej ją do terminala:

```bash
claude-course() (
  course_dir="$HOME/.claude-course"
  mkdir -p -- "$course_dir"
  exec env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN -u CLAUDE_CODE_OAUTH_TOKEN \
    -u ANTHROPIC_PROFILE -u ANTHROPIC_BASE_URL -u CLAUDE_CODE_USE_BEDROCK \
    -u CLAUDE_CODE_USE_VERTEX -u CLAUDE_CODE_USE_FOUNDRY \
    CLAUDE_CONFIG_DIR="$course_dir" claude "$@"
)
```

## Logowanie na konto szkoleniowe

1. Sprawdź, że katalog kursowy jest pusty: `claude-course auth status --text` musi pokazać `Not logged in`. Jeśli pokazuje logowanie, przerwij i sprawdź, skąd pochodzi.
2. Zaloguj się: `claude-course auth login --email <adres-szkoleniowy>` (albo `claude-course` i `/login`). Przeglądarka musi pokazać konto szkoleniowe. Jeśli jest zalogowana na konto firmowe, wyloguj ją albo użyj osobnego profilu przeglądarki.
3. Uruchom `claude-course` i wpisz `/status`: konto i organizacja muszą być szkoleniowe.
4. Sprawdź konto firmowe: zwykłe `claude auth status --text` pokazuje dalej firmowe logowanie.

Po kursie: `claude-course auth logout`, a potem usuń katalog `%USERPROFILE%\.claude-course` i plik `claude-course.cmd`. Nie kopiuj ani nie wyświetlaj `.credentials.json`.

## Co robi polecenie `claude-course`

- Ustawia `CLAUDE_CONFIG_DIR` tylko dla uruchomionego Claude Code. Plik `.cmd` działa w osobnym procesie, funkcja PowerShell przywraca wcześniejsze wartości, a wersja Bash działa w podpowłoce, więc bieżący terminal się nie zmienia.
- Pomija odziedziczone klucze i tokeny (`ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`), przekierowanie na firmową bramkę (`ANTHROPIC_BASE_URL`) i przełączniki Bedrock, Vertex i Foundry. Mają one [pierwszeństwo przed logowaniem](https://code.claude.com/docs/en/authentication#authentication-precedence), więc na laptopie firmowym po cichu zastąpiłyby konto szkoleniowe.
- Nie zapisuje `CLAUDE_CONFIG_DIR` w `settings.json`. Dokumentacja na to pozwala, ale w ustawieniach użytkownika przełączyłoby to także zwykłe `claude`.

## Co zostaje wspólne

Izolacja obejmuje logowanie, ustawienia i lokalny stan Claude Code, nie pliki ani inne narzędzia:

- Ustawienia zarządzane przez firmę (managed settings) obowiązują dalej. Jeśli wymuszają firmowe konto, organizację albo bramkę, `claude-course` tego nie obejdzie: skorzystaj z maszyny szkoleniowej.
- Ustawienia projektu (`.claude/settings.json`, `.mcp.json`, `CLAUDE.md` w repozytorium) działają w każdym koncie. Do ćwiczeń używaj repozytoriów szkoleniowych.
- Claude Code czyta pliki, do których ma dostęp Twoje konto Windows. Menedżer poświadczeń Git, `gh`, klucze SSH, dyski sieciowe i przeglądarka pozostają wspólne.
- Wtyczki VS Code i JetBrains uruchamiają własny proces Claude Code z kontem firmowym. Nie zmieniaj w nich konta na laptopie firmowym; na kursie używaj `claude-course` w terminalu.
- Claude Desktop loguje się osobno i nie korzysta z `CLAUDE_CONFIG_DIR`.

Szersze omówienie ryzyk i testu przed kursem (na przykładzie Codex, zasady są te same): [konto szkoleniowe na laptopie firmowym](../../../Research/course-account-on-company-laptop-2026-10-28.md). Odpowiednik dla Codex: [codex/separate-course-account](../../codex/separate-course-account/README.md).
