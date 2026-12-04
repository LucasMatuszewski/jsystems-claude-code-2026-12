import { z } from "zod";
import { DecisionSchema } from "./enums";

export const DecisionRequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm") }),
  z.object({
    action: z.literal("override"),
    decision: DecisionSchema,
    note: z.string().trim().min(10, "Notatka musi mieć co najmniej 10 znaków"),
  }),
]);
export type DecisionRequest = z.infer<typeof DecisionRequestSchema>;
