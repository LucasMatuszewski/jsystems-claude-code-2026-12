/** snake_case -> camelCase row mapping; `*_json` columns are parsed into the key without the `Json` suffix. */
const toCamel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

export function mapRow<T = Record<string, unknown>>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (k.endsWith("_json")) {
      out[toCamel(k.slice(0, -5))] = v === null || v === undefined ? null : JSON.parse(String(v));
    } else {
      out[toCamel(k)] = v;
    }
  }
  return out as T;
}
