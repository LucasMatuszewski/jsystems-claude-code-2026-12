import { Badge } from "@/components/ui/badge";
import { CASE_STATUS_LABELS } from "@/lib/labels";
import type { CaseStatus } from "@/lib/schemas/enums";
import { cn } from "cn";

const STATUS_STYLES: Record<CaseStatus, string> = {
  requires_human: "bg-warning-tint text-[#7a5c00]",
  waiting_for_information: "bg-warning-tint text-[#7a5c00]",
  ready_to_confirm: "bg-success-tint text-success",
  closed: "bg-success-tint text-success",
  analysis_error: "bg-destructive/10 text-destructive",
  analysing: "bg-muted text-muted-foreground",
};

export function StatusBadge({ status }: { status: CaseStatus }) {
  return (
    <Badge className={cn("h-6 rounded-full px-3 text-xs font-semibold", STATUS_STYLES[status])}>
      {CASE_STATUS_LABELS[status]}
    </Badge>
  );
}
