-- Analytics chat history and SQL guard audit log (ADR-003 section 4, D-303, D-304).
CREATE TABLE analytics_messages (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL,
  seq         INTEGER NOT NULL,
  role        TEXT NOT NULL,
  parts_json  TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  UNIQUE (session_id, seq)
);
CREATE INDEX ix_analytics_messages_session_seq ON analytics_messages(session_id, seq);

CREATE TABLE analytics_audit_log (
  id             INTEGER PRIMARY KEY,
  session_id     TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  attempt        INTEGER NOT NULL,
  sql_text       TEXT NOT NULL,
  status         TEXT NOT NULL CHECK (status IN ('ok', 'rejected', 'error', 'timeout')),
  reason_code    TEXT NULL,
  error_message  TEXT NULL,
  row_count      INTEGER NULL,
  truncated      INTEGER NOT NULL DEFAULT 0 CHECK (truncated IN (0, 1)),
  duration_ms    INTEGER NOT NULL
);
CREATE INDEX ix_analytics_audit_session_created ON analytics_audit_log(session_id, created_at);

CREATE INDEX ix_orders_date ON orders(order_date);
