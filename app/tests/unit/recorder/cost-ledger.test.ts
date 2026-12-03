import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  costFromResponse,
  createLedger,
  flushCostLedger,
  ledgerTotal,
  readLedger,
  withCostLedger,
} from "@/server/cost-ledger";

const CHAT = "https://openrouter.ai/api/v1/chat/completions";
const JEV = "https://openrouter.ai/api/alpha/decisions";

let dir: string;
let file: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-test-"));
  file = path.join(dir, "ledger.json");
  delete process.env.COST_LEDGER_FILE;
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function fakeFetch(body: string, init: ResponseInit = {}) {
  let calls = 0;
  const impl = (async () => {
    calls++;
    return new Response(body, { status: 200, ...init });
  }) as typeof fetch;
  return { impl, calls: () => calls };
}

describe("costFromResponse", () => {
  it("reads usage.cost from chat completion JSON", () => {
    const r = costFromResponse(CHAT, JSON.stringify({ model: "m/x", usage: { cost: 0.0123 } }));
    expect(r).toMatchObject({ costUsd: 0.0123, model: "m/x" });
    expect(r.costUnknown).toBeUndefined();
  });

  it("reads the last usage.cost from SSE data events", () => {
    const sse = [
      'data: {"model":"m/x","choices":[{"delta":{"content":"a"}}]}',
      "",
      'data: {"model":"m/x","choices":[],"usage":{"cost":0.5}}',
      "",
      'data: {"model":"m/x","choices":[],"usage":{"cost":0.75}}',
      "",
      "data: [DONE]",
      "",
    ].join("\n");
    expect(costFromResponse(CHAT, sse).costUsd).toBe(0.75);
  });

  it("uses upstream_inference_cost for BYOK Jev responses", () => {
    const body = JSON.stringify({
      model: "typesafe/jev",
      usage: { cost: 0, is_byok: true, cost_details: { upstream_inference_cost: 0.0004 } },
    });
    expect(costFromResponse(JEV, body).costUsd).toBe(0.0004);
  });

  it("uses upstream_inference_cost for BYOK chat completions (real capture shape)", () => {
    const body = JSON.stringify({
      model: "m/x",
      usage: { cost: 0, is_byok: true, cost_details: { upstream_inference_cost: 0.0000096 } },
    });
    expect(costFromResponse(CHAT, body).costUsd).toBe(0.0000096);
  });

  it("uses usage.cost for non-BYOK Jev responses", () => {
    const body = JSON.stringify({ usage: { cost: 0.002, is_byok: false } });
    expect(costFromResponse(JEV, body).costUsd).toBe(0.002);
  });

  it("returns 0 and costUnknown for unknown shapes", () => {
    expect(costFromResponse(CHAT, "nie json")).toMatchObject({ costUsd: 0, costUnknown: true });
    expect(costFromResponse(CHAT, "{}")).toMatchObject({ costUsd: 0, costUnknown: true });
  });
});

describe("withCostLedger", () => {
  it("is a pass-through when COST_LEDGER_FILE is not set", async () => {
    const f = fakeFetch("{}");
    const res = await withCostLedger(f.impl)(CHAT);
    expect(res.status).toBe(200);
    expect(f.calls()).toBe(1);
  });

  it("records cost entries for openrouter.ai calls", async () => {
    createLedger(file, 1);
    const f = fakeFetch(JSON.stringify({ model: "m/x", usage: { cost: 0.25 } }));
    const res = await withCostLedger(f.impl, { file })(CHAT);
    expect(await res.json()).toMatchObject({ model: "m/x" });
    await flushCostLedger();
    expect(ledgerTotal(file)).toBeCloseTo(0.25);
    expect(readLedger(file).entries[0]).toMatchObject({ kind: "llm", url: CHAT, model: "m/x", costUsd: 0.25 });
  });

  it("classifies Jev calls and ignores the key endpoint and other hosts", async () => {
    createLedger(file, 1);
    const jev = fakeFetch(
      JSON.stringify({ usage: { cost: 0, is_byok: true, cost_details: { upstream_inference_cost: 0.1 } } }),
    );
    await withCostLedger(jev.impl, { file })(JEV);
    const other = fakeFetch("{}");
    await withCostLedger(other.impl, { file })("https://openrouter.ai/api/v1/key");
    await withCostLedger(other.impl, { file })("https://example.com/x");
    await flushCostLedger();
    const { entries } = readLedger(file);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.kind).toBe("jev");
    expect(ledgerTotal(file)).toBeCloseTo(0.1);
  });

  it("blocks the next call once the sum reached the cap", async () => {
    createLedger(file, 0.5);
    const f = fakeFetch(JSON.stringify({ usage: { cost: 0.5 } }));
    const wrapped = withCostLedger(f.impl, { file });
    await wrapped(CHAT);
    await flushCostLedger();
    await expect(wrapped(CHAT)).rejects.toThrow("przekroczono limit kosztu testów (0.5 USD)");
    expect(f.calls()).toBe(1);
  });

  it("does not delay a streamed response and still records its cost", async () => {
    createLedger(file, 1);
    const sse = 'data: {"model":"m/x","usage":{"cost":0.3}}\n\ndata: [DONE]\n\n';
    const f = fakeFetch(sse, { headers: { "content-type": "text/event-stream" } });
    const res = await withCostLedger(f.impl, { file })(CHAT);
    expect(await res.text()).toBe(sse);
    await flushCostLedger();
    expect(ledgerTotal(file)).toBeCloseTo(0.3);
  });

  it("keeps all entries under concurrent calls", async () => {
    createLedger(file, 10);
    const f = fakeFetch(JSON.stringify({ usage: { cost: 0.01 } }));
    const wrapped = withCostLedger(f.impl, { file });
    await Promise.all(Array.from({ length: 12 }, () => wrapped(CHAT)));
    await flushCostLedger();
    expect(readLedger(file).entries).toHaveLength(12);
  });
});
