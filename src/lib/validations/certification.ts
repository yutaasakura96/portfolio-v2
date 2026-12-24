import { z } from "zod";

const certificationFields = {
  name: z.string().min(1).max(200),
  issuer: z.string().min(1).max(200),
  dateEarned: z.coerce.date(),
  expirationDate: z.preprocess((val) => {
    if (val === "" || val === null || val === undefined) return null;
    if (val instanceof Date) return val;
    const d = new Date(val as string);
    return isNaN(d.getTime()) ? null : d;
  }, z.date().nullable()),
  credentialId: z.string().max(200).optional().or(z.literal("")),
  credentialUrl: z.url().or(z.literal("")).optional(),
  badgeImage: z.url().or(z.literal("")).optional(),
  certificateImage: z.url().or(z.literal("")).optional(),
  displayOrder: z.number().int(),
  visible: z.boolean(),
};

export const certificationCreateSchema = z.object({
  ...certificationFields,
  // No defaults: an import would write them over stored values. The database has them.
  displayOrder: certificationFields.displayOrder.optional(),
  visible: certificationFields.visible.optional(),
});

export const certificationUpdateSchema = z.object(certificationFields).partial();

export type CertificationCreateInput = z.infer<typeof certificationCreateSchema>;
export type CertificationUpdateInput = z.infer<typeof certificationUpdateSchema>;
