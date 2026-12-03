"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { PIPELINE_STAGE_LABELS } from "@/lib/labels";
import { PIPELINE_STAGES, type PipelineStage } from "@/lib/schemas/enums";
import { runAssessment } from "./ndjson";

export function StageErrorBanner({ caseId, failedStage }: { caseId: string; failedStage: string | null }) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stage = PIPELINE_STAGES.find((s): s is PipelineStage => s === failedStage);

  async function retry() {
    setRunning(true);
    setError(null);
    const outcome = await runAssessment(caseId, "retry", () => {});
    setRunning(false);
    if (!outcome.ok) setError(outcome.message);
    router.refresh();
  }

  return (
    <div role="alert" className="flex flex-col gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm">
      <p className="font-semibold text-destructive">
        Analiza nie powiodła się{stage ? ` na etapie: ${PIPELINE_STAGE_LABELS[stage]}` : ""}.
      </p>
      <p className="text-muted-foreground">Ukończone etapy zostały zapisane. Możesz spróbować ponownie lub zdecydować ręcznie.</p>
      {error ? <p className="text-destructive">{error}</p> : null}
      <Button onClick={retry} disabled={running} className="h-9 w-fit rounded-full font-bold">
        {running ? <Spinner /> : null}
        Spróbuj ponownie
      </Button>
    </div>
  );
}
