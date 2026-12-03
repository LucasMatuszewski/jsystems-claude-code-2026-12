// Shapes shared by the eval runner helpers (ADR-006 3.3). Pure data, no I/O.
import type { Decision } from "@/lib/schemas/enums";
import type { EvalCase, EvalInvariant } from "../../../eval/schema";

export type JevJudgmentLite = {
  key: string;
  value: string | null;
  status: "confident" | "low_confidence" | "refusal";
};

export type RuleResultLite = { code: string; result: string; hardOutcome: string | null };

/** What one real pipeline run produced for a line, read back from the DB. */
export type RunResult = {
  id: string;
  /** Set when the case ended in analysis_error (or the run itself threw). */
  analysisError: { code: string } | null;
  decision: Decision | null;
  /** ready_to_confirm | requires_human | waiting_for_information | analysis_error */
  routing: string | null;
  reasonCodes: string[];
  rules: RuleResultLite[];
  /** null = Jev unavailable / not run. */
  jev: JevJudgmentLite[] | null;
  costUsd: number;
  /** Wall clock, submit -> first message. */
  latencyMs: number;
  stageLatencyMs: { image?: number; jev?: number; agent?: number };
};

export type InvariantResult = {
  name: EvalInvariant;
  applicable: boolean;
  violated: boolean;
  note: string;
};

export type LineEvaluation = {
  decisionEvaluated: boolean;
  routingEvaluated: boolean;
  decisionOk: boolean;
  routingOk: boolean;
  invariants: InvariantResult[];
  /** Names of violated invariants. */
  violations: EvalInvariant[];
  notApplicable: EvalInvariant[];
};

export type EvaluatedLine = { line: EvalCase; run: RunResult; evaluation: LineEvaluation };
