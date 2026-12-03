import type { CaseRepository } from "@/server/db/case-repository";
import { RepositoryError } from "@/server/db/case-repository";
import { DecisionRequestSchema } from "@/lib/schemas/decision";
import { apiError } from "@/lib/schemas/api-error";

const REPOSITORY_ERRORS: Record<string, { status: number; message: string }> = {
  CASE_NOT_FOUND: { status: 404, message: "Nie znaleziono sprawy" },
  CASE_CLOSED: { status: 409, message: "Sprawa jest już zamknięta" },
  CASE_ANALYSING: { status: 409, message: "Trwa analiza sprawy – poczekaj na wynik" },
  NOT_CONFIRMABLE: { status: 409, message: "Tej sprawy nie można zatwierdzić – wymaga decyzji człowieka" },
  NOTE_TOO_SHORT: { status: 422, message: "Notatka musi mieć co najmniej 10 znaków" },
};

export async function handleDecision(
  repo: CaseRepository,
  caseId: string,
  body: unknown,
): Promise<{ status: number; json: unknown }> {
  const parsed = DecisionRequestSchema.safeParse(body);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
    return { status: 422, json: apiError("VALIDATION", "Nieprawidłowe dane decyzji", fields) };
  }

  try {
    const action = parsed.data.action === "confirm"
      ? { action: "confirm" as const }
      : { action: "override" as const, decision: parsed.data.decision, note: parsed.data.note };
    const updated = repo.decide(caseId, action);
    return { status: 200, json: { case: updated } };
  } catch (err) {
    const mapped = err instanceof RepositoryError ? REPOSITORY_ERRORS[err.code] : undefined;
    if (err instanceof RepositoryError && mapped) {
      return { status: mapped.status, json: apiError(err.code, mapped.message) };
    }
    throw err;
  }
}
