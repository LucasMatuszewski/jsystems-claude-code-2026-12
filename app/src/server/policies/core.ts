import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { CaseType } from "@/lib/schemas/enums";

export type Policies = {
  returns: string;
  complaints: string;
  hashes: { returns: string; complaints: string };
};

const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

function readPolicy(dir: string, file: string): string {
  const p = path.join(dir, file);
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    throw new Error(`Brak pliku polityki: ${file} (oczekiwany w ${dir}). Serwer nie może wystartować bez polityk.`);
  }
}

export function loadPolicies(policiesDir: string): Policies {
  const returns = readPolicy(policiesDir, "returns-policy.md");
  const complaints = readPolicy(policiesDir, "complaints-policy.md");
  return { returns, complaints, hashes: { returns: sha256(returns), complaints: sha256(complaints) } };
}

const EXCERPT_HEADING = "## Skrót dla modelu decyzyjnego";

/** Bullet sentences (without the "- " marker) from the model-facing summary section. */
export function extractExcerpt(markdown: string): string[] {
  const md = markdown.replace(/\r\n/g, "\n");
  const start = md.indexOf(EXCERPT_HEADING);
  if (start === -1) throw new Error(`Polityka nie zawiera sekcji "${EXCERPT_HEADING.slice(3)}"`);
  const rest = md.slice(start + EXCERPT_HEADING.length);
  const next = rest.search(/^## /m);
  const body = next === -1 ? rest : rest.slice(0, next);
  return body
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("- "))
    .map((l) => l.slice(2).trim());
}

export function policyExcerptFrom(policies: Policies, type: CaseType): string[] {
  return extractExcerpt(type === "return" ? policies.returns : policies.complaints);
}
