export type SqlTable = { columns: string[]; rows: Record<string, unknown>[]; truncated: boolean };
export type PickedResult = {
  table: SqlTable | null;
  sql: string | null;
  failures: string[];
  limitReached: boolean;
  failed: boolean;
};

type RawPart = { type: string; state?: string; input?: unknown; output?: unknown; errorText?: string };

const RETRY_LABEL = "Poprawiono zapytanie";

/** Reduces the parts of one assistant message to what the UI shows: last ok table + SQL, compact failure lines. */
export function pickResult(parts: readonly unknown[]): PickedResult {
  let table: SqlTable | null = null;
  let sql: string | null = null;
  let limitReached = false;
  const failureTexts: string[] = [];

  for (const raw of parts) {
    const part = raw as RawPart;
    if (part.type !== "tool-runSql") continue;
    if (part.state === "output-error") {
      failureTexts.push(part.errorText ?? "Błąd zapytania");
      continue;
    }
    if (part.state !== "output-available") continue;
    const out = (part.output ?? {}) as Partial<SqlTable> & { status?: string; error?: string; reasonCode?: string };
    if (out.status === "ok") {
      table = { columns: out.columns ?? [], rows: out.rows ?? [], truncated: Boolean(out.truncated) };
      sql = ((part.input ?? {}) as { sql?: string }).sql ?? null;
    } else {
      if (out.status === "limit") limitReached = true;
      failureTexts.push(out.error ?? out.reasonCode ?? out.status ?? "Błąd zapytania");
    }
  }

  const failures = table ? failureTexts.map(() => RETRY_LABEL) : failureTexts;
  return { table, sql, failures, limitReached, failed: table === null && failureTexts.length > 0 };
}

export function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "number") return value.toLocaleString("pl-PL");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
