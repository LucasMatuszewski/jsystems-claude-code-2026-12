/** Pure static checks 1-3 of the SQL guard (ADR-003 section 3.4). No database, no I/O. */

export const MAX_SQL_LENGTH = 5000;

export type StaticRejectionCode = "EMPTY" | "TOO_LONG" | "MULTIPLE_STATEMENTS" | "NOT_SELECT";

export type StaticCheckResult =
  | { ok: true; /** The statement without surrounding whitespace and the single trailing semicolon. */ sql: string }
  | { ok: false; reasonCode: StaticRejectionCode; message: string };

const reject = (reasonCode: StaticRejectionCode, message: string): StaticCheckResult => ({ ok: false, reasonCode, message });

export function checkStatic(input: string): StaticCheckResult {
  if (/^[\s;]*$/.test(input)) return reject("EMPTY", "Puste zapytanie SQL");
  if (input.length > MAX_SQL_LENGTH) return reject("TOO_LONG", `Zapytanie SQL jest dłuższe niż ${MAX_SQL_LENGTH} znaków`);

  const semicolons: number[] = [];
  let significantAfterSemicolon = false;
  let keywordStart = -1;
  let i = 0;
  while (i < input.length) {
    const ch = input.charAt(i);
    const next = input.charAt(i + 1);
    if (ch === "-" && next === "-") {
      const eol = input.indexOf("\n", i);
      i = eol === -1 ? input.length : eol + 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = input.indexOf("*/", i + 2);
      i = end === -1 ? input.length : end + 2;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === ";") {
      semicolons.push(i);
      significantAfterSemicolon = false;
      i++;
      continue;
    }
    if (keywordStart === -1) keywordStart = i;
    significantAfterSemicolon = true;
    if (ch === "'" || ch === '"') {
      // A doubled quote inside a literal is an escaped quote: it simply closes and reopens the literal.
      const end = input.indexOf(ch, i + 1);
      i = end === -1 ? input.length : end + 1;
      continue;
    }
    i++;
  }

  if (semicolons.length > 1 || (semicolons.length === 1 && significantAfterSemicolon)) {
    return reject("MULTIPLE_STATEMENTS", "Dozwolone jest tylko jedno zapytanie");
  }
  const keyword = keywordStart === -1 ? "" : (/^[A-Za-z_]+/.exec(input.slice(keywordStart))?.[0] ?? "").toUpperCase();
  if (keyword !== "SELECT" && keyword !== "WITH") return reject("NOT_SELECT", "Dozwolone są tylko zapytania SELECT");

  return { ok: true, sql: (semicolons.length === 1 ? input.slice(0, semicolons[0]) : input).trim() };
}
