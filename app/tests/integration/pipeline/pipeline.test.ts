import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PipelineEventSchema, type PipelineEvent } from "@/lib/schemas/pipeline-event";
import { getCaseDetail } from "@/server/db/read-queries";
import { createCaseWithPhoto, parseCaseForm } from "@/server/pipeline/create-case";
import { createPipelineDeps, type PipelineDeps } from "@/server/pipeline/deps";
import { handleCreateCase, handleGetCase, handleGetOrder, handleListCases, handlePhoto } from "@/server/pipeline/handlers";
import { prepareAssessment, runPipeline } from "@/server/pipeline/run";
import { modelFetch } from "../../support/recorder";
import { BUSINESS_DATE, makeForm, ORDER_ID, setupEnv, validFields } from "./support";

const capture = process.env.RECORD_MODE === "capture";

let env: ReturnType<typeof setupEnv>;
const opened: PipelineDeps[] = [];

beforeEach(() => {
  env = setupEnv();
});
afterEach(() => {
  for (const d of opened.splice(0)) {
    d.repo.close();
    d.reader.close();
  }
  env.cleanup();
});

function depsFor(fetchImpl: typeof fetch, extra: Record<string, string> = {}): PipelineDeps {
  const d = createPipelineDeps(env.cfg(extra), { fetch: fetchImpl });
  opened.push(d);
  return d;
}

async function newCase(deps: PipelineDeps): Promise<{ caseId: string; assessmentId: string }> {
  const form = await parseCaseForm(makeForm(validFields()), BUSINESS_DATE, deps.reader);
  if (!form.ok) throw new Error(JSON.stringify(form.body));
  const created = await createCaseWithPhoto(deps, form.values, form.photoBytes);
  if (!created.ok) throw new Error(JSON.stringify(created.body));
  return created;
}

const stageEvents = (events: PipelineEvent[]) =>
  events.filter((e): e is Extract<PipelineEvent, { type: "stage" }> => e.type === "stage").map((e) => `${e.stage}:${e.status}`);

const FOUR_STAGES_DONE = [
  "image:running", "image:done", "rules:running", "rules:done", "jev:running", "jev:done", "agent:running", "agent:done",
];
const HUMAN_OR_READY = ["ready_to_confirm", "requires_human", "waiting_for_information"];

async function runInitial(deps: PipelineDeps, mf: { done(): Promise<void> }) {
  const { caseId, assessmentId } = await newCase(deps);
  const events: PipelineEvent[] = [];
  const status = await runPipeline(deps, { caseId, assessmentId, mode: "initial" }, (e) => events.push(e));
  await mf.done();
  return { caseId, assessmentId, events, status };
}

