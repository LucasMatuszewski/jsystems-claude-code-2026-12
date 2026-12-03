import { AlertTriangle } from "lucide-react";
import { Label } from "@/components/ui/label";

export type ControlProps = { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean };

/** Label + control + error (red) + warning (yellow) with aria-describedby wiring. */
export function Field({
  id,
  label,
  suffix,
  error,
  warning,
  children,
}: {
  id: string;
  label: string;
  suffix?: string;
  error?: string | null;
  warning?: string | null;
  children: (props: ControlProps) => React.ReactNode;
}) {
  const describedBy = [error ? `${id}-error` : null, warning ? `${id}-warning` : null].filter(Boolean).join(" ");
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id} className="text-base font-semibold text-black">
        {label}
        {suffix && <span className="font-normal text-muted-foreground">{suffix}</span>}
      </Label>
      {children({ id, "aria-describedby": describedBy || undefined, "aria-invalid": error ? true : undefined })}
      {error && (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      {warning && <FieldWarning id={`${id}-warning`}>{warning}</FieldWarning>}
    </div>
  );
}

export function FieldWarning({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <p id={id} className="flex items-start gap-2 rounded-lg bg-warning-tint px-3 py-2 text-sm text-[#7a5c00]">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

export const controlClass =
  "h-10 w-full rounded-lg border border-input bg-white px-3 text-base outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 disabled:opacity-50";
