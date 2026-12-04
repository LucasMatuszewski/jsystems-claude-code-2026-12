import type { Route } from "next";
import Link from "next/link";
import { AlertTriangle, Check, Circle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { PIPELINE_STAGE_LABELS } from "@/lib/labels";
import { PIPELINE_STAGES, type PipelineStage } from "@/lib/schemas/enums";
import { cn } from "cn";

export type StageState = "pending" | "running" | "done" | "failed";
export type StageStates = Record<PipelineStage, StageState>;

export const INITIAL_STAGES: StageStates = { image: "pending", rules: "pending", jev: "pending", agent: "pending" };

const STATE_TEXT: Record<StageState, string> = {
  pending: "oczekuje",
  running: "w toku",
  done: "gotowe",
  failed: "błąd",
};

function StageIcon({ state, warning }: { state: StageState; warning: boolean }) {
  if (state === "running") return <Spinner aria-label="W toku" className="size-5 text-brand-primary" />;
  if (state === "done") return <Check className="size-5 text-success" aria-hidden />;
  if (state === "failed" && warning) return <AlertTriangle className="size-5 text-[#7a5c00]" aria-hidden />;
  if (state === "failed") return <X className="size-5 text-destructive" aria-hidden />;
  return <Circle className="size-5 text-muted-foreground" aria-hidden />;
}

export function PipelineProgress({
  stages,
  error,
  caseId,
  retrying,
  onRetry,
}: {
  stages: StageStates;
  error: string | null;
  caseId: string | null;
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <section aria-label="Postęp analizy" className="flex max-w-xl flex-col gap-6">
      <h2 className="text-2xl font-bold text-black">Analizuję sprawę…</h2>
      <ol aria-live="polite" className="flex flex-col gap-3">
        {PIPELINE_STAGES.map((stage) => {
          const state = stages[stage];
          // PRD 4.8: a failed Jev stage is a warning, the flow continues.
          const warning = stage === "jev" && state === "failed";
          return (
            <li
              key={stage}
              data-stage={stage}
              data-state={state}
              className={cn(
                "flex items-center gap-3 rounded-xl border px-4 py-3",
                state === "running" && "border-brand-primary bg-surface-light",
                state === "done" && "border-transparent bg-success-tint",
                state === "failed" && (warning ? "border-transparent bg-warning-tint" : "border-destructive/30 bg-destructive/10"),
                state === "pending" && "border-border text-muted-foreground",
              )}
            >
              <StageIcon state={state} warning={warning} />
              <span className="flex-1 font-medium">{PIPELINE_STAGE_LABELS[stage]}</span>
              <span className="text-sm">
                {warning ? "ostrzeżenie – ocena niedostępna, analiza trwa dalej" : STATE_TEXT[state]}
              </span>
            </li>
          );
        })}
      </ol>
      {error && (
        <div role="alert" className="flex flex-col gap-3 rounded-xl bg-destructive/10 p-4">
          <p className="font-medium text-destructive">{error}</p>
          <div className="flex gap-3">
            {caseId && (
              <Button type="button" onClick={onRetry} disabled={retrying} className="h-10 rounded-full px-6 font-bold">
                Spróbuj ponownie
              </Button>
            )}
            {caseId && (
              <Button
                nativeButton={false}
                variant="outline"
                render={<Link href={`/cases/${caseId}` as Route} />}
                className="h-10 rounded-full px-6 font-bold"
              >
                Przejdź do sprawy
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
