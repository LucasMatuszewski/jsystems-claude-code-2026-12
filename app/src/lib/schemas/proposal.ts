import { z } from "zod";
import { DecisionSchema, RuleCodeSchema } from "./enums";

export const PROPOSAL_CLOSING_SENTENCE = "To jest propozycja decyzji. Ostateczną decyzję podejmuje pracownik.";

export const ProposalSchema = z.object({
  decision: DecisionSchema,
  routing_suggestion: z.enum(["ready_to_confirm", "requires_human", "waiting_for_information"]),
  cited_rules: z.array(RuleCodeSchema),
  cited_known_issue: z.string().nullable(),
  conflict: z.object({
    exists: z.boolean(),
    description_pl: z.string().nullable(),
  }),
  missing_information_pl: z.array(z.string()),
  message_markdown_pl: z.string(),
});
export type Proposal = z.infer<typeof ProposalSchema>;
