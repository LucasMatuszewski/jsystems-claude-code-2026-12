import type { Route } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/cases/status-badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CASE_TYPE_LABELS, DECISION_LABELS, DECISION_SOURCE_LABELS, REASON_CATEGORY_LABELS } from "@/lib/labels";
import type { ReasonCategory } from "@/lib/schemas/enums";
import type { CaseListRow } from "@/server/db/read-queries";

const dateFmt = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Warsaw",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** ISO timestamp -> "YYYY-MM-DD HH:mm" in Europe/Warsaw. */
export function formatCaseDate(iso: string): string {
  return dateFmt.format(new Date(iso));
}

export function CaseTable({ rows, filtered }: { rows: CaseListRow[]; filtered: boolean }) {
  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 py-16 text-center">
        <p className="text-base text-muted-foreground">
          {filtered ? "Brak spraw spełniających filtry." : "Brak spraw. Utwórz pierwszą sprawę."}
        </p>
        {!filtered && (
          <Button
            nativeButton={false}
            render={<Link href={"/cases/new" as Route} />}
            className="h-10 rounded-full px-8 font-bold shadow-[0_4px_25px_rgba(128,0,0,0.3)]"
          >
            Nowa sprawa
          </Button>
        )}
      </div>
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Data utworzenia</TableHead>
          <TableHead>Typ</TableHead>
          <TableHead>Produkt</TableHead>
          <TableHead>Kategoria przyczyny</TableHead>
          <TableHead>Proponowana decyzja</TableHead>
          <TableHead>Decyzja końcowa</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.id} className="relative cursor-pointer hover:bg-muted/50">
            <TableCell className="whitespace-nowrap">
              <Link
                href={`/cases/${r.id}` as Route}
                className="font-medium text-brand-primary after:absolute after:inset-0 after:content-[''] focus-visible:outline-2 focus-visible:outline-ring"
              >
                {formatCaseDate(r.createdAt)}
              </Link>
            </TableCell>
            <TableCell>{CASE_TYPE_LABELS[r.type]}</TableCell>
            <TableCell>{r.productName}</TableCell>
            <TableCell>{REASON_CATEGORY_LABELS[r.reasonCategory as ReasonCategory] ?? r.reasonCategory}</TableCell>
            <TableCell>{r.proposedDecision ? DECISION_LABELS[r.proposedDecision] : "—"}</TableCell>
            <TableCell>
              {r.finalDecision
                ? `${DECISION_LABELS[r.finalDecision]}${r.decisionSource ? ` (${DECISION_SOURCE_LABELS[r.decisionSource]})` : ""}`
                : "—"}
            </TableCell>
            <TableCell>
              <StatusBadge status={r.status} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
