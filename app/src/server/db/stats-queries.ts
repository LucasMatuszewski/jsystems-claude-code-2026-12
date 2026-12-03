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
  AND substr(d.created_at, 1, 10) >= ?
  AND substr(d.created_at, 1, 10) <= ?`;

function percentage(closedCases: number, overridden: number): number {
  return closedCases === 0 ? 0 : Number(((overridden * 100) / closedCases).toFixed(1));
}

function readGroups(db: DatabaseSync, range: OverrideStatsRange, expression: string): OverrideStatsGroup[] {
  const rows = db.prepare(`
    SELECT ${expression} AS key,
           COUNT(*) AS closedCases,
           SUM(CASE WHEN d.action = 'override' THEN 1 ELSE 0 END) AS overridden
    FROM decisions d
    JOIN cases c ON c.id = d.case_id
    LEFT JOIN products p ON p.id = c.product_id
    WHERE ${RANGE_FILTER}
    GROUP BY ${expression}
    ORDER BY closedCases DESC, key COLLATE NOCASE ASC
  `).all(range.from, range.to) as GroupRow[];

  return rows.map((row) => ({
    key: row.key,
    closedCases: row.closedCases,
    overridden: row.overridden,
    percentage: percentage(row.closedCases, row.overridden),
  }));
}

/** Fixed, parameterized decision-statistics queries over closed cases in an inclusive UTC date range. */
export function getOverrideStats(db: DatabaseSync, range: OverrideStatsRange): OverrideStats {
  const total = db.prepare(`
    SELECT COUNT(*) AS closedCases,
           COALESCE(SUM(CASE WHEN d.action = 'override' THEN 1 ELSE 0 END), 0) AS overridden
    FROM decisions d
    JOIN cases c ON c.id = d.case_id
    WHERE ${RANGE_FILTER}
  `).get(range.from, range.to) as CountRow;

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
