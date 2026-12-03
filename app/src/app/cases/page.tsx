import type { Route } from "next";
import Link from "next/link";
import { CaseFilters } from "@/components/cases/case-filters";
import { CaseTable } from "@/components/cases/case-table";
import { Button } from "@/components/ui/button";
import { CASE_STATUSES, CASE_TYPES } from "@/lib/schemas/enums";
import { getReader } from "@/server/db/connections";
import { getCaseList } from "@/server/db/read-queries";

export const dynamic = "force-dynamic";

const pick = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

export default async function CasesPage({ searchParams }: PageProps<"/cases">) {
  const sp = await searchParams;
  const rawStatus = pick(sp.status);
  const rawType = pick(sp.type);
  // Invalid values are ignored.
  const status = CASE_STATUSES.find((s) => s === rawStatus);
  const type = CASE_TYPES.find((t) => t === rawType);
  const rows = getCaseList(getReader(), { status, type });

  return (
    <div className="flex flex-col gap-6 rounded-[20px] bg-white p-8 shadow-[0_4px_20px_rgba(0,0,0,0.06)]">
      <div className="flex items-center justify-between">
        <h1 className="text-[32px] font-bold text-brand-primary">Sprawy</h1>
        <Button
          nativeButton={false}
          render={<Link href={"/cases/new" as Route} />}
          className="h-10 rounded-full px-8 font-bold shadow-[0_4px_25px_rgba(128,0,0,0.3)]"
        >
          Nowa sprawa
        </Button>
      </div>
      <CaseFilters status={status} type={type} />
      <CaseTable rows={rows} filtered={Boolean(status || type)} />
    </div>
  );
}
