import { z } from "zod";
import { CaseTypeSchema, EquipmentCategorySchema, REASON_CATEGORIES } from "./enums";

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const ALLOWED_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** True for a real calendar date written as YYYY-MM-DD. */
export function isCalendarDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

const optionalPositiveInt = z.preprocess(
  (v) => (v === "" || v === null ? undefined : v),
  z.coerce.number().int().positive().optional(),
);

export function createCaseFormSchema(businessDate: string) {
  return z
    .object({
      type: CaseTypeSchema,
      orderId: optionalPositiveInt,
      orderItemProductId: optionalPositiveInt,
      category: EquipmentCategorySchema,
      modelName: z.string().trim().min(1, "Podaj model sprzętu").max(200),
      purchaseDate: z
        .string()
        .refine(isCalendarDate, "Podaj poprawną datę zakupu (RRRR-MM-DD)")
        .refine(
          (d) => !isCalendarDate(d) || d <= businessDate,
          `Data zakupu nie może być późniejsza niż data biznesowa (${businessDate})`,
        ),
      reasonCategory: z.enum(REASON_CATEGORIES, { error: "Wybierz kategorię przyczyny" }),
      description: z.string().max(4000).optional(),
    })
    .superRefine((v, ctx) => {
      if (v.type === "complaint" && !v.description?.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["description"],
          message: "Opis przyczyny jest wymagany dla reklamacji",
        });
      }
    });
}

export type CaseFormValues = z.output<ReturnType<typeof createCaseFormSchema>>;

export function validatePhotoMeta(meta: { size: number; type: string } | undefined): string | null {
  if (!meta) return "Dodaj zdjęcie sprzętu";
  if (!(ALLOWED_PHOTO_TYPES as readonly string[]).includes(meta.type)) return "Dozwolone formaty: JPEG, PNG, WebP";
  if (meta.size > MAX_PHOTO_BYTES) return "Plik przekracza limit 10 MB";
  return null;
}
