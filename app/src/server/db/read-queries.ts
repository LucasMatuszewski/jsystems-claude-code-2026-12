import type { DatabaseSync } from "node:sqlite";
import type { CaseStatus, CaseType, Decision, DecisionSource } from "@/lib/schemas/enums";
import { mapRow } from "./rows";

// Fixed, parameterised queries (ADR-003 section 3.5). The reader connection cannot write.

export const ORDER_ITEMS_SQL = `
  SELECT oi.product_id AS productId, p.name AS name, p.category AS category, p.supplier AS supplier,
         oi.quantity AS quantity, oi.unit_price AS unitPrice
  FROM order_items oi JOIN products p ON p.id = oi.product_id
  WHERE oi.order_id = ?
  ORDER BY oi.id`;

export const CUSTOMER_HISTORY_SQL = `
  SELECT c.id AS complaintId, c.order_id AS orderId, c.created_at AS date, c.product_id AS productId,
         p.name AS productName, c.type AS type, c.reason_category AS reasonCategory,
         c.decision AS historicalDecision
  FROM complaints c
  JOIN orders o ON o.id = c.order_id
  JOIN products p ON p.id = c.product_id
  WHERE o.customer_id = ?
  ORDER BY c.created_at DESC, c.id DESC
  LIMIT ?`;

export type OrderWithItems = {
  id: number;
  customerId: number;
  orderDate: string;
  status: string;
  items: { productId: number; name: string; category: string; supplier: string; quantity: number; unitPrice: number }[];
};

/** Message ids are the table's primary key, so an id stored for any case is taken (PR #2 review). */
export function chatMessageIdTaken(db: DatabaseSync, id: string): boolean {
  return db.prepare("SELECT 1 FROM chat_messages WHERE id = ?").get(id) !== undefined;
}

export function getOrderWithItems(db: DatabaseSync, orderId: number): OrderWithItems | null {
  const order = db.prepare("SELECT id, customer_id, order_date, status FROM orders WHERE id = ?").get(orderId) as
    | { id: number; customer_id: number; order_date: string; status: string }
    | undefined;
  if (!order) return null;
  const items = (db.prepare(ORDER_ITEMS_SQL).all(orderId) as OrderWithItems["items"]).map((i) => ({ ...i }));
  return { id: order.id, customerId: order.customer_id, orderDate: order.order_date, status: order.status, items };
}

export type HistoryItem = {
  complaintId: number;
  orderId: number;
  date: string;
  productId: number;
  productName: string;
  type: string;
  reasonCategory: string;
  historicalDecision: string;
  unreliableReference: true;
};

export function getCustomerHistory(
  db: DatabaseSync,
  customerId: number,
  limit = 20,
): { count: number; items: HistoryItem[] } {
  const { n } = db
    .prepare("SELECT COUNT(*) AS n FROM complaints c JOIN orders o ON o.id = c.order_id WHERE o.customer_id = ?")
    .get(customerId) as { n: number };
  const rows = db.prepare(CUSTOMER_HISTORY_SQL).all(customerId, limit) as Omit<HistoryItem, "unreliableReference">[];
  return { count: n, items: rows.map((r) => ({ ...r, unreliableReference: true as const })) };
}

export type ProductRow = { id: number; name: string; category: string; price: number; supplier: string };

export function getProduct(db: DatabaseSync, id: number): ProductRow | null {
  const row = db.prepare("SELECT id, name, category, price, supplier FROM products WHERE id = ?").get(id) as ProductRow | undefined;
  return row ? { ...row } : null;
}

export function findProductsByName(db: DatabaseSync, name: string): ProductRow[] {
  return (
    db
      .prepare("SELECT id, name, category, price, supplier FROM products WHERE name = ? COLLATE NOCASE ORDER BY id")
      .all(name) as ProductRow[]
  ).map((r) => ({ ...r }));
}

export function listCategories(db: DatabaseSync): string[] {
  return (db.prepare("SELECT DISTINCT category FROM products ORDER BY category").all() as { category: string }[]).map((r) => r.category);
}

export function listReasonCategories(db: DatabaseSync): string[] {
  return (db.prepare("SELECT DISTINCT reason_category AS r FROM complaints ORDER BY r").all() as { r: string }[]).map((x) => x.r);
}

export type CaseListRow = {
  id: string;
  createdAt: string;
  type: CaseType;
  productName: string;
  reasonCategory: string;
  proposedDecision: Decision | null;
  finalDecision: Decision | null;
  decisionSource: DecisionSource | null;
  status: CaseStatus;
};

