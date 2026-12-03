import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div
      className="flex flex-col gap-6 rounded-[20px] bg-white p-8 shadow-[0_4px_20px_rgba(0,0,0,0.06)]"
      aria-busy="true"
    >
      <Skeleton className="h-10 w-48" />
      <Skeleton className="h-9 w-96" />
      <div className="flex flex-col gap-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    </div>
  );
}
