"use client";

import { Button } from "@/components/ui/button";

export const EXAMPLE_QUESTIONS = [
  "Który dostawca ma rosnącą liczbę reklamacji?",
  "Ile zwrotów przyjęto w ostatnim kwartale według kategorii?",
  "Które produkty mają najwięcej reklamacji?",
] as const;

export function SuggestionChips({ onPick }: { onPick: (text: string) => void }) {
  return (
    <div className="flex flex-col items-center gap-4 py-10">
      <p className="text-lg font-semibold text-brand-primary">Zadaj pytanie o dane reklamacji i zwrotów</p>
      <div className="flex flex-wrap justify-center gap-3">
        {EXAMPLE_QUESTIONS.map((q) => (
          <Button key={q} variant="outline" size="sm" className="rounded-full" onClick={() => onPick(q)}>
            {q}
          </Button>
        ))}
      </div>
    </div>
  );
}
