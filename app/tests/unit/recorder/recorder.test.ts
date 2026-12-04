import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { modelFetch, scanSecrets } from "../../support/recorder";

const CHAT = "https://openrouter.ai/api/v1/chat/completions";
const UUID_LOWER = "123e4567-e89b-12d3-a456-426614174000";
const UUID_UPPER = UUID_LOWER.toUpperCase();
const IMG_B64 = Buffer.from("fake-image-bytes").toString("base64");
const OK_BODY = '{"model":"m/x","choices":[{"message":{"content":"ok"}}]}';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "recorder-test-"));
  delete process.env.COST_LEDGER_FILE;
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function transport(responses: Array<{ body: string; headers?: Record<string, string> }>): typeof fetch {
  let i = 0;
  return (async () => {
    const r = responses[i++]!;
    return new Response(r.body, { status: 200, headers: r.headers });
  }) as typeof fetch;
}

function chatBody(text: string, extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    model: "m/x",
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text },
          { type: "image_url", image_url: { url: `data:image/jpeg;base64,${IMG_B64}` } },
        ],
      },
    ],
    ...extra,
  });
}

async function capture(scenario: string, bodies: string[]) {
  const mf = modelFetch(scenario, {
    mode: "capture",
    dir,
    appCommit: "abc1234",
    transport: transport(bodies.map(() => ({ body: OK_BODY }))),
  });
  for (const b of bodies) {
    await mf.fetch(CHAT, {
      method: "POST",
      headers: { authorization: "Bearer sk-or-secret", "content-type": "application/json", cookie: "a=b" },
      body: b,
    });
  }
  await mf.done();
  return JSON.parse(fs.readFileSync(path.join(dir, `${scenario}.json`), "utf8"));
}

describe("capture", () => {
  it("writes metadata, strips secrets and replaces base64 images", async () => {
    const rec = await capture("s1", [chatBody("hej")]);
    expect(rec).toMatchObject({ scenario: "s1", appCommit: "abc1234" });
    expect(typeof rec.capturedAt).toBe("string");
    const ex = rec.exchanges[0];
    expect(ex.request.headers.authorization).toBeUndefined();
    expect(ex.request.headers.cookie).toBeUndefined();
    const url = ex.request.body.messages[0].content[1].image_url.url;
    expect(url).toEqual({
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      bytes: Buffer.from("fake-image-bytes").length,
      mediaType: "image/jpeg",
    });
    expect(ex.response).toMatchObject({ status: 200, bodyKind: "json" });
    expect(ex.model).toBe("m/x");
    expect(scanSecrets(JSON.stringify(rec))).toBe(false);
  });

  it("replaces Jev assets data_base64", async () => {
    const body = JSON.stringify({ questions: {}, assets: { photo: { media_type: "image/png", data_base64: IMG_B64 } } });
    const rec = await capture("jev1", [body]);
    expect(rec.exchanges[0].request.body.assets.photo.data_base64).toMatchObject({ mediaType: "image/png" });
  });

  it("stores SSE bodies as exact text", async () => {
    const sse = 'data: {"a":1}\n\ndata: [DONE]\n\n';
    const mf = modelFetch("sse", {
      mode: "capture",
      dir,
      appCommit: "x",
      transport: transport([{ body: sse, headers: { "content-type": "text/event-stream" } }]),
    });
    const res = await mf.fetch(CHAT, { method: "POST", body: chatBody("x") });
    expect(await res.text()).toBe(sse);
    await mf.done();
    const rec = JSON.parse(fs.readFileSync(path.join(dir, "sse.json"), "utf8"));
    expect(rec.exchanges[0].response).toMatchObject({ bodyKind: "sse", body: sse });
  });
});

