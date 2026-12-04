// Record/replay of real model HTTP exchanges (ADR-006 §3.1). The only mocked dependency in
// integration tests is the model traffic, and only from recordings made by `npm run test:capture`.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { flushCostLedger, withCostLedger } from "@/server/cost-ledger";

export interface ImageRef {
  sha256: string;
  bytes: number;
  mediaType: string;
}

export interface RecordedExchange {
  request: { method: string; url: string; headers: Record<string, string>; body: unknown };
  response: {
    status: number;
    headers: Record<string, string>;
    body: unknown;
    bodyKind: "json" | "sse" | "text";
  };
  latencyMs: number;
  model: string;
  jevSnapshot?: string;
}

export interface Recording {
  scenario: string;
  capturedAt: string;
  appCommit: string;
  exchanges: RecordedExchange[];
}

export interface ModelFetchOptions {
  mode?: "capture" | "replay";
  /** Recordings directory; default `tests/recordings`. */
  dir?: string;
  /** Real transport used in capture mode; default `globalThis.fetch`. */
  transport?: typeof fetch;
  appCommit?: string;
}

const DEFAULT_DIR = path.resolve(__dirname, "../../recordings");
const SECRET_HEADERS = new Set(["authorization", "cookie", "x-api-key", "set-cookie"]);
// Dropped from recorded responses: replay hands over an already decoded body.
const DROP_RESPONSE_HEADERS = new Set(["set-cookie", "content-length", "content-encoding", "transfer-encoding"]);
const IGNORED_KEYS = new Set(["session_id", "x-session-id", "stream_options", "user"]);

const STALE = "uruchom npm run test:capture";

// ---------- helpers ----------

function sha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

function imageRef(base64: string, mediaType: string): ImageRef {
  const buf = Buffer.from(base64, "base64");
  return { sha256: sha256(buf), bytes: buf.length, mediaType };
}

/** Replaces `data:image/...;base64,` strings and Jev `data_base64` values by `{sha256, bytes, mediaType}`. */
export function replaceImages(value: unknown, parent?: Record<string, unknown>, key?: string): unknown {
  if (typeof value === "string") {
    const m = /^data:(image\/[A-Za-z0-9.+-]+);base64,([\s\S]*)$/.exec(value);
    if (m) return imageRef(m[2]!, m[1]!);
    if (key === "data_base64") {
      const mt = parent?.media_type ?? parent?.mediaType ?? parent?.mime_type;
      return imageRef(value, typeof mt === "string" ? mt : "application/octet-stream");
    }
    return value;
  }
  if (Array.isArray(value)) return value.map((v) => replaceImages(v));
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, replaceImages(v, obj, k)]));
  }
  return value;
}

function headersToRecord(h: HeadersInit | undefined, drop: (name: string) => boolean): Record<string, string> {
  const out: Record<string, string> = {};
  new Headers(h).forEach((v, k) => {
    if (!drop(k.toLowerCase())) out[k.toLowerCase()] = v;
  });
  return out;
}

function parseBody(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function requestText(input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]): Promise<string> {
  const body = init?.body ?? (input instanceof Request ? await input.clone().text() : undefined);
  if (body == null) return "";
  if (typeof body === "string") return body;
  if (body instanceof Uint8Array) return Buffer.from(body).toString("utf8");
  return String(body);
}

function urlOf(input: Parameters<typeof fetch>[0]): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

function normalise(text: string): string {
  return text
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<uuid>")
    .replace(/msg_[A-Za-z0-9]+/g, "<msg>")
    .replace(/call_[A-Za-z0-9]+/g, "<call>");
}

function stripIgnored(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stripIgnored);
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .filter(([k]) => !IGNORED_KEYS.has(k))
        .map(([k, x]) => [k, stripIgnored(x)]),
    );
  }
  return v;
}

/** Normalised request fingerprint as ordered named fields (ADR-006 §3.1). */
export function fingerprint(url: string, body: unknown): Record<string, string> {
  const fp: Record<string, string> = { path: new URL(url).pathname };
  const clean = stripIgnored(body);
  if (!clean || typeof clean !== "object" || Array.isArray(clean)) {
    fp.body = normalise(JSON.stringify(clean ?? null));
    return fp;
  }
  const b = clean as Record<string, unknown>;
  const put = (k: string, v: unknown) => {
    if (v !== undefined) fp[k] = normalise(JSON.stringify(v));
  };
  put("model", b.model);
  put("messages", b.messages);
  if (Array.isArray(b.tools)) {
    put(
      "tools",
      b.tools.map((t) => {
        const o = t as { name?: string; function?: { name?: string } };
        return o.function?.name ?? o.name ?? null;
      }),
    );
  }
  if (b.response_format !== undefined) {
    fp.response_format = createHash("sha256").update(normalise(JSON.stringify(b.response_format))).digest("hex");
  }
  put("questions", b.questions);
  put("state", b.state);
  if (b.assets !== undefined) put("assets", b.assets);
  return fp;
}

function firstDifference(a: Record<string, string>, b: Record<string, string>): string | undefined {
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (a[k] !== b[k]) return k;
  }
  return undefined;
}

function gitCommit(): string {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "unknown";
  }
}

