"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block";

export function SqlToggle({ sql }: { sql: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <Button variant="outline" size="sm" className="w-fit rounded-full" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {open ? "Ukryj SQL" : "Pokaż SQL"}
      </Button>
      {open ? (
        <CodeBlock size="sm">
          <CodeBlockContent wrap>{sql}</CodeBlockContent>
        </CodeBlock>
      ) : null}
    </div>
  );
}