export function getCaseList(db: DatabaseSync, filters: { status?: CaseStatus; type?: CaseType } = {}): CaseListRow[] {
  const where: string[] = [];
  const params: string[] = [];
  if (filters.status) {
    where.push("c.status = ?");
    params.push(filters.status);
  }
  if (filters.type) {
    where.push("c.type = ?");
    params.push(filters.type);
  }
  const sql = `
    SELECT c.id AS id, c.created_at AS createdAt, c.type AS type,
           COALESCE(p.name, c.model_name) AS productName, c.reason_category AS reasonCategory,
           json_extract(a.proposal_json, '$.decision') AS proposedDecision,
           c.final_decision AS finalDecision, c.decision_source AS decisionSource, c.status AS status
    FROM cases c
    LEFT JOIN products p ON p.id = c.product_id
    LEFT JOIN assessments a ON a.id = c.current_assessment_id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ORDER BY c.created_at DESC, c.id DESC`;
  return (db.prepare(sql).all(...params) as CaseListRow[]).map((r) => ({ ...r }));
}

export type CaseRow = {
  id: string;
  createdAt: string;
  updatedAt: string;
  businessDate: string;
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
  status: CaseStatus;
  currentAssessmentId: string | null;
  finalDecision: Decision | null;
  decisionSource: DecisionSource | null;
  overrideNote: string | null;
  decidedAt: string | null;
};
export type PhotoRow = {
  id: string;
  caseId: string;
  source: "form" | "chat";
  originalPath: string;
  modelPath: string;
  detectedFormat: string;
  originalBytes: number;
  modelBytes: number;
  width: number;
  height: number;
  createdAt: string;
};
export type RuleResultRow = {
  id: number;
  assessmentId: string;
  ruleCode: string;
  resultCode: string;
  values: unknown;
  hardOutcome: string | null;
};
export type JevJudgmentRow = {
  id: number;
  assessmentId: string;
  questionKey: string;
  questionType: string;
  value: string | null;
  probability: number | null;
  threshold: number | null;
  status: "confident" | "low_confidence" | "refusal";
};
/** JSON columns are parsed; keys drop the `Json` suffix (imageDescription, routingReasons, proposal, stageOutputs...). */
export type AssessmentRow = {
  id: string;
  caseId: string;
  seq: number;
  trigger: "initial" | "retry" | "reassess";
  status: "running" | "done" | "failed";
  failedStage: string | null;
  photoId: string | null;
  imageDescription: unknown;
  dossier: unknown;
  jevState: unknown;
  jevResponse: unknown;
  jevModelSnapshot: string | null;
  jevCost: number | null;
  jevLatencyMs: number | null;
  routingStatus: string | null;
  routingReasons: unknown;
  flags: unknown;
  proposal: unknown;
  visionModel: string | null;
  agentModel: string | null;
  llmCost: number | null;
  stageOutputs: unknown;
  addedInfo: unknown;
  startedAt: string;
  completedAt: string | null;
};
export type DecisionRow = {
  id: string;
  caseId: string;
  assessmentId: string | null;
  action: "confirm" | "override";
  proposedDecision: Decision | null;
  finalDecision: Decision;
  decisionSource: DecisionSource;
  note: string | null;
  createdAt: string;
};
export type MessageRow = { id: string; role: string; parts: unknown; metadata: unknown };
export type CaseDetail = {
  case: CaseRow;
  photos: PhotoRow[];
  assessments: (AssessmentRow & { ruleResults: RuleResultRow[]; jevJudgments: JevJudgmentRow[] })[];
  decision: DecisionRow | null;
  messages: MessageRow[];
};

export function getCaseDetail(db: DatabaseSync, caseId: string): CaseDetail | null {
  const raw = db.prepare("SELECT * FROM cases WHERE id = ?").get(caseId) as Record<string, unknown> | undefined;
  if (!raw) return null;
  const caseRow = mapRow<CaseRow>(raw);
  caseRow.orderVerified = Boolean(raw.order_verified);
  const photos = (db.prepare("SELECT * FROM case_photos WHERE case_id = ? ORDER BY created_at, id").all(caseId) as Record<string, unknown>[]).map((r) => mapRow<PhotoRow>(r));
  const ruleStmt = db.prepare("SELECT * FROM rule_results WHERE assessment_id = ? ORDER BY id");
  const jevStmt = db.prepare("SELECT * FROM jev_judgments WHERE assessment_id = ? ORDER BY id");
  const assessments = (db.prepare("SELECT * FROM assessments WHERE case_id = ? ORDER BY seq").all(caseId) as Record<string, unknown>[]).map((r) => {
    const a = mapRow<AssessmentRow>(r);
    return {
      ...a,
      ruleResults: (ruleStmt.all(a.id) as Record<string, unknown>[]).map((x) => mapRow<RuleResultRow>(x)),
      jevJudgments: (jevStmt.all(a.id) as Record<string, unknown>[]).map((x) => mapRow<JevJudgmentRow>(x)),
    };
  });
  const decRaw = db.prepare("SELECT * FROM decisions WHERE case_id = ?").get(caseId) as Record<string, unknown> | undefined;
  const messages = (db.prepare("SELECT id, role, parts_json, metadata_json FROM chat_messages WHERE case_id = ? ORDER BY seq").all(caseId) as Record<string, unknown>[]).map((r) => mapRow<MessageRow>(r));
  return { case: caseRow, photos, assessments, decision: decRaw ? mapRow<DecisionRow>(decRaw) : null, messages };
}
