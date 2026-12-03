import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import path from "node:path";
import type { CaseStatus, CaseType, Decision, PipelineStage } from "@/lib/schemas/enums";
import { dbConfig, openWriter } from "./connections";
import { uuidv7 } from "./ids";
import type { CaseRow } from "./read-queries";
import { mapRow } from "./rows";

/** The only module that opens the writer connection (ADR-003 D-302, TAC-05). */

export type RepositoryErrorCode = "CASE_NOT_FOUND" | "CASE_CLOSED" | "CASE_ANALYSING" | "NOT_CONFIRMABLE" | "NOTE_TOO_SHORT";

export class RepositoryError extends Error {
  constructor(
    public readonly code: RepositoryErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "RepositoryError";
  }
}

export type CreateCaseInput = {
  type: CaseType;
  orderId: number | null;
  orderVerified: boolean;
  productId: number | null;
  category: string;
  modelName: string;
  purchaseDateForm: string;
  purchaseDateEffective: string;
  purchaseDateSource: "order" | "form";
  reasonCategory: string;
  description: string;
  businessDate: string;
};

export type CaseFactsPatch = Partial<{
  purchaseDateEffective: string;
  purchaseDateSource: "order" | "form";
  productId: number | null;
  orderVerified: boolean;
}>;

export type PhotoInput = {
  id: string;
  source: "form" | "chat";
  originalPath: string;
  modelPath: string;
  detectedFormat: string;
  originalBytes: number;
  modelBytes: number;
  width: number;
  height: number;
};

type Json = Record<string, unknown>;

/** Per-stage persisted outputs. Blobs stay permissive; the typed fields fill dedicated columns. */
export type StageOutputs = {
  image: { description: unknown; visionModel: string };
  rules: { results: { ruleCode: string; resultCode: string; values?: unknown; hardOutcome?: string | null }[] };
  jev: {
    state: unknown;
    response: unknown;
    modelSnapshot: string | null;
    cost: number | null;
    latencyMs: number | null;
    judgments: {
      questionKey: string;
      questionType: string;
      value: string | null;
      probability: number | null;
      threshold: number | null;
      status: "confident" | "low_confidence" | "refusal";
    }[];
  };
  agent: { proposal: Json; model: string; cost: number; dossier: unknown };
};

export type FinishInput = {
  routingStatus: Extract<CaseStatus, "ready_to_confirm" | "requires_human" | "waiting_for_information">;
  routingReasons: unknown[];
  flags: unknown[];
};

export type UIMessageLike = { id: string; role: string; parts: unknown[]; metadata?: unknown };

export type AnalyticsAuditInput = {
  sessionId: string;
  attempt: number;
  sqlText: string;
  status: "ok" | "rejected" | "error" | "timeout";
  reasonCode: string | null;
  errorMessage: string | null;
  rowCount: number | null;
  truncated: boolean;
  durationMs: number;
};

export type AnalyticsAuditRow = AnalyticsAuditInput & { id: number; createdAt: string };

export type DecideAction = { action: "confirm" } | { action: "override"; decision: Decision; note: string };

export type CaseRepository = ReturnType<typeof createCaseRepository>;

const now = () => new Date().toISOString();
const j = (v: unknown): string | null => (v === undefined || v === null ? null : JSON.stringify(v));

