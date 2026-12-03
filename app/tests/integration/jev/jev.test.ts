import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CaseType, ReasonCategory } from "@/lib/schemas";
import { parseConfig } from "@/server/config/parse";
import { processImage } from "@/server/images/core";
import { JevError, askJev, buildState, questionKeysFor, type JevResult } from "@/server/jev/core";
import { evaluateRules } from "@/server/rules";
import { modelFetch, type Recording } from "../../support/recorder";

const IMAGES = path.resolve(__dirname, "../../../../assets/example-images");
const RECORDINGS = path.resolve(__dirname, "../../recordings");
// Syntactically valid but unknown key, assembled at runtime so no key-like literal sits in the source.
const INVALID_KEY = ["sk", "or", "v1", "0".repeat(64)].join("-");
const capturing = process.env.RECORD_MODE === "capture";

// Capture mode needs the real key (the recorder strips Authorization); replay never sends it.
const cfg = parseConfig({ ...process.env, OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY ?? "replay" });

async function stateFor(caseType: CaseType, file: string) {
  const reasonCategory: ReasonCategory = caseType === "return" ? "changed mind" : "screen defect";
  const purchaseDate = caseType === "return" ? "2026-06-21" : "2026-03-03";
  const rules = evaluateRules({
    businessDate: "2026-07-01",
    caseType,
    reasonCategory,
    form: { purchaseDate, category: caseType === "return" ? "laptop" : "smartphone", modelName: "Produkt testowy" },
    productId: null,
    order: null,
    knownIssue: null,
  });
  const state = buildState({
    caseType,
    reasonCategory,
    descriptionUntrusted:
      caseType === "return" ? "" : "Ekran przestał reagować na dotyk w dolnej części po kilku tygodniach używania.",
    product: {
      name: caseType === "return" ? "Nexon X13 Air" : "Pixelon P9 Lite",
      category: caseType === "return" ? "laptop" : "smartphone",
      hasCard: caseType === "complaint",
    },
    rules,
    knownIssue: null,
    image: null,
    history: { count: 0, items: [] },
    policyExcerpt:
      caseType === "return"
        ? [
            "Zwrot konsumencki: 14 dni od zakupu bez podania przyczyny.",
            "Warunek: sprzęt bez śladów użytkowania, komplet, w oryginalnym pudełku.",
            "Ślady użytkowania lub niekompletny zestaw w terminie: odrzucenie.",
          ]
        : [
            "Gwarancja: 24 miesiące od zakupu włącznie; po terminie: odrzucenie.",
            "Uszkodzenia mechaniczne z winy użytkownika nie podlegają gwarancji.",
            "Produkt bez znanej wady: decyzja na podstawie opisu i zdjęcia.",
          ],
  });
  const jpeg = (await processImage(fs.readFileSync(path.join(IMAGES, file)))).modelJpeg;
  return { state, jpeg };
}

function recorded(scenario: string): Recording {
  return JSON.parse(fs.readFileSync(path.join(RECORDINGS, `${scenario}.json`), "utf8")) as Recording;
}

function checkResult(r: JevResult, keys: string[]) {
  expect(r.snapshot.startsWith("typesafe/jev-1.14")).toBe(true);
  expect(r.answers.map((a) => a.key)).toEqual(keys);
  for (const a of r.answers) {
    if (a.type === "noul") {
      expect(a.noul).toBeGreaterThanOrEqual(0);
      expect(a.noul).toBeLessThanOrEqual(1);
    } else if (a.type === "choice") {
      expect(a.confidence).toBeGreaterThanOrEqual(0);
      expect(a.confidence).toBeLessThanOrEqual(1);
      const sum = Object.values(a.probabilities).reduce((s, p) => s + p, 0);
      expect(Math.abs(sum - 1)).toBeLessThanOrEqual(0.01);
      for (const p of Object.values(a.probabilities)) {
        expect(p).toBeGreaterThanOrEqual(0);
        expect(p).toBeLessThanOrEqual(1);
      }
    }
  }
  expect(r.costUsd).toBeGreaterThanOrEqual(0);
  expect(r.latencyMs).toBeGreaterThanOrEqual(0);
  expect(JSON.stringify(r.requestState)).not.toMatch(/\d{4}-\d{2}-\d{2}/);
}

describe("Jev Decisions client (recorded)", () => {
  const happy: { scenario: string; caseType: CaseType; file: string }[] = [
    { scenario: "jev-complaint", caseType: "complaint", file: "phone-1.jpg" },
    { scenario: "jev-return", caseType: "return", file: "laptop-2.webp" },
  ];
  for (const h of happy) {
    it(h.scenario, async () => {
      const { state, jpeg } = await stateFor(h.caseType, h.file);
      const keys = questionKeysFor(h.caseType);
      const mf = modelFetch(h.scenario);
      const result = await askJev(cfg, { state, questionKeys: keys, jpeg, sessionId: `it-${h.scenario}` }, { fetch: mf.fetch });
      await mf.done();
      checkResult(result, keys);
      if (!capturing) {
        const rec = recorded(h.scenario);
        expect(rec.exchanges).toHaveLength(1);
        const body = rec.exchanges[0]!.request.body as { model: string; assets: { photo: { type: string; format: string } } };
        expect(body.model).toBe(cfg.jevModel);
        expect(body.assets.photo).toMatchObject({ type: "image", format: "jpg" });
        expect(JSON.stringify(rec)).not.toMatch(/sk-or-|authorization/i);
      }
    });
  }

  it("jev-error-400: invalid request is rejected and not retried", async () => {
    const { state, jpeg } = await stateFor("complaint", "phone-1.jpg");
    // The API no longer rejects an unreferenced asset (observed 2026-12-03: 200), so the real 400 is
    // provoked with an unknown model id.
    const mf = modelFetch("jev-error-400");
    const err = await askJev(
      { ...cfg, jevModel: "typesafe/jev-0.0-nonexistent" },
      { state, questionKeys: questionKeysFor("complaint"), jpeg, sessionId: "it-jev-error-400" },
      { fetch: mf.fetch, sleep: async () => {} },
    ).catch((e) => e);
    await mf.done();
    expect(err).toBeInstanceOf(JevError);
    expect(err.code).toBe("JEV_HTTP_400");
    expect(err.status).toBe(400);
    if (!capturing) expect(recorded("jev-error-400").exchanges).toHaveLength(1);
  });

  it("jev-error-401: invalid key is rejected and not retried", async () => {
    const { state, jpeg } = await stateFor("complaint", "phone-1.jpg");
    const mf = modelFetch("jev-error-401");
    const err = await askJev(
      { ...cfg, openrouterApiKey: INVALID_KEY },
      { state, questionKeys: questionKeysFor("complaint"), jpeg, sessionId: "it-jev-error-401" },
      { fetch: mf.fetch, sleep: async () => {} },
    ).catch((e) => e);
    await mf.done();
    expect(err).toBeInstanceOf(JevError);
    expect(err.code).toBe("JEV_HTTP_401");
    expect(err.message).not.toContain(INVALID_KEY);
    if (!capturing) expect(recorded("jev-error-401").exchanges).toHaveLength(1);
  });
});
