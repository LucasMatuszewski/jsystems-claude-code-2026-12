/**
 * Self-contained program for `spawn(process.execPath, ["-e", WORKER_SOURCE])`; input arrives over IPC, the reply goes back over IPC.
 *
 * Why a child process: node:sqlite cannot interrupt a running step, and terminating a worker thread does not stop a native
 * call, so only killing a process reliably ends a runaway query. Why inline: the program must run unchanged under Vitest
 * (TypeScript sources) and in the Next.js production build (no stable file path). The price is a copy of
 * `readOnlyAuthorizer` from `db/connections.ts`; a unit test compares both for every action code.
 */
export const WORKER_SOURCE = String.raw`
const { DatabaseSync, constants } = require("node:sqlite");

const DENIED_FUNCTIONS = new Set(["load_extension", "readfile", "writefile", "edit", "fts3_tokenizer"]);

const readOnlyAuthorizer = (actionCode, _p1, p2) => {
  switch (actionCode) {
    case constants.SQLITE_SELECT:
    case constants.SQLITE_READ:
    case constants.SQLITE_RECURSIVE:
      return constants.SQLITE_OK;
    case constants.SQLITE_FUNCTION:
      return p2 && DENIED_FUNCTIONS.has(p2.toLowerCase()) ? constants.SQLITE_DENY : constants.SQLITE_OK;
    default:
      return constants.SQLITE_DENY;
  }
};

const MAX_CELL_CHARS = 2000;

// Approximate serialized size of one row (JSON length); BigInt is not JSON-serializable, so it is measured as text.
const rowBytes = (row) => JSON.stringify(row, (_k, v) => (typeof v === "bigint" ? v.toString() : v)).length;

const normalise = (s) => s.trim().replace(/;\s*$/, "").trim();

function run({ dbPath, sql, rowLimit, maxBytes }) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    db.exec("PRAGMA query_only = ON");
    db.setAuthorizer(readOnlyAuthorizer);
    // Check 4 and 5: prepare the raw statement (authorizer runs here).
    const raw = db.prepare(sql);
    if (normalise(raw.sourceSQL).length < normalise(sql).length) {
      return { ok: false, code: "MULTIPLE_STATEMENTS", message: "Dozwolone jest tylko jedno zapytanie" };
    }
    // Check 6: row limit. Newlines keep a trailing line comment from swallowing the closing parenthesis.
    const wrapped = db.prepare("SELECT * FROM (\n" + sql + "\n) LIMIT " + (rowLimit + 1));
    const columns = wrapped.columns().map((c) => c.name);
    const rows = [];
    let bytes = 0;
    let reason; // "rows" | "bytes" | "cell"; the hard limits win over the cosmetic cell cut
    for (const row of wrapped.iterate()) {
      if (rows.length >= rowLimit) {
        reason = "rows";
        break;
      }
      for (const key of Object.keys(row)) {
        if (typeof row[key] === "string" && row[key].length > MAX_CELL_CHARS) {
          row[key] = row[key].slice(0, MAX_CELL_CHARS) + "…";
          reason ??= "cell";
        }
      }
      bytes += rowBytes(row);
      if (bytes > maxBytes) {
        reason = "bytes";
        break;
      }
      rows.push(row);
    }
    return { ok: true, columns, rows, truncated: reason !== undefined, ...(reason ? { truncatedReason: reason } : {}) };
  } catch (err) {
    const denied = err && (err.errcode === 23 || /not authorized/i.test(String(err.message)));
    return { ok: false, code: denied ? "AUTHORIZER_DENIED" : "SQL_ERROR", message: String(err && err.message ? err.message : err) };
  } finally {
    db.close();
  }
}

process.once("message", (data) => {
  process.send(run(data), () => process.exit(0));
});
`;