/** True when the text contains an OpenRouter key prefix or an Authorization header. */
export function scanSecrets(text: string): boolean {
  return /sk-or-/.test(text) || /authorization/i.test(text);
}

function chunkText(text: string, parts = 4): Uint8Array[] {
  const bytes = new TextEncoder().encode(text);
  const size = Math.max(1, Math.ceil(bytes.length / parts));
  const out: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += size) out.push(bytes.slice(i, i + size));
  return out;
}

// ---------- public API ----------

export function modelFetch(scenario: string, options: ModelFetchOptions = {}): { fetch: typeof fetch; done(): Promise<void> } {
  const mode = options.mode ?? (process.env.RECORD_MODE === "capture" ? "capture" : "replay");
  const dir = options.dir ?? DEFAULT_DIR;
  const file = path.join(dir, `${scenario}.json`);
  return mode === "capture" ? captureFetch(scenario, file, options) : replayFetch(scenario, file);
}

function captureFetch(scenario: string, file: string, options: ModelFetchOptions) {
  const real = withCostLedger(options.transport ?? globalThis.fetch.bind(globalThis));
  const exchanges: RecordedExchange[] = [];
  const jobs: Promise<void>[] = [];

  const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = urlOf(input);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const reqHeaders = headersToRecord(init?.headers ?? (input instanceof Request ? input.headers : undefined), (n) => SECRET_HEADERS.has(n));
    const reqText = await requestText(input, init);
    const slot = exchanges.length;
    exchanges.push(undefined as unknown as RecordedExchange); // keep call order
    const started = Date.now();
    const res = await real(input, init);
    const copy = res.clone();
    jobs.push(
      (async () => {
        const text = await copy.text();
        const latencyMs = Date.now() - started;
        const ct = res.headers.get("content-type") ?? "";
        const parsed = parseBody(text);
        const bodyKind = ct.includes("text/event-stream") ? "sse" : typeof parsed === "string" ? "text" : "json";
        const reqBody = replaceImages(parseBody(reqText));
        const respObj = bodyKind === "json" ? (parsed as { model?: unknown }) : undefined;
        const model =
          (reqBody && typeof reqBody === "object" && typeof (reqBody as { model?: unknown }).model === "string"
            ? ((reqBody as { model: string }).model)
            : undefined) ?? (typeof respObj?.model === "string" ? respObj.model : "");
        const ex: RecordedExchange = {
          request: { method, url, headers: reqHeaders, body: reqBody },
          response: {
            status: res.status,
            headers: headersToRecord(res.headers, (n) => DROP_RESPONSE_HEADERS.has(n)),
            body: bodyKind === "json" ? parsed : text,
            bodyKind,
          },
          latencyMs,
          model,
        };
        if (/\/decisions/.test(url) && typeof respObj?.model === "string") ex.jevSnapshot = respObj.model;
        exchanges[slot] = ex;
      })(),
    );
    return res;
  }) as typeof fetch;

  return {
    fetch: fetchImpl,
    async done() {
      await Promise.all(jobs);
      await flushCostLedger();
      const recording: Recording = {
        scenario,
        capturedAt: new Date().toISOString(),
        appCommit: options.appCommit ?? gitCommit(),
        exchanges,
      };
      const text = JSON.stringify(recording, null, 2) + "\n";
      if (scanSecrets(text)) throw new Error(`nagranie ${scenario} zawiera sekret – przerwano zapis`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    },
  };
}

function replayFetch(scenario: string, file: string) {
  let recording: Recording | undefined;
  let next = 0;
  const load = (): Recording => {
    if (!fs.existsSync(file)) throw new Error(`brak nagrania ${scenario} – ${STALE}`);
    recording ??= JSON.parse(fs.readFileSync(file, "utf8")) as Recording;
    return recording;
  };

  const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const rec = load();
    const n = next + 1;
    const exchange = rec.exchanges[next];
    if (!exchange) throw new Error(`nagranie nieaktualne – ${STALE} (${scenario}, wymiana ${n}: liczba wywołań)`);
    const url = urlOf(input);
    const body = replaceImages(parseBody(await requestText(input, init)));
    const actual = fingerprint(url, body);
    const expected = fingerprint(exchange.request.url, exchange.request.body);
    const diff = firstDifference(actual, expected);
    if (diff) throw new Error(`nagranie nieaktualne – ${STALE} (${scenario}, wymiana ${n}: ${diff})`);
    next++;

    const { response } = exchange;
    const headers = new Headers(response.headers);
    if (response.bodyKind === "sse") {
      const chunks = chunkText(response.body as string);
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const c of chunks) controller.enqueue(c);
          controller.close();
        },
      });
      return new Response(stream, { status: response.status, headers });
    }
    const text = response.bodyKind === "json" ? JSON.stringify(response.body) : String(response.body);
    return new Response(text, { status: response.status, headers });
  }) as typeof fetch;

  return {
    fetch: fetchImpl,
    async done() {
      const rec = load();
      if (next < rec.exchanges.length) {
        throw new Error(`nagranie ${scenario}: niewykorzystane wymiany (${next}/${rec.exchanges.length}) – ${STALE}`);
      }
    },
  };
}
