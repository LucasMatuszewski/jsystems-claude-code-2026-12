"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { PIPELINE_STAGE_LABELS } from "@/lib/labels";
import type { PipelineStage } from "@/lib/schemas/enums";
import { runAssessment } from "./ndjson";

export function ReassessButton({ caseId }: { caseId: string }) {
  const router = useRouter();
  const [stage, setStage] = useState<PipelineStage | null>(null);
  const [running, setRunning] = useState(false);

  async function start() {
    setRunning(true);
    setStage(null);
    const outcome = await runAssessment(caseId, "reassess", (e) => {
      if (e.type === "stage" && e.status === "running") setStage(e.stage);
    });
    setRunning(false);
    if (!outcome.ok) toast.error(outcome.message);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-2">
      <Button variant="outline" className="h-10 rounded-full font-bold" onClick={start} disabled={running}>
        {running ? <Spinner /> : null}
        Oceń ponownie
      </Button>
      {running ? (
        <p role="status" className="text-xs text-muted-foreground">
          {stage ? `${PIPELINE_STAGE_LABELS[stage]}…` : "Uruchamianie analizy…"}
        </p>
      ) : null}
    </div>
  );
}
