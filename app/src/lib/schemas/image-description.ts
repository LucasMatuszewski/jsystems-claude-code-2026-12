import { z } from "zod";

// Every key present, sections nullable (strict structured output needs all keys).
export const ImageDescriptionSchema = z.object({
  schema_version: z.literal(1),
  photo_usable: z.boolean(),
  shows_device: z.boolean(),
  summary_pl: z.string().max(600),
  confidence_note_pl: z.string(),
  complaint: z
    .object({
      damage_visible: z.boolean(),
      damage_type_pl: z.string(),
      damage_location_pl: z.string(),
      likely_cause: z.enum(["manufacturing_defect", "use", "accident", "liquid", "transport", "unclear"]),
      shows_reported_problem: z.boolean(),
    })
    .nullable(),
  return: z
    .object({
      signs_of_use_or_damage: z.boolean(),
      complete: z.enum(["yes", "no", "not_visible"]),
      original_box: z.enum(["yes", "no", "not_visible"]),
      resellable_as_new: z.boolean(),
    })
    .nullable(),
});
export type ImageDescription = z.infer<typeof ImageDescriptionSchema>;
