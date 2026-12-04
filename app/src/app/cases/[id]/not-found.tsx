import type { Route } from "next";
import Link from "next/link";

export default function CaseNotFound() {
  return (
    <div className="flex flex-col items-start gap-3 rounded-[20px] bg-white p-8 shadow-[0_4px_20px_rgba(0,0,0,0.06)]">
      <h1 className="text-[28px] font-bold text-brand-primary">Nie znaleziono sprawy</h1>
      <p className="text-sm text-muted-foreground">Sprawa o podanym numerze nie istnieje.</p>
      <Link href={"/cases" as Route} className="text-sm font-medium text-brand-primary hover:underline">
        Wróć do listy spraw
      </Link>
    </div>
  );
}
