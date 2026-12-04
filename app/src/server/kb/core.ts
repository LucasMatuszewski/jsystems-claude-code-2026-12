import fs from "node:fs";
import path from "node:path";
import type { KnownIssueClassification } from "@/lib/schemas/enums";

export type CardSection = {
  file: string;
  productId: number;
  productName: string;
  title: string;
  text: string;
};

export type Card = {
  file: string;
  productId: number;
  productName: string;
  category: string;
  supplier: string;
  sections: CardSection[];
};

export type KnownIssueEntry = {
  productId: number;
  productName: string;
  cardFile: string;
  classification: KnownIssueClassification;
  batchWindow: { from?: string; to?: string } | null;
  issueTextPl: string | null;
};

export type SearchHit = {
  file: string;
  productName: string;
  title: string;
  text: string;
  score: number;
};

export type Kb = {
  cards: Card[];
  getCardForProduct(idOrName: number | string): Card | null;
  getKnownIssue(productId: number): KnownIssueEntry | null;
  search(query: string, productName?: string): SearchHit[];
  cardMarkdown(productId: number): string | null;
};

const REQUIRED_SECTIONS = ["Specyfikacja", "Gwarancja i zwroty", "Znane problemy"] as const;
const MAX_QUERY_CHARS = 200;
const MAX_HITS = 3;

const PL_MAP: Record<string, string> = {
  ą: "a", ć: "c", ę: "e", ł: "l", ń: "n", ó: "o", ś: "s", ź: "z", ż: "z",
};

/** Lowercase, strip Polish diacritics, non-alphanumerics to spaces, split, drop words < 2 chars. */
export function tokenize(text: string): string[] {
  const norm = text
    .toLowerCase()
    .replace(/[ąćęłńóśźż]/g, (c) => PL_MAP[c] ?? c)
    .replace(/[^a-z0-9]+/g, " ");
  return norm.split(" ").filter((w) => w.length >= 2);
}

/** Terms of 5+ chars match by their first 5 chars as a word prefix; shorter terms match exactly. */
function termMatches(term: string, word: string): boolean {
  return term.length >= 5 ? word.startsWith(term.slice(0, 5)) : word === term;
}

export function parseCard(file: string, markdown: string): Card {
  const md = markdown.replace(/\r\n/g, "\n");
  const idMatch = /\*\*ID w bazie:\*\*\s*(\d+)/.exec(md);
  if (!idMatch) throw new Error(`Karta ${file}: brak pola "ID w bazie"`);
  const productId = Number(idMatch[1]);
  const nameMatch = /^#\s+(.+?)\s+-\s+karta produktu\s*$/m.exec(md);
  if (!nameMatch) throw new Error(`Karta ${file}: brak nagłówka "<nazwa> - karta produktu"`);
  const productName = nameMatch[1] ?? "";
  const category = /\*\*Kategoria:\*\*\s*(.+)/.exec(md)?.[1]?.trim() ?? "";
  const supplier = /\*\*Dostawca:\*\*\s*(.+)/.exec(md)?.[1]?.trim() ?? "";

  const sections: CardSection[] = [];
  const parts = md.split(/^## /m).slice(1);
  for (const part of parts) {
    const nl = part.indexOf("\n");
    const title = (nl === -1 ? part : part.slice(0, nl)).trim();
    const text = (nl === -1 ? "" : part.slice(nl + 1)).trim();
    sections.push({ file, productId, productName, title, text });
  }
  for (const req of REQUIRED_SECTIONS) {
    if (!sections.some((s) => s.title.startsWith(req))) {
      throw new Error(`Karta ${file}: brak sekcji "${req}"`);
    }
  }
  return { file, productId, productName, category, supplier, sections };
}

export function loadKb(kbDir: string, knownIssuesPath: string): Kb {
  const files = fs.readdirSync(kbDir).filter((f) => f.endsWith(".md")).sort();
  const markdowns = new Map<number, string>();
  const cards = files.map((f) => {
    const md = fs.readFileSync(path.join(kbDir, f), "utf8");
    const card = parseCard(f, md);
    markdowns.set(card.productId, md);
    return card;
  });
  const issues = JSON.parse(fs.readFileSync(knownIssuesPath, "utf8")) as KnownIssueEntry[];

  const indexed = cards.map((card) => ({
    card,
    nameWords: tokenize(card.productName),
    sections: card.sections.map((s) => ({ section: s, words: tokenize(`${s.title} ${s.text}`) })),
  }));

  return {
    cards,
    getCardForProduct(idOrName) {
      if (typeof idOrName === "number") return cards.find((c) => c.productId === idOrName) ?? null;
      const n = idOrName.trim().toLowerCase();
      return cards.find((c) => c.productName.toLowerCase() === n) ?? null;
    },
    getKnownIssue(productId) {
      return issues.find((i) => i.productId === productId) ?? null;
    },
    cardMarkdown(productId) {
      return markdowns.get(productId) ?? null;
    },
    search(query, productName) {
      const terms = [...new Set(tokenize(query.slice(0, MAX_QUERY_CHARS)))];
      if (terms.length === 0) return [];
      const filter = productName?.trim().toLowerCase();
      const hits: SearchHit[] = [];
      for (const { card, nameWords, sections } of indexed) {
        if (filter && card.productName.toLowerCase() !== filter) continue;
        for (const { section, words } of sections) {
          let score = terms.filter((t) => words.some((w) => termMatches(t, w))).length;
          if (score === 0) continue;
          if (terms.some((t) => nameWords.some((w) => termMatches(t, w)))) score += 2;
          if (section.title.startsWith("Znane problemy")) score += 1;
          hits.push({ file: card.file, productName: card.productName, title: section.title, text: section.text, score });
        }
      }
      // Array.prototype.sort is stable, so equal scores keep file/section order.
      return hits.sort((a, b) => b.score - a.score).slice(0, MAX_HITS);
    },
  };
}
