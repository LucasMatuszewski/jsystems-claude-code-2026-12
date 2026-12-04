import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openReader } from "@/server/db/connections";
import { getCaseDetail } from "@/server/db/read-queries";
import { createPipelineDeps } from "@/server/pipeline/deps";
import { createCaseWithPhoto, parseCaseForm } from "@/server/pipeline/create-case";
import { BUSINESS_DATE, ORDER_DATE, makeForm, setupEnv, validFields } from "./support";

let env: ReturnType<typeof setupEnv>;
let reader: ReturnType<typeof openReader>;

beforeEach(() => {
  env = setupEnv();
  reader = openReader(env.db.path);
});
afterEach(() => {
  reader.close();
  env.cleanup();
});

type Err = {
  ok: false;
  status: number;
  body: { error: { code: string; message: string; fields?: { path: string; message: string }[] } };
};

function expectFail(r: Awaited<ReturnType<typeof parseCaseForm>>): Err {
  expect(r.ok).toBe(false);
  return r as Err;
}
const fieldMsg = (e: Err, p: string) => e.body.error.fields?.find((f) => f.path === p)?.message;

describe("parseCaseForm", () => {
  it("accepts a valid complaint with a photo", async () => {
    const r = await parseCaseForm(makeForm(validFields()), BUSINESS_DATE, reader);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.values.orderId).toBe(3586);
      expect(r.photoBytes.length).toBeGreaterThan(1000);
    }
  });

  it("rejects a complaint without description", async () => {
    const e = expectFail(await parseCaseForm(makeForm(validFields({ description: "" })), BUSINESS_DATE, reader));
    expect(e.status).toBe(400);
    expect(fieldMsg(e, "description")).toBe("Opis przyczyny jest wymagany dla reklamacji");
  });

  it("rejects a missing photo", async () => {
    const e = expectFail(await parseCaseForm(makeForm(validFields(), null), BUSINESS_DATE, reader));
    expect(e.status).toBe(400);
    expect(fieldMsg(e, "photo")).toBe("Dodaj zdjęcie sprzętu");
  });

  it("rejects a purchase date after the business date", async () => {
    const e = expectFail(await parseCaseForm(makeForm(validFields({ purchaseDate: "2026-07-02" })), BUSINESS_DATE, reader));
    expect(e.status).toBe(400);
    expect(fieldMsg(e, "purchaseDate")).toContain("późniejsza niż data biznesowa");
  });

  it("PR #2 review: rejects an order placed after the business date with a field error on orderId", async () => {
    // AC-57 allows an earlier BUSINESS_DATE; the rules stage would otherwise throw on every retry.
    const dayBefore = new Date(Date.parse(`${ORDER_DATE}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    const e = expectFail(await parseCaseForm(makeForm(validFields({ purchaseDate: dayBefore })), dayBefore, reader));
    expect(e.status).toBe(400);
    expect(fieldMsg(e, "orderId")).toBe("Zamówienie jest późniejsze niż data biznesowa");
  });

  it("rejects an unknown order", async () => {
    const e = expectFail(await parseCaseForm(makeForm(validFields({ orderId: "99999999" })), BUSINESS_DATE, reader));
    expect(e.status).toBe(400);
    expect(fieldMsg(e, "orderId")).toBe("Nie znaleziono zamówienia o tym numerze");
  });

  it("requires an item for a multi-item order and rejects one not in the order", async () => {
    // Order 4750 has three items.
    const without = expectFail(await parseCaseForm(makeForm(validFields({ orderId: "4750" })), BUSINESS_DATE, reader));
    expect(fieldMsg(without, "orderItemProductId")).toBe("Wybierz produkt z zamówienia");
    const foreign = expectFail(
      await parseCaseForm(makeForm(validFields({ orderId: "4750", orderItemProductId: "999" })), BUSINESS_DATE, reader),
    );
    expect(fieldMsg(foreign, "orderItemProductId")).toBe("Wybierz produkt z zamówienia");
  });

  it("answers 413 for a photo over 10 MB", async () => {
    const big = { bytes: Buffer.alloc(11 * 1024 * 1024), name: "big.jpg", type: "image/jpeg" };
    const e = expectFail(await parseCaseForm(makeForm(validFields(), big), BUSINESS_DATE, reader));
    expect(e.status).toBe(413);
    expect(e.body.error.code).toBe("PHOTO_TOO_LARGE");
  });
});

describe("createCaseWithPhoto", () => {
  it("answers 415 for a text file and creates no case", async () => {
    const deps = createPipelineDeps(env.cfg());
    try {
      const text = { bytes: Buffer.from("to nie jest obraz"), name: "a.txt", type: "text/plain" };
      const form = await parseCaseForm(makeForm(validFields(), text), BUSINESS_DATE, deps.reader);
      expect(form.ok).toBe(true);
      if (!form.ok) return;
      const r = await createCaseWithPhoto(deps, form.values, form.photoBytes);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.status).toBe(415);
        expect(r.body.error.code).toBe("PHOTO_UNSUPPORTED_FORMAT");
      }
      expect(deps.reader.prepare("SELECT COUNT(*) AS n FROM cases").get()).toEqual({ n: 0 });
    } finally {
      deps.repo.close();
      deps.reader.close();
    }
  });

  it("creates the case, the stored photo and a running initial assessment", async () => {
    const deps = createPipelineDeps(env.cfg());
    try {
      const form = await parseCaseForm(makeForm(validFields()), BUSINESS_DATE, deps.reader);
      if (!form.ok) throw new Error("form");
      const r = await createCaseWithPhoto(deps, form.values, form.photoBytes);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const d = getCaseDetail(deps.reader, r.caseId)!;
      expect(d.case.status).toBe("analysing");
      expect(d.case.businessDate).toBe(BUSINESS_DATE);
      expect(d.case.productId).toBe(1);
      expect(d.case.purchaseDateEffective).toBe("2025-11-22");
      expect(d.photos).toHaveLength(1);
      expect(d.assessments[0]).toMatchObject({
        id: r.assessmentId,
        trigger: "initial",
        status: "running",
        photoId: d.photos[0]!.id,
      });
    } finally {
      deps.repo.close();
      deps.reader.close();
    }
  });
});
