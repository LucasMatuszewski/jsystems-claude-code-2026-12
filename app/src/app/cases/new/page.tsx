import { CaseForm } from "@/components/form/case-form";
import { getConfig } from "@/server/config";

export const dynamic = "force-dynamic";

export default function NewCasePage() {
  const { businessDate } = getConfig();
  return (
    <div className="flex flex-col gap-6 rounded-[20px] bg-white p-8 shadow-[0_4px_20px_rgba(0,0,0,0.06)]">
      <h1 className="text-[32px] font-bold text-brand-primary">Nowa sprawa</h1>
      <CaseForm businessDate={businessDate} />
    </div>
  );
}
