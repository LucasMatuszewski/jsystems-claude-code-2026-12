import type { DatabaseSync } from "node:sqlite";

export type OverrideStatsRange = { from: string; to: string };

export type OverrideStatsGroup = {
  key: string;
  closedCases: number;
  overridden: number;
  percentage: number;
};

export type OverrideStats = {
  totals: Omit<OverrideStatsGroup, "key">;
  byType: OverrideStatsGroup[];
  byReasonCategory: OverrideStatsGroup[];
  byProduct: OverrideStatsGroup[];
  bySupplier: OverrideStatsGroup[];
};

type CountRow = { closedCases: number; overridden: number };
type GroupRow = CountRow & { key: string };

const RANGE_FILTER = `
  c.status = 'closed'
  AND d.created_at >= ?
  AND d.created_at < ?`;

// "Overridden" means the final decision differs from the AI proposal (PRD 4.12, AC-54), not merely action = 'override'.
// Closed cases without an AI proposal count as closed but are never overridden.
const OVERRIDDEN = "CASE WHEN d.proposed_decision IS NOT NULL AND d.final_decision <> d.proposed_decision THEN 1 ELSE 0 END";

const WARSAW = "Europe/Warsaw";

/** Offset of Europe/Warsaw from UTC at the given instant, in ms. */
function warsawOffsetMs(instantMs: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: WARSAW,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(instantMs));
  const n = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")) - Math.floor(instantMs / 1000) * 1000;
}

/** UTC instant (ISO, ms, Z) at which the Warsaw calendar day `date` (YYYY-MM-DD) starts; handles DST. */
export function warsawDayStartUtc(date: string): string {
  const localMidnightAsUtc = Date.parse(`${date}T00:00:00.000Z`);
  let instant = localMidnightAsUtc - warsawOffsetMs(localMidnightAsUtc);
  instant = localMidnightAsUtc - warsawOffsetMs(instant); // second pass settles days that contain a DST change
  return new Date(instant).toISOString();
}

function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Bind parameters for RANGE_FILTER: [from 00:00 Warsaw, to + 1 day 00:00 Warsaw) as UTC instants. */
const bounds = (range: OverrideStatsRange): [string, string] => [warsawDayStartUtc(range.from), warsawDayStartUtc(nextDay(range.to))];

function percentage(closedCases: number, overridden: number): number {
  return closedCases === 0 ? 0 : Number(((overridden * 100) / closedCases).toFixed(1));
}

function readGroups(db: DatabaseSync, range: OverrideStatsRange, expression: string): OverrideStatsGroup[] {
  const rows = db.prepare(`
    SELECT ${expression} AS key,
           COUNT(*) AS closedCases,
           SUM(${OVERRIDDEN}) AS overridden
    FROM decisions d
    JOIN cases c ON c.id = d.case_id
    LEFT JOIN products p ON p.id = c.product_id
    WHERE ${RANGE_FILTER}
    GROUP BY ${expression}
    ORDER BY closedCases DESC, key COLLATE NOCASE ASC
  `).all(...bounds(range)) as GroupRow[];

  return rows.map((row) => ({
    key: row.key,
    closedCases: row.closedCases,
    overridden: row.overridden,
    percentage: percentage(row.closedCases, row.overridden),
  }));
}

/** Fixed, parameterized decision-statistics queries over closed cases in an inclusive Europe/Warsaw calendar-day range. */
export function getOverrideStats(db: DatabaseSync, range: OverrideStatsRange): OverrideStats {
  const total = db.prepare(`
    SELECT COUNT(*) AS closedCases,
           COALESCE(SUM(${OVERRIDDEN}), 0) AS overridden
    FROM decisions d
    JOIN cases c ON c.id = d.case_id
    WHERE ${RANGE_FILTER}
  `).get(...bounds(range)) as CountRow;

  return {
    totals: {
      closedCases: total.closedCases,
      overridden: total.overridden,
      percentage: percentage(total.closedCases, total.overridden),
    },
    byType: readGroups(db, range, "c.type"),
    byReasonCategory: readGroups(db, range, "c.reason_category"),
    byProduct: readGroups(db, range, "COALESCE(p.name, 'Nieznany produkt')"),
    bySupplier: readGroups(db, range, "COALESCE(p.supplier, 'Nieznany dostawca')"),
  };
}
