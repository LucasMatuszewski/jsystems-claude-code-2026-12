import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCell, type SqlTable } from "./pick-result";

export function ResultTable({ table }: { table: SqlTable }) {
  if (table.rows.length === 0) {
    return <p className="text-sm text-muted-foreground">Zapytanie nie zwróciło żadnych wierszy.</p>;
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="max-h-80 overflow-auto rounded-xl border border-border bg-white">
        <Table>
          <TableHeader>
            <TableRow>
              {table.columns.map((c) => (
                <TableHead key={c} className={typeof table.rows[0]?.[c] === "number" ? "text-right" : undefined}>
                  {c}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {table.rows.map((row, i) => (
              <TableRow key={i}>
                {table.columns.map((c) => (
                  <TableCell key={c} className={typeof row[c] === "number" ? "text-right" : undefined}>
                    {formatCell(row[c])}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {table.truncated ? <p className="text-xs text-muted-foreground">Wynik obcięty do {table.rows.length} wierszy</p> : null}
    </div>
  );
}
