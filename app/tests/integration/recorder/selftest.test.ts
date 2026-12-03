import { describe, expect, it } from "vitest";
import { modelFetch } from "../../support/recorder";

// One short real OpenRouter call in capture mode; replayed from tests/recordings/recorder-selftest.json otherwise.
describe("recorder self-test", () => {
  it("records and replays one chat completion", async () => {
    const mf = modelFetch("recorder-selftest");
    const headers: Record<string, string> = { "content-type": "application/json" };
    const key = process.env.OPENROUTER_API_KEY;
    if (process.env.RECORD_MODE === "capture") headers.authorization = `Bearer ${key}`;

    const res = await mf.fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: "openai/gpt-6-luna",
        max_tokens: 16,
        usage: { include: true },
        messages: [{ role: "user", content: "Odpowiedz jednym słowem: tak" }],
      }),
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.choices[0].message).toBeTruthy();
    await mf.done();
  });
});
