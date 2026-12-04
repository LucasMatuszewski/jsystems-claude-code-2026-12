# Subagenci w AI Chat: briefy i przykładowe definicje

Rozmawiasz z głównym agentem (orkiestratorem), a on deleguje zadania doraźnym subagentom i nadaje im rolę w briefie: backend, frontend, QA. Gotowe pliki ról nie są do tego potrzebne. Własną definicję w `.claude/agents/` zapisz tylko dla pracy zlecanej wielokrotnie z tymi samymi instrukcjami, modelem lub narzędziami. W module 2.3 robimy to dla roli QA: przygotuj `.claude/agents/qa-engineer.md` na podstawie PRD, ADR i rzeczywistej struktury aplikacji, a potem porównaj go z przykładem w `agents/`.

Pliki `be-developer`, `fe-developer` i `qa-engineer` w `agents/` są nieaktywnymi przykładami definicji, nie obowiązkowym zestawem. Nie kopiuj całej biblioteki do aktywnego katalogu. Subagenci a eksperymentalne Agent Teams (wspólna lista zadań, wiadomości między członkami zespołu): [dokumentacja](https://code.claude.com/docs/en/agent-teams).

Wersja sprawdzona: Claude Code 2.1.302, 18.10.2026. Narzędzie delegowania nazywa się `Agent`; `Task` jest starszą nazwą i aliasem. Definicja zawiera frontmatter `name`, `description`, opcjonalnie `tools`, `model`, `permissionMode` i `memory`. `/agents` w bieżącej wersji wskazuje edycję plików; starszy kreator nie jest uniwersalną instrukcją. Pamięć `project` jest opcjonalna i wymaga kontroli zawartości przed commitem.

Zadania BE i FE mogą ruszyć po ustaleniu kontraktu streamingu. QA może równolegle przygotować scenariusze, lecz uruchamia E2E dopiero na połączonej, działającej aplikacji. Raport subagenta sprawdza agent główny i człowiek. Zagnieżdżona delegacja zależy od wersji i konfiguracji; przykłady nie udostępniają narzędzia `Agent`.

Aktywne `.mcp.json` łączy się z Context7 przez HTTP, a Playwright MCP uruchamia na Windows przez `cmd /c npx` (domyślnie `"enabled": false`). Context7 może wymagać konta lub klucza po wykorzystaniu dostępu publicznego; klucz ustaw lokalnie, nigdy w commicie. Playwright MCP wymaga przeglądarki Chrome na VM. Przy pierwszym uruchomieniu zaakceptuj wyłącznie zaufane serwery w `/mcp`.

Hook bezpieczeństwa Maven jest aktywny w `.claude/settings.json` i uruchamia się tylko przy edycji `pom.xml`; jego kopia jest w `hooks/maven-security.settings.json`. Przykłady hooków blokujących sekrety pozostają w `course-materials/hooks-example/`; przejrzyj skrypt i scal wybrane wpisy z własnymi ustawieniami.

Źródła: [Subagents](https://code.claude.com/docs/en/sub-agents), [MCP](https://code.claude.com/docs/en/mcp), [Settings](https://code.claude.com/docs/en/settings), [Hooks](https://code.claude.com/docs/en/hooks).
