import { apiError } from "@/lib/schemas/api-error";
import { getOverrideStats } from "@/server/db/stats-queries";
import type { DatabaseSync } from "node:sqlite";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isCalendarDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function handleOverrideStats(
  db: DatabaseSync,
  searchParams: URLSearchParams,
): { status: number; json: unknown } {
  const from = searchParams.get("from");
  const to = searchParams.get("to");

  if (!from || !to || !isCalendarDate(from) || !isCalendarDate(to) || from > to) {
    return { status: 400, json: apiError("VALIDATION", "Podaj prawidłowy zakres dat") };
  }

  return { status: 200, json: getOverrideStats(db, { from, to }) };
}