describe("pipeline (recorded)", () => {
  it("pipeline-complaint-happy: four stages, persisted outputs, one proposal message", async () => {
    const mf = modelFetch("pipeline-complaint-happy");
    const deps = depsFor(mf.fetch);
    const { caseId, assessmentId, events, status } = await runInitial(deps, mf);

    expect(stageEvents(events)).toEqual(FOUR_STAGES_DONE);
    expect(events[events.length - 1]).toEqual({ type: "done", caseId, status });
    events.forEach((e) => expect(PipelineEventSchema.safeParse(e).success).toBe(true));
    expect(HUMAN_OR_READY).toContain(status);

    const d = getCaseDetail(deps.reader, caseId)!;
    const a = d.assessments[0]!;
    expect(a.id).toBe(assessmentId);
    expect(a).toMatchObject({ status: "done", failedStage: null, routingStatus: status });
    expect(d.case.status).toBe(status);
    expect(a.ruleResults).toHaveLength(6);
    expect(a.jevJudgments).toHaveLength(5);
    expect(a.imageDescription).not.toBeNull();
    expect(a.proposal).not.toBeNull();
    expect(a.visionModel).toBe(deps.cfg.visionModel);
    expect(a.agentModel).toBe(deps.cfg.agentModel);
    expect(a.jevModelSnapshot).toMatch(/jev/);
    expect(a.jevCost).not.toBeNull();
    expect(a.llmCost).toBeGreaterThan(0);
    expect(a.dossier).not.toBeNull();
    expect(Array.isArray(a.routingReasons)).toBe(true);
    const out = a.stageOutputs as { image: { costUsd: number; latencyMs: number }; agent: { latencyMs: number; calls: number } };
    expect(out.image.costUsd).toBeGreaterThan(0);
    expect(out.agent.calls).toBeGreaterThanOrEqual(1);

    expect(d.messages).toHaveLength(1);
    expect(d.messages[0]).toMatchObject({ role: "assistant", metadata: { kind: "proposal", assessmentId, proposalNumber: 1 } });
    expect(d.messages[0]!.id).toMatch(/^msg_/);
    expect(d.case.purchaseDateEffective).toBe("2025-11-22");
  });

  it("pipeline-jev-failure: Jev error does not stop the pipeline (JEV_UNAVAILABLE)", async () => {
    const mf = modelFetch("pipeline-jev-failure");
    const deps = depsFor(mf.fetch, { JEV_MODEL: "typesafe/does-not-exist" });
    const { caseId, events, status } = await runInitial(deps, mf);

    expect(stageEvents(events)).toContain("jev:failed");
    expect(stageEvents(events)).toContain("agent:done");
    expect(status).toBe("requires_human");
    const a = getCaseDetail(deps.reader, caseId)!.assessments[0]!;
    expect(a.status).toBe("done");
    expect(a.jevJudgments).toHaveLength(0);
    expect((a.routingReasons as { code: string }[]).map((r) => r.code)).toContain("JEV_UNAVAILABLE");
    expect(a.flags as string[]).toContain("JEV_UNAVAILABLE");
    const out = a.stageOutputs as { jev: { error: { code: string } }; agent: unknown };
    expect(out.jev.error.code).toMatch(/^JEV_/);
    expect(out.agent).toBeTruthy();
    expect(a.proposal).not.toBeNull();
  });

  it("pipeline-vision-failure-retry: analysis_error at image, then retry resumes the same assessment", async () => {
    const mf = modelFetch("pipeline-vision-failure-retry");
    const bad = depsFor(mf.fetch, { VISION_MODEL: "openai/does-not-exist" });
    const { caseId, assessmentId } = await newCase(bad);
    const events: PipelineEvent[] = [];
    const first = await runPipeline(bad, { caseId, assessmentId, mode: "initial" }, (e) => events.push(e));

    expect(first).toBe("analysis_error");
    expect(events).toContainEqual({ type: "stage", stage: "image", status: "failed" });
    expect(events.find((e) => e.type === "error")).toMatchObject({ stage: "image", code: "IMAGE_ANALYSIS_FAILED" });
    let d = getCaseDetail(bad.reader, caseId)!;
    expect(d.case.status).toBe("analysis_error");
    expect(d.assessments[0]).toMatchObject({ status: "failed", failedStage: "image" });
    expect(d.assessments[0]!.ruleResults).toHaveLength(0);

    // Retry with the valid vision model; the same recorder scenario continues.
    const good = createPipelineDeps(env.cfg(), { fetch: mf.fetch, repo: bad.repo, reader: bad.reader });
    const prepared = prepareAssessment(good, caseId, "retry");
    expect(prepared).toMatchObject({ ok: true, assessmentId });
    d = getCaseDetail(bad.reader, caseId)!;
    expect(d.case.status).toBe("analysing");
    expect(d.assessments[0]).toMatchObject({ id: assessmentId, status: "running", failedStage: null });
    const events2: PipelineEvent[] = [];
    const status = await runPipeline(good, { caseId, assessmentId, mode: "retry" }, (e) => events2.push(e));
    await mf.done();

    expect(stageEvents(events2)).toEqual(FOUR_STAGES_DONE);
    expect(HUMAN_OR_READY).toContain(status);
    d = getCaseDetail(bad.reader, caseId)!;
    expect(d.assessments).toHaveLength(1);
    expect(d.assessments[0]).toMatchObject({ id: assessmentId, status: "done", visionModel: good.cfg.visionModel });
    expect(d.assessments[0]!.ruleResults).toHaveLength(6);
    expect(d.messages).toHaveLength(1);
  });

  it("pipeline-reassess: a second assessment adds a second proposal and keeps the first (AC-39)", async () => {
    const mf = modelFetch("pipeline-reassess");
    const deps = depsFor(mf.fetch);
    const first = await runInitial0(deps);
    const info = "Dodatkowo: laptop wyłącza się też podczas pracy na zasilaczu.";
    deps.repo.appendMessages(first.caseId, [{ id: "msg_user_1", role: "user", parts: [{ type: "text", text: info }] }]);

    const prepared = prepareAssessment(deps, first.caseId, "reassess");
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(prepared.assessmentId).not.toBe(first.assessmentId);
    const events: PipelineEvent[] = [];
    const status = await runPipeline(deps, { caseId: first.caseId, assessmentId: prepared.assessmentId, mode: "reassess" }, (e) => events.push(e));
    await mf.done();

    expect(stageEvents(events)).toEqual(FOUR_STAGES_DONE);
    const d = getCaseDetail(deps.reader, first.caseId)!;
    expect(d.assessments.map((a) => [a.seq, a.trigger, a.status])).toEqual([[1, "initial", "done"], [2, "reassess", "done"]]);
    expect(d.assessments[1]!.addedInfo).toEqual({ text: info });
    expect(d.case.currentAssessmentId).toBe(prepared.assessmentId);
    expect(d.case.status).toBe(status);
    const proposals = d.messages.filter((m) => (m.metadata as { kind?: string } | null)?.kind === "proposal");
    expect(proposals).toHaveLength(2);
    expect(proposals.map((m) => (m.metadata as { proposalNumber: number }).proposalNumber)).toEqual([1, 2]);
    expect(d.messages.map((m) => m.role)).toEqual(["assistant", "user", "assistant"]);
    const dossier = d.assessments[1]!.dossier as { added_information_untrusted: string | null };
    expect(dossier.added_information_untrusted).toBe(info);
    // PRD 4.5 step 4 / AC-39: the added information is what Jev receives with the description
    const jevState = (d.assessments[1]!.stageOutputs as { jev: { state: { case: { customer_description_untrusted: string } } } }).jev.state;
    expect(jevState.case.customer_description_untrusted).toContain(info);
    expect((d.assessments[0]!.dossier as { added_information_untrusted: string | null }).added_information_untrusted).toBeNull();

    async function runInitial0(dd: PipelineDeps) {
      const { caseId, assessmentId } = await newCase(dd);
      await runPipeline(dd, { caseId, assessmentId, mode: "initial" }, () => undefined);
      return { caseId, assessmentId };
    }
  });
});

