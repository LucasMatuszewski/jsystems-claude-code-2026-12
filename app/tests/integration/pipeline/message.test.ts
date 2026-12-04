import { describe, expect, it } from "vitest";
import { PROPOSAL_CLOSING_SENTENCE, type Proposal } from "@/lib/schemas";
import { addedInfoSince, buildProposalMessage, PROPOSAL_CHECK_NOTE } from "@/server/pipeline/run";
import { ndjsonResponse } from "@/server/pipeline/stream";

const proposal: Proposal = {
  decision: "accept",
  routing_suggestion: "ready_to_confirm",
  cited_rules: ["WARRANTY"],
  cited_known_issue: null,
  conflict: { exists: false, description_pl: null },
  missing_information_pl: [],
  message_markdown_pl: `**Decyzja:** accept\n\n${PROPOSAL_CLOSING_SENTENCE}`,
};
const meta = { id: "msg_1", assessmentId: "a1", seq: 2 };

describe("buildProposalMessage", () => {
  it("keeps the proposal text unchanged when the check passed", () => {
    const m = buildProposalMessage(proposal, { ok: true, regenerated: false }, meta);
    expect(m.parts[0].text).toBe(proposal.message_markdown_pl);
    expect(m.metadata).toEqual({ kind: "proposal", assessmentId: "a1", proposalNumber: 2 });
  });

  it("keeps the text when the check passed after regeneration", () => {
    const m = buildProposalMessage(proposal, { ok: true, regenerated: true }, meta);
    expect(m.parts[0].text).toBe(proposal.message_markdown_pl);
  });

  it("appends the system note as a final line when the check still fails after regeneration", () => {
    const m = buildProposalMessage(proposal, { ok: false, regenerated: true }, meta);
    const text = m.parts[0].text;
    expect(text.startsWith(proposal.message_markdown_pl)).toBe(true);
    expect(text).toContain(PROPOSAL_CLOSING_SENTENCE);
    expect(text.endsWith(`\n\n${PROPOSAL_CHECK_NOTE}`)).toBe(true);
    expect(PROPOSAL_CHECK_NOTE).toBe(
      "_Uwaga systemu: propozycja nie przeszła automatycznej kontroli spójności – wymaga decyzji człowieka._",
    );
  });
});

describe("addedInfoSince", () => {
  const user = (id: string, text: string) => ({ id, role: "user", parts: [{ type: "text", text }], metadata: null });
  const proposalMsg = (id: string) => ({ id, role: "assistant", parts: [{ type: "text", text: "p" }], metadata: { kind: "proposal" } });
  it("joins user texts after the last proposal and ignores assistant chat replies", () => {
    const msgs = [user("u0", "stare"), proposalMsg("p1"), user("u1", "pierwsze"), { id: "c", role: "assistant", parts: [{ type: "text", text: "odp" }], metadata: null }, user("u2", "drugie")];
    expect(addedInfoSince(msgs)).toBe("pierwsze\ndrugie");
  });
  it("returns null when nothing was added", () => {
    expect(addedInfoSince([user("u0", "stare"), proposalMsg("p1")])).toBeNull();
  });
});

describe("ndjsonResponse", () => {
  it("lets the pipeline finish after the client disconnects (emit becomes a no-op)", async () => {
    let finished = false;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const res = ndjsonResponse(async (emit) => {
      emit({ type: "case-created", caseId: "c1" });
      await gate;
      emit({ type: "done", caseId: "c1", status: "requires_human" }); // must not throw
      finished = true;
    });
    const reader = res.body!.getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toBe('{"type":"case-created","caseId":"c1"}\n');
    await reader.cancel();
    release();
    await new Promise((r) => setTimeout(r, 20));
    expect(finished).toBe(true);
  });
});
