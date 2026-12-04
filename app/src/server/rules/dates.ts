// Pure calendar-date helpers on ISO "YYYY-MM-DD" strings (UTC-midnight arithmetic, no local time).

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

function parse(s: string): number {
  // Callers pass validated ISO dates; an invalid one yields NaN and fails loudly downstream.
  return Date.parse(`${s}T00:00:00Z`);
}

function format(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function isIsoDate(s: string): boolean {
  const m = ISO_RE.exec(s);
  if (!m) return false;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return format(ms) === s;
}

/** `to - from` in whole days. */
export function daysBetween(from: string, to: string): number {
  return Math.round((parse(to) - parse(from)) / MS_PER_DAY);
}

export function addDays(d: string, n: number): string {
  return format(parse(d) + n * MS_PER_DAY);
}

/** Adds calendar months; the day is clamped to the end of the target month. */
export function addMonthsClamped(d: string, n: number): string {
  const start = new Date(parse(d));
  const day = start.getUTCDate();
  const target = start.getUTCFullYear() * 12 + start.getUTCMonth() + n;
  const year = Math.floor(target / 12);
  const month = target - year * 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return format(Date.UTC(year, month, Math.min(day, lastDay)));
}

export function compareIso(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
