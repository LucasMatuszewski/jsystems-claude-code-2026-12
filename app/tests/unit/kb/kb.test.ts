import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parseCard, loadKb } from "@/server/kb/core";

const appRoot = process.cwd();
const kbDir = path.resolve(appRoot, "..", "course-materials", "exercise-data", "kb");
const csvPath = path.resolve(appRoot, "..", "course-materials", "exercise-data", "csv", "products.csv");
const knownIssuesPath = path.resolve(appRoot, "config", "known-issues.json");
const complaintsPolicy = path.resolve(appRoot, "..", "docs", "policies", "complaints-policy.md");

function csvProducts(): Map<number, string> {
  const lines = fs.readFileSync(csvPath, "utf8").split(/\r?\n/).filter(Boolean).slice(1);
  return new Map(
    lines.map((l) => {
      const [id, name] = l.split(",");
      return [Number(id), name] as [number, string];
    }),
  );
}

const kb = loadKb(kbDir, knownIssuesPath);
const issuesSection = (productId: number) =>
  kb.getCardForProduct(productId)!.sections.find((s) => s.title.startsWith("Znane problemy"))!.text;

describe("parseCard", () => {
  it("parses all 12 cards with ids and names matching products.csv", () => {
    const products = csvProducts();
    expect(kb.cards).toHaveLength(12);
    for (const c of kb.cards) {
      expect(products.get(c.productId), c.file).toBe(c.productName);
      expect(c.sections.map((s) => s.title.split(" (")[0])).toEqual([
        "Specyfikacja",
        "Gwarancja i zwroty",
        "Znane problemy",
      ]);
      expect(c.category).toBeTruthy();
      expect(c.supplier).toBeTruthy();
    }
  });

  it("throws when ID w bazie is missing", () => {
    expect(() => parseCard("x.md", "# X - karta produktu\n\n## Specyfikacja\n\na\n")).toThrow(/ID w bazie/);
  });

  it("throws when a section is missing", () => {
    const md =
      "# X - karta produktu\n\n- **Kategoria:** laptop\n- **Dostawca:** S\n- **ID w bazie:** 1\n\n## Specyfikacja\n\na\n\n## Gwarancja i zwroty\n\nb\n";
    expect(() => parseCard("x.md", md)).toThrow(/Znane problemy/);
  });
});

describe("known-issues.json", () => {
  const entries = JSON.parse(fs.readFileSync(knownIssuesPath, "utf8")) as Array<{
    productId: number;
    productName: string;
    cardFile: string;
    classification: string;
    batchWindow: { from?: string; to?: string } | null;
    issueTextPl: string | null;
  }>;
  const byId = (id: number) => entries.find((e) => e.productId === id)!;

  it("has exactly one entry per card", () => {
    expect(entries).toHaveLength(12);
    expect(entries.map((e) => e.cardFile).sort()).toEqual(kb.cards.map((c) => c.file).sort());
    for (const e of entries) expect(kb.getCardForProduct(e.productId)?.file).toBe(e.cardFile);
  });

  it("classifies per ADR-005 3.2", () => {
    expect(byId(1)).toMatchObject({ classification: "covered_defect", batchWindow: { from: "2025-10-01" } });
    expect(byId(9)).toMatchObject({ classification: "covered_defect", batchWindow: { to: "2024-10-31" } });
    for (const id of [5, 10, 8, 3]) expect(byId(id)).toMatchObject({ classification: "excluded", batchWindow: null });
    const rest = entries.filter((e) => ![1, 9, 5, 10, 8, 3].includes(e.productId));
    expect(rest).toHaveLength(6);
    for (const e of rest) expect(e).toMatchObject({ classification: "no_known_issues", batchWindow: null });
  });

  it("issueTextPl is verbatim from the card", () => {
    for (const e of entries) {
      expect(e.issueTextPl, e.cardFile).not.toBeNull();
      expect(issuesSection(e.productId)).toContain(e.issueTextPl);
    }
  });

  it("getKnownIssue returns the entry or null", () => {
    expect(kb.getKnownIssue(1)?.classification).toBe("covered_defect");
    expect(kb.getKnownIssue(13)).toBeNull();
  });

  it("names every covered/excluded product in the complaints policy", () => {
    const policy = fs.readFileSync(complaintsPolicy, "utf8");
    for (const e of entries.filter((x) => x.classification !== "no_known_issues")) {
      expect(policy, e.productName).toContain(e.productName);
    }
  });
});

describe("getCardForProduct / cardMarkdown", () => {
  it("finds by id and case-insensitive exact name", () => {
    expect(kb.getCardForProduct(1)?.file).toBe("nexon-x15.md");
    expect(kb.getCardForProduct("nexon x15")?.file).toBe("nexon-x15.md");
    expect(kb.getCardForProduct("Nexon X15 Creator")?.file).toBe("nexon-x15-creator.md");
    expect(kb.getCardForProduct("Nexon")).toBeNull();
    expect(kb.getCardForProduct(13)).toBeNull();
  });
  it("returns original markdown", () => {
    expect(kb.cardMarkdown(1)).toContain("# Nexon X15 - karta produktu");
    expect(kb.cardMarkdown(13)).toBeNull();
  });
});

describe("search", () => {
  it("is diacritic-insensitive: 'pamięć nexon' hits a Nexon Specyfikacja", () => {
    const hits = kb.search("pamięć nexon");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.length).toBeLessThanOrEqual(3);
    expect(hits[0]?.productName).toMatch(/^Nexon/);
    expect(hits[0]?.title).toBe("Specyfikacja");
  });

  it("ranks Nexon X15 known issues first for 'bateria wyłącza się'", () => {
    const top = kb.search("bateria wyłącza się")[0]!;
    expect(top.file).toBe("nexon-x15.md");
    expect(top.title).toMatch(/^Znane problemy/);
    expect(top.score).toBeGreaterThan(0);
  });

  it("filters by productName", () => {
    const hits = kb.search("bateria", "SonicWave ANC 700");
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) expect(h.productName).toBe("SonicWave ANC 700");
  });

  it("returns [] for empty or whitespace queries and no matches", () => {
    expect(kb.search("")).toEqual([]);
    expect(kb.search("   ")).toEqual([]);
    expect(kb.search("zzzzqqqq")).toEqual([]);
  });

  it("caps the query at 200 chars without failing", () => {
    expect(() => kb.search("bateria ".repeat(100))).not.toThrow();
  });

  it("answers in < 50 ms for any query (TAC-005-01)", () => {
    // `npm test` runs the unit, integration and real eval projects in parallel, so a single wall-clock
    // sample can include scheduler or GC pauses unrelated to search. Noise only adds time: the fastest of
    // 5 runs per query is the search cost, and every query must stay under the bound.
    const queries = [
      "pamięć nexon bateria wyłącza się szkło pęknięcie",
      "bateria",
      "zzzzqqqq",
      "ekran dotyk nie reaguje w dolnej części pixelon",
      "bateria wyłącza się nagle ".repeat(8).slice(0, 200),
    ];
    for (const q of queries) {
      let best = Infinity;
      for (let i = 0; i < 5; i++) {
        const t = performance.now();
        kb.search(q);
        best = Math.min(best, performance.now() - t);
      }
      expect(best, q).toBeLessThan(50);
    }
  });
});
