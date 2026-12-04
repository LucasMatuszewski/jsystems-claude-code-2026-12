import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ImageDescriptionSchema } from "@/lib/schemas/image-description";
import { parseConfig } from "@/server/config/parse";
import { processImage } from "@/server/images/core";
import { createModels } from "@/server/llm/provider/core";
import { describeImage, type VisionContext } from "@/server/llm/vision/core";
import { modelFetch, type Recording } from "../../support/recorder";

const IMAGES = path.resolve(__dirname, "../../../../assets/example-images");
const RECORDINGS = path.resolve(__dirname, "../../recordings");

const cfg = parseConfig({ ...process.env, OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY ?? "replay" });

const SYNTHETIC_DESCRIPTION = "Klient zgłasza problem z urządzeniem od kilku dni.";

const complaintCases: { file: string; reason: VisionContext["reasonCategory"]; productName: string; category: string }[] = [
  { file: "laptop-1.png", reason: "battery issue", productName: "Nexon X15", category: "laptop" },
  { file: "laptop-2.webp", reason: "battery issue", productName: "Aurix ProBook 14", category: "laptop" },
  { file: "phone-1.jpg", reason: "screen defect", productName: "Pixelon P9 Pro", category: "smartphone" },
  { file: "phone-2.jpeg", reason: "screen defect", productName: "Pixelon P9 Lite", category: "smartphone" },
  { file: "phone-3.jpeg", reason: "screen defect", productName: "Pixelon P9 Pro", category: "smartphone" },
];

async function run(scenario: string, file: string, ctx: VisionContext) {
  const jpeg = (await processImage(fs.readFileSync(path.join(IMAGES, file)))).modelJpeg;
  const mf = modelFetch(scenario);
  const models = createModels(cfg, { fetch: mf.fetch });
  const result = await describeImage(models, jpeg, ctx);
  await mf.done();
  return { result, models, jpeg };
}

function checkRecordedRequest(scenario: string, modelId: string) {
  if (process.env.RECORD_MODE === "capture") return;
  const rec = JSON.parse(fs.readFileSync(path.join(RECORDINGS, `${scenario}.json`), "utf8")) as Recording;
  expect(rec.exchanges).toHaveLength(1);
  const body = rec.exchanges[0]!.request.body as { model: string; messages: { content: unknown }[] };
  expect(body.model).toBe(modelId);
  const json = JSON.stringify(body.messages);
  const refs = [...json.matchAll(/"sha256":"[0-9a-f]{64}","bytes":(\d+),"mediaType":"([^"]+)"/g)];
  expect(refs).toHaveLength(1);
  expect(Number(refs[0]![1])).toBeLessThanOrEqual(1024 * 1024);
  expect(refs[0]![2]).toBe("image/jpeg");
}

describe("vision step (recorded)", () => {
  for (const c of complaintCases) {
    const scenario = `vision-complaint-${c.file.replace(/\.[a-z]+$/, "")}`;
    it(scenario, async () => {
      const ctx: VisionContext = {
        caseType: "complaint",
        reasonCategory: c.reason,
        descriptionUntrusted: SYNTHETIC_DESCRIPTION,
        productName: c.productName,
        category: c.category,
      };
      const { result, models, jpeg } = await run(scenario, c.file, ctx);
      expect(jpeg.length).toBeLessThanOrEqual(1024 * 1024);
      expect(ImageDescriptionSchema.safeParse(result.description).success).toBe(true);
      expect(result.description.complaint).not.toBeNull();
      expect(result.modelId).toBe(models.ids.vision);
      expect(result.costUsd).toBeGreaterThan(0); // BYOK: taken from upstream_inference_cost
      expect(result.latencyMs).toBeGreaterThanOrEqual(0);
      checkRecordedRequest(scenario, models.ids.vision);
    });
  }

  it("vision-return-phone-1", async () => {
    const scenario = "vision-return-phone-1";
    const ctx: VisionContext = {
      caseType: "return",
      reasonCategory: "changed mind",
      descriptionUntrusted: "",
      productName: "Pixelon P9 Pro",
      category: "smartphone",
    };
    const { result, models } = await run(scenario, "phone-1.jpg", ctx);
    expect(ImageDescriptionSchema.safeParse(result.description).success).toBe(true);
    expect(result.description.return).not.toBeNull();
    expect(["yes", "no", "not_visible"]).toContain(result.description.return!.complete);
    expect(result.modelId).toBe(models.ids.vision);
    checkRecordedRequest(scenario, models.ids.vision);
  });
});