describe.skipIf(capture)("pipeline finishing after the case was closed (replay of the happy recording)", () => {
  it("adds no proposal message and does not reopen the case", async () => {
    const mf = modelFetch("pipeline-complaint-happy");
    let closed = false;
    let caseIdForClose = "";
    const closing: typeof fetch = async (input, init) => {
      if (!closed && caseIdForClose) {
        closed = true;
        const raw = new DatabaseSync(env.db.path);
        raw.prepare("UPDATE cases SET status = 'closed' WHERE id = ?").run(caseIdForClose);
        raw.close();
      }
      return mf.fetch(input, init);
    };
    const deps = depsFor(closing);
    const { caseId, assessmentId } = await newCase(deps);
    caseIdForClose = caseId;
    await runPipeline(deps, { caseId, assessmentId, mode: "initial" }, () => undefined);
    await mf.done();

    const d = getCaseDetail(deps.reader, caseId)!;
    expect(closed).toBe(true);
    expect(d.case.status).toBe("closed");
    expect(d.assessments[0]!.status).toBe("done");
    expect(d.messages).toHaveLength(0);
  });
});

describe.skipIf(capture)("routes (in-process, replay of the happy recording)", () => {
  it("POST /api/cases streams NDJSON from case-created to done; GET endpoints read the result", async () => {
    const mf = modelFetch("pipeline-complaint-happy");
    const deps = depsFor(mf.fetch);
    const res = await handleCreateCase(deps, new Request("http://localhost/api/cases", { method: "POST", body: makeForm(validFields()) }));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/x-ndjson; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const lines = (await res.text()).trim().split("\n").map((l) => PipelineEventSchema.parse(JSON.parse(l)));
    await mf.done();
    expect(lines[0]!.type).toBe("case-created");
    expect(lines[lines.length - 1]!.type).toBe("done");
    expect(stageEvents(lines)).toEqual(FOUR_STAGES_DONE);
    const caseId = (lines[0] as { caseId: string }).caseId;

    const got = handleGetCase(deps, caseId);
    expect(got.status).toBe(200);
    const body = (await got.json()) as { case: { id: string }; photos: { id: string; urls: { original: string; model: string } }[]; assessments: unknown[] };
    expect(body.case.id).toBe(caseId);
    expect(body.photos[0]!.urls.model).toBe(`/api/cases/${caseId}/photos/${body.photos[0]!.id}?variant=model`);
    expect(JSON.stringify(body)).not.toContain("originalPath");

    const model = handlePhoto(deps, caseId, body.photos[0]!.id, "model");
    expect(model.status).toBe(200);
    expect(model.headers.get("content-type")).toBe("image/jpeg");
    expect(new Uint8Array(await model.arrayBuffer()).slice(0, 2)).toEqual(new Uint8Array([0xff, 0xd8]));
    const orig = handlePhoto(deps, caseId, body.photos[0]!.id, "original");
    expect(orig.headers.get("content-type")).toBe("image/webp");
    expect(handlePhoto(deps, "00000000-0000-7000-8000-000000000000", body.photos[0]!.id, "model").status).toBe(404);
    expect(handleGetCase(deps, "00000000-0000-7000-8000-000000000000").status).toBe(404);

    const list = await handleListCases(deps, new URL("http://localhost/api/cases?type=complaint")).json();
    expect((list as { cases: { id: string }[] }).cases.map((c) => c.id)).toContain(caseId);
    expect(handleListCases(deps, new URL("http://localhost/api/cases?status=nope")).status).toBe(400);
    expect(handleListCases(deps, new URL("http://localhost/api/cases?type=nope")).status).toBe(400);
  });

  it("POST /api/cases answers 400 with field errors and creates no case", async () => {
    const deps = depsFor(modelFetch("pipeline-complaint-happy").fetch);
    const res = await handleCreateCase(deps, new Request("http://localhost/api/cases", { method: "POST", body: makeForm(validFields({ description: "" })) }));
    expect(res.status).toBe(400);
    const j = (await res.json()) as { error: { code: string; fields: { path: string }[] } };
    expect(j.error.fields.map((f) => f.path)).toContain("description");
    expect(deps.reader.prepare("SELECT COUNT(*) AS n FROM cases").get()).toEqual({ n: 0 });
  });

  it("GET /api/orders/{id}: 200 with items and history, 404 and 400", async () => {
    const deps = depsFor(modelFetch("pipeline-complaint-happy").fetch);
    const ok = handleGetOrder(deps, String(ORDER_ID));
    expect(ok.status).toBe(200);
    const j = (await ok.json()) as {
      order: { id: number; status: string; orderDate: string; customerId: number };
      items: { productId: number; name: string; category: string; quantity: number }[];
      history: { count: number; recent: unknown[] };
    };
    expect(j.order).toEqual({ id: 3586, status: "completed", orderDate: "2025-11-22", customerId: 197 });
    expect(j.items).toEqual([{ productId: 1, name: "Nexon X15", category: "laptop", quantity: 1 }]);
    expect(j.history.recent.length).toBeLessThanOrEqual(5);
    expect(j.history.count).toBeGreaterThanOrEqual(j.history.recent.length);
    const nf = handleGetOrder(deps, "99999999");
    expect(nf.status).toBe(404);
    expect(((await nf.json()) as { error: { code: string } }).error.code).toBe("ORDER_NOT_FOUND");
    for (const bad of ["0", "-1", "abc", "1.5", ""]) expect(handleGetOrder(deps, bad).status).toBe(400);
  });
});
