import type { Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { UIMessage } from "ai";
import { CaseChat } from "@/components/chat/case-chat";
import { DecisionPanel } from "@/components/decision/decision-panel";
import { CASE_TYPE_LABELS } from "@/lib/labels";
import { getReader } from "@/server/db/connections";
import { getCaseDetail } from "@/server/db/read-queries";

export const dynamic = "force-dynamic";

export default async function CasePage({ params }: PageProps<"/cases/[id]">) {
  const { id } = await params;
  const detail = getCaseDetail(getReader(), id);
  if (!detail) notFound();

  const messages = detail.messages.map(
    (m) => ({ id: m.id, role: m.role, parts: m.parts, metadata: m.metadata ?? undefined }) as UIMessage,
  );
  const closed = detail.case.status === "closed";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Link href={"/cases" as Route} className="text-sm font-medium text-brand-primary hover:underline">
          Sprawy
        </Link>
        <span className="text-muted-foreground">/</span>
        <h1 className="text-[28px] font-bold text-brand-primary">
          {CASE_TYPE_LABELS[detail.case.type]} · {detail.case.modelName}
        </h1>
      </div>
      <div className="grid grid-cols-3 items-start gap-6">
        <div className="col-span-2">
          {/* Re-keyed by assessment count so a finished "Oceń ponownie" shows the new stored messages. */}
          <CaseChat
            key={`${detail.case.id}-${detail.assessments.length}-${closed}`}
            caseId={detail.case.id}
            initialMessages={messages}
            closed={closed}
          />
        </div>
        <DecisionPanel detail={detail} />
      </div>
    </div>
  );
}
