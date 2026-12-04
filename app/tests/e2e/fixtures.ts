import { test as base, expect } from "@playwright/test";

/**
 * Shared E2E fixtures (ADR-006 §3.4): every test fails on console errors / page errors and when any /api
 * response body contains the provider key prefix or the variable name. Never prints matched text, only URLs.
 */
export const test = base.extend<{ guards: void }>({
  guards: [
    async ({ page }, use) => {
      const consoleErrors: string[] = [];
      const leaks: string[] = [];
      const pending: Promise<void>[] = [];

      page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(`${msg.text()} @ ${msg.location().url}`);
      });
      page.on("pageerror", (err) => consoleErrors.push(`pageerror: ${err.message}`));
      page.on("response", (res) => {
        const url = res.url();
        if (!new URL(url).pathname.startsWith("/api/")) return;
        pending.push(
          res
            .text()
            .then((body) => {
              if (body.includes("sk-or-") || body.includes("OPENROUTER_API_KEY")) leaks.push(url);
            })
            .catch(() => undefined),
        );
      });

      await use();

      await Promise.all(pending);
      expect(leaks, `Klucz dostawcy w odpowiedzi API (tylko adresy): ${leaks.join(", ")}`).toEqual([]);
      expect(consoleErrors, "Błędy konsoli / strony").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
