-- Application tables (ADR-003 section 4). Ids are TEXT UUID v7 unless noted; timestamps are ISO-8601 UTC text.
CREATE TABLE cases (
  id                       TEXT PRIMARY KEY,
  created_at               TEXT NOT NULL,
  updated_at               TEXT NOT NULL,
  business_date            TEXT NOT NULL,
  type                     TEXT NOT NULL CHECK (type IN ('complaint', 'return')),
  order_id                 INTEGER NULL REFERENCES orders(id),
  order_verified           INTEGER NOT NULL DEFAULT 0 CHECK (order_verified IN (0, 1)),
  product_id               INTEGER NULL REFERENCES products(id),
  category                 TEXT NOT NULL,
  model_name               TEXT NOT NULL,
  purchase_date_form       TEXT NOT NULL,
  purchase_date_effective  TEXT NOT NULL,
  purchase_date_source     TEXT NOT NULL CHECK (purchase_date_source IN ('order', 'form')),
  reason_category          TEXT NOT NULL,
  description              TEXT NOT NULL,
  status                   TEXT NOT NULL CHECK (status IN ('analysing', 'ready_to_confirm', 'requires_human', 'waiting_for_information', 'analysis_error', 'closed')),
  current_assessment_id    TEXT NULL,
  final_decision           TEXT NULL CHECK (final_decision IN ('accept', 'reject', 'partial_refund')),
  decision_source          TEXT NULL CHECK (decision_source IN ('ai', 'human')),
  override_note            TEXT NULL,
  decided_at               TEXT NULL
);
CREATE INDEX ix_cases_created_at ON cases(created_at);
CREATE INDEX ix_cases_status_type ON cases(status, type);

CREATE TABLE case_photos (
  id               TEXT PRIMARY KEY,
  case_id          TEXT NOT NULL REFERENCES cases(id),
  source           TEXT NOT NULL CHECK (source IN ('form', 'chat')),
  original_path    TEXT NOT NULL,
  model_path       TEXT NOT NULL,
  detected_format  TEXT NOT NULL,
  original_bytes   INTEGER NOT NULL,
  model_bytes      INTEGER NOT NULL,
  width            INTEGER NOT NULL,
  height           INTEGER NOT NULL,
  created_at       TEXT NOT NULL
);
CREATE INDEX ix_case_photos_case ON case_photos(case_id);

CREATE TABLE assessments (
  id                      TEXT PRIMARY KEY,
  case_id                 TEXT NOT NULL REFERENCES cases(id),
  seq                     INTEGER NOT NULL,
  trigger                 TEXT NOT NULL CHECK (trigger IN ('initial', 'retry', 'reassess')),
  status                  TEXT NOT NULL CHECK (status IN ('running', 'done', 'failed')),
  failed_stage            TEXT NULL,
  photo_id                TEXT NULL REFERENCES case_photos(id),
  image_description_json  TEXT NULL,
  dossier_json            TEXT NULL,
  jev_state_json          TEXT NULL,
  jev_response_json       TEXT NULL,
  jev_model_snapshot      TEXT NULL,
  jev_cost                REAL NULL,
  jev_latency_ms          INTEGER NULL,
  routing_status          TEXT NULL,
  routing_reasons_json    TEXT NULL,
  flags_json              TEXT NULL,
  proposal_json           TEXT NULL,
  vision_model            TEXT NULL,
  agent_model             TEXT NULL,
  llm_cost                REAL NULL,
  stage_outputs_json      TEXT NULL,
  added_info_json         TEXT NULL,
  started_at              TEXT NOT NULL,
  completed_at            TEXT NULL,
  UNIQUE (case_id, seq)
);
CREATE INDEX ix_assessments_case ON assessments(case_id);

CREATE TABLE rule_results (
  id             INTEGER PRIMARY KEY,
  assessment_id  TEXT NOT NULL REFERENCES assessments(id),
  rule_code      TEXT NOT NULL,
  result_code    TEXT NOT NULL,
  values_json    TEXT NULL,
  hard_outcome   TEXT NULL
);
CREATE INDEX ix_rule_results_assessment ON rule_results(assessment_id);

CREATE TABLE jev_judgments (
  id             INTEGER PRIMARY KEY,
  assessment_id  TEXT NOT NULL REFERENCES assessments(id),
  question_key   TEXT NOT NULL,
  question_type  TEXT NOT NULL,
  value          TEXT NULL,
  probability    REAL NULL,
  threshold      REAL NULL,
  status         TEXT NOT NULL CHECK (status IN ('confident', 'low_confidence', 'refusal'))
);
CREATE INDEX ix_jev_judgments_assessment ON jev_judgments(assessment_id);

CREATE TABLE decisions (
  id                TEXT PRIMARY KEY,
  case_id           TEXT NOT NULL UNIQUE REFERENCES cases(id),
  assessment_id     TEXT NULL REFERENCES assessments(id),
  action            TEXT NOT NULL CHECK (action IN ('confirm', 'override')),
  proposed_decision TEXT NULL,
  final_decision    TEXT NOT NULL CHECK (final_decision IN ('accept', 'reject', 'partial_refund')),
  decision_source   TEXT NOT NULL CHECK (decision_source IN ('ai', 'human')),
  note              TEXT NULL,
  created_at        TEXT NOT NULL
);
CREATE INDEX ix_decisions_created_at ON decisions(created_at);

CREATE TABLE chat_messages (
  id            TEXT PRIMARY KEY,
  case_id       TEXT NOT NULL REFERENCES cases(id),
  seq           INTEGER NOT NULL,
  role          TEXT NOT NULL,
  parts_json    TEXT NOT NULL,
  metadata_json TEXT NULL,
  created_at    TEXT NOT NULL,
  UNIQUE (case_id, seq)
);
CREATE INDEX ix_chat_messages_case_seq ON chat_messages(case_id, seq);