export function createCaseRepository(dbPath: string) {
  const db: DatabaseSync = openWriter(dbPath);

  function tx<T>(fn: () => T): T {
    db.exec("BEGIN IMMEDIATE");
    try {
      const out = fn();
      db.exec("COMMIT");
      return out;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }

  const touch = (caseId: string) => db.prepare("UPDATE cases SET updated_at = ? WHERE id = ?").run(now(), caseId);

  function getCaseRow(caseId: string): CaseRow | null {
    const raw = db.prepare("SELECT * FROM cases WHERE id = ?").get(caseId) as Record<string, unknown> | undefined;
    if (!raw) return null;
    const row = mapRow<CaseRow>(raw);
    row.orderVerified = Boolean(raw.order_verified);
    return row;
  }

  function caseIdOfAssessment(assessmentId: string): string {
    const r = db.prepare("SELECT case_id FROM assessments WHERE id = ?").get(assessmentId) as { case_id: string } | undefined;
    if (!r) throw new Error(`Nie znaleziono oceny ${assessmentId}`);
    return r.case_id;
  }

  function upsertMessages(caseId: string, messages: UIMessageLike[]) {
    tx(() => {
      const existing = db.prepare("SELECT seq FROM chat_messages WHERE id = ? AND case_id = ?");
      const nextSeq = db.prepare("SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM chat_messages WHERE case_id = ?");
      const insert = db.prepare(
        "INSERT INTO chat_messages (id, case_id, seq, role, parts_json, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      );
      const update = db.prepare("UPDATE chat_messages SET role = ?, parts_json = ?, metadata_json = ? WHERE id = ? AND case_id = ?");
      for (const m of messages) {
        if (existing.get(m.id, caseId)) {
          update.run(m.role, JSON.stringify(m.parts), j(m.metadata), m.id, caseId);
        } else {
          const { n } = nextSeq.get(caseId) as { n: number };
          insert.run(m.id, caseId, n, m.role, JSON.stringify(m.parts), j(m.metadata), now());
        }
      }
    });
  }

  return {
    createCase(input: CreateCaseInput): string {
      const id = uuidv7();
      const ts = now();
      db.prepare(
        `INSERT INTO cases (id, created_at, updated_at, business_date, type, order_id, order_verified, product_id, category, model_name,
           purchase_date_form, purchase_date_effective, purchase_date_source, reason_category, description, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'analysing')`,
      ).run(
        id, ts, ts, input.businessDate, input.type, input.orderId, input.orderVerified ? 1 : 0, input.productId,
        input.category, input.modelName, input.purchaseDateForm, input.purchaseDateEffective, input.purchaseDateSource,
        input.reasonCategory, input.description,
      );
      return id;
    },

    updateCaseFacts(caseId: string, patch: CaseFactsPatch): void {
      const cols: Record<keyof CaseFactsPatch, string> = {
        purchaseDateEffective: "purchase_date_effective",
        purchaseDateSource: "purchase_date_source",
        productId: "product_id",
        orderVerified: "order_verified",
      };
      const sets: string[] = [];
      const values: SQLInputValue[] = [];
      for (const key of Object.keys(cols) as (keyof CaseFactsPatch)[]) {
        if (patch[key] === undefined) continue;
        sets.push(`${cols[key]} = ?`);
        const v = patch[key];
        values.push(typeof v === "boolean" ? (v ? 1 : 0) : (v as SQLInputValue));
      }
      if (!sets.length) return;
      db.prepare(`UPDATE cases SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`).run(...values, now(), caseId);
    },

    addPhoto(caseId: string, p: PhotoInput): void {
      db.prepare(
        `INSERT INTO case_photos (id, case_id, source, original_path, model_path, detected_format, original_bytes, model_bytes, width, height, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(p.id, caseId, p.source, p.originalPath, p.modelPath, p.detectedFormat, p.originalBytes, p.modelBytes, p.width, p.height, now());
    },

    startAssessment(
      caseId: string,
      input: { trigger: "initial" | "retry" | "reassess"; photoId: string | null; addedInfo?: unknown },
    ): { assessmentId: string; seq: number } {
      return tx(() => {
        const { n } = db.prepare("SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM assessments WHERE case_id = ?").get(caseId) as { n: number };
        const assessmentId = uuidv7();
        const ts = now();
        db.prepare(
          "INSERT INTO assessments (id, case_id, seq, trigger, status, photo_id, added_info_json, started_at) VALUES (?, ?, ?, ?, 'running', ?, ?, ?)",
        ).run(assessmentId, caseId, n, input.trigger, input.photoId, j(input.addedInfo), ts);
        db.prepare("UPDATE cases SET current_assessment_id = ?, status = 'analysing', updated_at = ? WHERE id = ?").run(assessmentId, ts, caseId);
        return { assessmentId, seq: n };
      });
    },

    saveStage<S extends PipelineStage>(assessmentId: string, stage: S, output: StageOutputs[S]): void {
      tx(() => {
        const row = db.prepare("SELECT case_id, stage_outputs_json FROM assessments WHERE id = ?").get(assessmentId) as
          | { case_id: string; stage_outputs_json: string | null }
          | undefined;
        if (!row) throw new Error(`Nie znaleziono oceny ${assessmentId}`);
        const merged = { ...(row.stage_outputs_json ? (JSON.parse(row.stage_outputs_json) as Json) : {}), [stage]: output };
        db.prepare("UPDATE assessments SET stage_outputs_json = ? WHERE id = ?").run(JSON.stringify(merged), assessmentId);

        if (stage === "image") {
          const o = output as StageOutputs["image"];
          db.prepare("UPDATE assessments SET image_description_json = ?, vision_model = ? WHERE id = ?").run(j(o.description), o.visionModel, assessmentId);
        } else if (stage === "rules") {
          const o = output as StageOutputs["rules"];
          db.prepare("DELETE FROM rule_results WHERE assessment_id = ?").run(assessmentId);
          const ins = db.prepare("INSERT INTO rule_results (assessment_id, rule_code, result_code, values_json, hard_outcome) VALUES (?, ?, ?, ?, ?)");
          for (const r of o.results) ins.run(assessmentId, r.ruleCode, r.resultCode, j(r.values), r.hardOutcome ?? null);
        } else if (stage === "jev") {
          const o = output as StageOutputs["jev"];
          db.prepare(
            "UPDATE assessments SET jev_state_json = ?, jev_response_json = ?, jev_model_snapshot = ?, jev_cost = ?, jev_latency_ms = ? WHERE id = ?",
          ).run(j(o.state), j(o.response), o.modelSnapshot, o.cost, o.latencyMs, assessmentId);
          db.prepare("DELETE FROM jev_judgments WHERE assessment_id = ?").run(assessmentId);
          const ins = db.prepare(
            "INSERT INTO jev_judgments (assessment_id, question_key, question_type, value, probability, threshold, status) VALUES (?, ?, ?, ?, ?, ?, ?)",
          );
          for (const q of o.judgments) ins.run(assessmentId, q.questionKey, q.questionType, q.value, q.probability, q.threshold, q.status);
        } else {
          const o = output as StageOutputs["agent"];
          db.prepare(
            "UPDATE assessments SET proposal_json = ?, agent_model = ?, llm_cost = COALESCE(llm_cost, 0) + ?, dossier_json = ? WHERE id = ?",
          ).run(j(o.proposal), o.model, o.cost, j(o.dossier), assessmentId);
        }
        touch(row.case_id);
      });
    },

    finishAssessment(assessmentId: string, input: FinishInput): void {
      tx(() => {
        const caseId = caseIdOfAssessment(assessmentId);
        const ts = now();
        db.prepare(
          "UPDATE assessments SET status = 'done', routing_status = ?, routing_reasons_json = ?, flags_json = ?, completed_at = ? WHERE id = ?",
        ).run(input.routingStatus, JSON.stringify(input.routingReasons), JSON.stringify(input.flags), ts, assessmentId);
        db.prepare("UPDATE cases SET status = ?, updated_at = ? WHERE id = ? AND status != 'closed'").run(input.routingStatus, ts, caseId);
      });
    },

    failAssessment(assessmentId: string, stage: PipelineStage, error: { code: string; message: string }): void {
      tx(() => {
        const caseId = caseIdOfAssessment(assessmentId);
        const ts = now();
        const cur = db.prepare("SELECT stage_outputs_json FROM assessments WHERE id = ?").get(assessmentId) as { stage_outputs_json: string | null };
        const merged = { ...(cur.stage_outputs_json ? (JSON.parse(cur.stage_outputs_json) as Json) : {}), error: { stage, ...error } };
        db.prepare("UPDATE assessments SET status = 'failed', failed_stage = ?, stage_outputs_json = ?, completed_at = ? WHERE id = ?").run(
          stage, JSON.stringify(merged), ts, assessmentId,
        );
        db.prepare("UPDATE cases SET status = 'analysis_error', updated_at = ? WHERE id = ? AND status != 'closed'").run(ts, caseId);
      });
    },

    /** Reopens a failed assessment in place for a retry (ADR-000 D-02): earlier stage outputs stay, the error is dropped. */
    resumeAssessment(assessmentId: string): void {
      tx(() => {
        const cur = db.prepare("SELECT case_id, status, stage_outputs_json FROM assessments WHERE id = ?").get(assessmentId) as
          | { case_id: string; status: string; stage_outputs_json: string | null }
          | undefined;
        if (!cur) throw new Error(`Nie znaleziono oceny ${assessmentId}`);
        if (cur.status !== "failed" && cur.status !== "running") throw new Error(`Ocena ${assessmentId} nie jest przerwana`);
        const outputs = cur.stage_outputs_json ? (JSON.parse(cur.stage_outputs_json) as Json) : {};
        delete outputs.error;
        const ts = now();
        db.prepare(
          "UPDATE assessments SET status = 'running', failed_stage = NULL, completed_at = NULL, stage_outputs_json = ? WHERE id = ?",
        ).run(JSON.stringify(outputs), assessmentId);
        db.prepare("UPDATE cases SET status = 'analysing', current_assessment_id = ?, updated_at = ? WHERE id = ?").run(assessmentId, ts, cur.case_id);
      });
    },

    appendMessages(caseId: string, messages: UIMessageLike[]): void {
      upsertMessages(caseId, messages);
    },

    saveMessages(caseId: string, messages: UIMessageLike[]): void {
      upsertMessages(caseId, messages);
    },

    decide(caseId: string, action: DecideAction): CaseRow {
      return tx(() => {
        const c = getCaseRow(caseId);
        if (!c) throw new RepositoryError("CASE_NOT_FOUND", "Nie znaleziono zgłoszenia");
        if (c.status === "closed") throw new RepositoryError("CASE_CLOSED", "Zgłoszenie jest już zamknięte");
        if (c.status === "analysing") throw new RepositoryError("CASE_ANALYSING", "Trwa analiza sprawy");

        const a = c.currentAssessmentId
          ? (db.prepare("SELECT id, proposal_json FROM assessments WHERE id = ?").get(c.currentAssessmentId) as
              | { id: string; proposal_json: string | null }
              | undefined)
          : undefined;
        const proposed = a?.proposal_json ? ((JSON.parse(a.proposal_json) as { decision?: Decision }).decision ?? null) : null;

        let finalDecision: Decision;
        let source: "ai" | "human";
        let note: string | null = null;
        if (action.action === "confirm") {
          if (c.status !== "ready_to_confirm" || !proposed) {
            throw new RepositoryError("NOT_CONFIRMABLE", "Tej propozycji nie można potwierdzić");
          }
          finalDecision = proposed;
          source = "ai";
        } else {
          note = action.note.trim();
          if (note.length < 10) throw new RepositoryError("NOTE_TOO_SHORT", "Notatka musi mieć co najmniej 10 znaków");
          finalDecision = action.decision;
          source = "human";
        }

        const ts = now();
        db.prepare(
          `INSERT INTO decisions (id, case_id, assessment_id, action, proposed_decision, final_decision, decision_source, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(uuidv7(), caseId, a?.id ?? null, action.action, proposed, finalDecision, source, note, ts);
        db.prepare(
          "UPDATE cases SET final_decision = ?, decision_source = ?, override_note = ?, decided_at = ?, status = 'closed', updated_at = ? WHERE id = ?",
        ).run(finalDecision, source, note, ts, ts, caseId);
        return getCaseRow(caseId)!;
      });
    },

    appendAnalyticsAudit(row: AnalyticsAuditInput): void {
      db.prepare(
        `INSERT INTO analytics_audit_log (session_id, created_at, attempt, sql_text, status, reason_code, error_message, row_count, truncated, duration_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        row.sessionId, now(), row.attempt, row.sqlText, row.status, row.reasonCode, row.errorMessage, row.rowCount,
        row.truncated ? 1 : 0, row.durationMs,
      );
    },

    getAnalyticsAudit(sessionId: string): AnalyticsAuditRow[] {
      const rows = db.prepare("SELECT * FROM analytics_audit_log WHERE session_id = ? ORDER BY id").all(sessionId) as Record<string, unknown>[];
      return rows.map((r) => ({
        id: r.id as number,
        sessionId: r.session_id as string,
        createdAt: r.created_at as string,
        attempt: r.attempt as number,
        sqlText: r.sql_text as string,
        status: r.status as AnalyticsAuditInput["status"],
        reasonCode: r.reason_code as string | null,
        errorMessage: r.error_message as string | null,
        rowCount: r.row_count as number | null,
        truncated: r.truncated === 1,
        durationMs: r.duration_ms as number,
      }));
    },

    /** Upserts analytics chat messages by id; new ones get the next seq of the session. */
    appendAnalyticsMessages(sessionId: string, messages: UIMessageLike[]): void {
      tx(() => {
        const existing = db.prepare("SELECT seq FROM analytics_messages WHERE id = ? AND session_id = ?");
        const nextSeq = db.prepare("SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM analytics_messages WHERE session_id = ?");
        const insert = db.prepare("INSERT INTO analytics_messages (id, session_id, seq, role, parts_json, created_at) VALUES (?, ?, ?, ?, ?, ?)");
        const update = db.prepare("UPDATE analytics_messages SET role = ?, parts_json = ? WHERE id = ? AND session_id = ?");
        for (const m of messages) {
          if (existing.get(m.id, sessionId)) {
            update.run(m.role, JSON.stringify(m.parts), m.id, sessionId);
          } else {
            const { n } = nextSeq.get(sessionId) as { n: number };
            insert.run(m.id, sessionId, n, m.role, JSON.stringify(m.parts), now());
          }
        }
      });
    },

    close(): void {
      db.close();
    },
  };
}

let repo: CaseRepository | undefined;
/** Memoised repository on the configured database. */
export function getCaseRepository(): CaseRepository {
  repo ??= createCaseRepository(path.resolve(dbConfig().databasePath));
  return repo;
}
