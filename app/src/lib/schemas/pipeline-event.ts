import { z } from "zod";
import { CaseStatusSchema, PipelineStageSchema } from "./enums";

export const PipelineEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("case-created"), caseId: z.string() }),
  z.object({
    type: z.literal("stage"),
    stage: PipelineStageSchema,
    status: z.enum(["running", "done", "failed"]),
  }),
  z.object({ type: z.literal("done"), caseId: z.string(), status: CaseStatusSchema }),
  z.object({
    type: z.literal("error"),
    stage: PipelineStageSchema.nullable(),
    code: z.string(),
    message: z.string(),
  }),
]);
export type PipelineEvent = z.infer<typeof PipelineEventSchema>;
