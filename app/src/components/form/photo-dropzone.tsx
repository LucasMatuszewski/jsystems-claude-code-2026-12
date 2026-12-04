"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ALLOWED_PHOTO_TYPES } from "@/lib/schemas/case-form";
import { cn } from "cn";

export function PhotoDropzone({
  id,
  file,
  error,
  onChange,
}: {
  id: string;
  file: File | null;
  error: string | null;
  onChange: (file: File | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  const pick = (f: File | undefined) => {
    onChange(f ?? null);
    if (inputRef.current) inputRef.current.value = "";
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        pick(e.dataTransfer.files[0]);
      }}
      className={cn(
        "flex items-center gap-4 rounded-xl border-2 border-dashed p-4",
        over ? "border-brand-primary bg-surface-light" : "border-input",
        error && "border-destructive",
      )}
    >
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={ALLOWED_PHOTO_TYPES.join(",")}
        className="sr-only"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => pick(e.target.files?.[0])}
      />
      {file && url ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt="Podgląd wybranego zdjęcia" className="h-24 w-24 rounded-lg object-cover" />
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">{file.name}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => onChange(null)} className="w-fit rounded-full">
              Usuń
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="flex-1 text-sm text-muted-foreground">Przeciągnij zdjęcie tutaj (JPEG, PNG lub WebP, do 10 MB)</p>
          <Button type="button" variant="outline" onClick={() => inputRef.current?.click()} className="rounded-full">
            Wybierz plik
          </Button>
        </>
      )}
    </div>
  );
}
