import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  CASE_TYPE_LABELS,
  REASON_CATEGORY_LABELS,
} from "@/lib/labels";
import type { CaseType, ReasonCategory } from "@/lib/schemas/enums";
import { getReader } from "@/server/db/connections";
import { getOverrideStats, type OverrideStatsGroup } from "@/server/db/stats-queries";

export const dynamic = "force-dynamic";

function todayAsDate(): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Warsaw",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function isDate(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function labelFor(kind: "type" | "reason" | "plain", key: string): string {
  if (kind === "type") return CASE_TYPE_LABELS[key as CaseType] ?? key;
  if (kind === "reason") return REASON_CATEGORY_LABELS[key as ReasonCategory] ?? key;
  return key;
}

function formatPercentage(value: number): string {
  return `${value.toFixed(1).replace(".", ",")}%`;
}

function SummaryCard({ title, value, suffix = "" }: { title: string; value: number | string; suffix?: string }) {
  return (
    <Card className="rounded-2xl bg-white shadow-[0_4px_20px_rgba(0,0,0,0.06)]">
      <CardHeader>
        <CardTitle className="text-sm font-medium text-[#333333]">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-3xl font-bold text-brand-primary">{value}{suffix}</p>
      </CardContent>
    </Card>
  );
}

function GroupTable({
  title,
  rows,
  kind,
}: {
  title: string;
  rows: OverrideStatsGroup[];
  kind: "type" | "reason" | "plain";
}) {
  return (
    <Card className="rounded-2xl bg-white shadow-[0_4px_20px_rgba(0,0,0,0.06)]">
      <CardHeader>
        <CardTitle className="text-lg font-bold text-brand-primary">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{title}</TableHead>
              <TableHead className="text-right">Zamknięte</TableHead>
              <TableHead className="text-right">Nadpisane</TableHead>
              <TableHead className="text-right">Odsetek</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.key}>
                <TableCell>{labelFor(kind, row.key)}</TableCell>
                <TableCell className="text-right">{row.closedCases}</TableCell>
                <TableCell className="text-right">{row.overridden}</TableCell>
                <TableCell className="text-right">{formatPercentage(row.percentage)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

export default async function OverrideStatsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const today = todayAsDate();
  const defaultFrom = `${today.slice(0, 7)}-01`;
  const requestedFrom = Array.isArray(params.from) ? undefined : params.from;
  const requestedTo = Array.isArray(params.to) ? undefined : params.to;
  const from = isDate(requestedFrom) ? requestedFrom : defaultFrom;
  const to = isDate(requestedTo) ? requestedTo : today;
  const validRange = from <= to;
  const provided = requestedFrom !== undefined || requestedTo !== undefined || params.from !== undefined || params.to !== undefined;
  const rangeInvalid = provided && !(isDate(requestedFrom) && isDate(requestedTo) && validRange);
  const effectiveFrom = validRange ? from : defaultFrom;
  const effectiveTo = validRange ? to : today;
  const stats = getOverrideStats(getReader(), { from: effectiveFrom, to: effectiveTo });

  return (
    <div className="flex flex-col gap-6 rounded-[20px] bg-white p-8 shadow-[0_4px_20px_rgba(0,0,0,0.06)]">
      <h1 className="text-[32px] font-bold text-brand-primary">Statystyki nadpisań</h1>
      <p className="-mt-3 text-sm text-[#333333]">
        Nadpisanie to sprawa, w której decyzja końcowa różni się od propozycji AI. Sprawy bez propozycji AI liczą się jako zamknięte, nie jako nadpisane.
      </p>

      <form method="get" className="flex flex-wrap items-end gap-4 rounded-2xl bg-surface-light p-5">
        <label className="flex flex-col gap-2 text-sm font-medium text-[#333333]">
          Od
          <input
            type="date"
            name="from"
            required
            defaultValue={effectiveFrom}
            className="h-10 rounded-full border border-border bg-white px-4 text-sm font-medium text-[#333333]"
          />
        </label>
        <label className="flex flex-col gap-2 text-sm font-medium text-[#333333]">
          Do
          <input
            type="date"
            name="to"
            required
            defaultValue={effectiveTo}
            className="h-10 rounded-full border border-border bg-white px-4 text-sm font-medium text-[#333333]"
          />
        </label>
        <button
          type="submit"
          className="h-10 rounded-full bg-brand-primary px-8 font-bold text-white shadow-[0_4px_25px_rgba(128,0,0,0.3)]"
        >
          Pokaż
        </button>
      </form>

      {rangeInvalid && (
        <p role="alert" className="rounded-xl bg-surface-light p-4 text-sm font-medium text-brand-primary">
          Nieprawidłowy zakres dat – pokazano bieżący miesiąc
        </p>
      )}

      <section aria-label="Podsumowanie" className="grid gap-4 md:grid-cols-3">
        <SummaryCard title="Zamknięte sprawy" value={stats.totals.closedCases} />
        <SummaryCard title="Nadpisane" value={stats.totals.overridden} />
        <SummaryCard title="Odsetek nadpisań" value={formatPercentage(stats.totals.percentage)} />
      </section>

      {stats.totals.closedCases === 0 && (
        <p className="rounded-xl bg-surface-light p-5 text-center text-[#333333]">
          Brak zamkniętych spraw w wybranym okresie
        </p>
      )}

      <section aria-label="Podział statystyk" className="grid gap-6 xl:grid-cols-2">
        <GroupTable title="Typ sprawy" rows={stats.byType} kind="type" />
        <GroupTable title="Kategoria przyczyny" rows={stats.byReasonCategory} kind="reason" />
        <GroupTable title="Produkt" rows={stats.byProduct} kind="plain" />
        <GroupTable title="Dostawca" rows={stats.bySupplier} kind="plain" />
      </section>
    </div>
  );
}