describe("replay", () => {
  it("returns the recorded response for a matching request", async () => {
    await capture("ok", [chatBody("hej")]);
    const mf = modelFetch("ok", { mode: "replay", dir });
    const res = await mf.fetch(CHAT, { method: "POST", body: chatBody("hej") });
    expect(res.status).toBe(200);
    expect((await res.json()).choices[0].message.content).toBe("ok");
    await mf.done();
  });

  it("replays SSE as a stream with the exact recorded text", async () => {
    const sse = 'data: {"a":1}\n\ndata: {"b":2}\n\ndata: [DONE]\n\n';
    const cap = modelFetch("sse2", {
      mode: "capture",
      dir,
      appCommit: "x",
      transport: transport([{ body: sse, headers: { "content-type": "text/event-stream" } }]),
    });
    await (await cap.fetch(CHAT, { method: "POST", body: chatBody("x") })).text();
    await cap.done();
    const mf = modelFetch("sse2", { mode: "replay", dir });
    const res = await mf.fetch(CHAT, { method: "POST", body: chatBody("x") });
    expect(res.body).toBeInstanceOf(ReadableStream);
    expect(await res.text()).toBe(sse);
    await mf.done();
  });

  it("fails with 'nagranie nieaktualne' when the request body changed", async () => {
    await capture("stale", [chatBody("hej")]);
    const mf = modelFetch("stale", { mode: "replay", dir });
    await expect(mf.fetch(CHAT, { method: "POST", body: chatBody("zmieniony tekst") })).rejects.toThrow(
      /nagranie nieaktualne – uruchom npm run test:capture \(stale, wymiana 1: messages\)/,
    );
  });

  it("fails when an image hash changed", async () => {
    await capture("img", [chatBody("hej")]);
    const other = chatBody("hej").replace(IMG_B64, Buffer.from("other-bytes").toString("base64"));
    const mf = modelFetch("img", { mode: "replay", dir });
    await expect(mf.fetch(CHAT, { method: "POST", body: other })).rejects.toThrow(/nagranie nieaktualne/);
  });

  it("fails done() when recorded exchanges were not used", async () => {
    await capture("unused", [chatBody("a"), chatBody("b")]);
    const mf = modelFetch("unused", { mode: "replay", dir });
    await mf.fetch(CHAT, { method: "POST", body: chatBody("a") });
    await expect(mf.done()).rejects.toThrow(/niewykorzystane/);
  });

  it("fails when the recording is missing", async () => {
    const mf = modelFetch("nope", { mode: "replay", dir });
    await expect(mf.fetch(CHAT, { method: "POST", body: chatBody("a") })).rejects.toThrow(
      "brak nagrania nope – uruchom npm run test:capture",
    );
  });

  it("fails when the app calls more often than recorded", async () => {
    await capture("extra", [chatBody("a")]);
    const mf = modelFetch("extra", { mode: "replay", dir });
    await mf.fetch(CHAT, { method: "POST", body: chatBody("a") });
    await expect(mf.fetch(CHAT, { method: "POST", body: chatBody("a") })).rejects.toThrow(/nagranie nieaktualne/);
  });

  it("matches requests that differ only in UUID case, AI SDK ids and ignored fields", async () => {
    const a = chatBody(`id ${UUID_LOWER} msg_abc123 call_XyZ9`, {
      session_id: "s-1",
      user: "u1",
      stream_options: { include_usage: true },
    });
    const b = chatBody(`id ${UUID_UPPER} msg_zzz999 call_Q1w2`, { session_id: "s-2", user: "u2" });
    await capture("norm", [a]);
    const mf = modelFetch("norm", { mode: "replay", dir });
    await expect(
      mf.fetch(CHAT, { method: "POST", body: b, headers: { "x-session-id": "other" } }),
    ).resolves.toBeInstanceOf(Response);
    await mf.done();
  });
});

describe("scanSecrets", () => {
  it("flags sk-or- keys and Authorization headers", () => {
    expect(scanSecrets("token sk-or-x")).toBe(true);
    expect(scanSecrets('{"headers":{"Authorization":"Bearer a"}}')).toBe(true);
    expect(scanSecrets('{"authorization": "x"}')).toBe(true);
    expect(scanSecrets('{"content":"zwykły tekst"}')).toBe(false);
  });

  it("finds no secrets in any committed recording or capture", () => {
    for (const d of ["recordings", "captures"]) {
      const full = path.resolve(__dirname, "../../", d);
      if (!fs.existsSync(full)) continue;
      for (const f of fs.readdirSync(full)) {
        const p = path.join(full, f);
        if (fs.statSync(p).isFile()) expect(scanSecrets(fs.readFileSync(p, "utf8")), p).toBe(false);
      }
    }
  });
});
