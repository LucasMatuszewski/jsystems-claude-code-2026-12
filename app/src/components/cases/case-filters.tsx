"use client";

import type { Route } from "next";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CASE_STATUS_LABELS, CASE_TYPE_LABELS } from "@/lib/labels";
import { CASE_STATUSES, CASE_TYPES } from "@/lib/schemas/enums";

const ALL = "all";
const statusItems = [
  { value: ALL, label: "Wszystkie" },
  ...CASE_STATUSES.map((s) => ({ value: s, label: CASE_STATUS_LABELS[s] })),
];
const typeItems = [
  { value: ALL, label: "Wszystkie" },
  ...CASE_TYPES.map((t) => ({ value: t, label: CASE_TYPE_LABELS[t] })),
];

export function CaseFilters({ status, type }: { status?: string; type?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function update(key: "status" | "type", value: string | null) {
    const params = new URLSearchParams(searchParams.toString());
    if (!value || value === ALL) params.delete(key);
    else params.set(key, value);
    const qs = params.toString();
    router.push((qs ? `${pathname}?${qs}` : pathname) as Route);
  }

  return (
    <div className="flex flex-wrap items-end gap-4">
      <div className="flex flex-col gap-1.5">
        <span id="filter-status-label" className="text-xs font-semibold text-muted-foreground">
          Status
        </span>
        <Select items={statusItems} value={status ?? ALL} onValueChange={(v) => update("status", v)}>
          <SelectTrigger aria-labelledby="filter-status-label" className="min-w-56 rounded-full bg-white">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {statusItems.map((i) => (
              <SelectItem key={i.value} value={i.value}>
                {i.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <span id="filter-type-label" className="text-xs font-semibold text-muted-foreground">
          Typ
        </span>
        <Select items={typeItems} value={type ?? ALL} onValueChange={(v) => update("type", v)}>
          <SelectTrigger aria-labelledby="filter-type-label" className="min-w-44 rounded-full bg-white">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {typeItems.map((i) => (
              <SelectItem key={i.value} value={i.value}>
                {i.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
