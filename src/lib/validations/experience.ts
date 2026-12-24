import { z } from "zod";

import { httpUrl } from "./shared";

const experienceFields = {
  company: z.string().min(1).max(200),
  role: z.string().min(1).max(200),
  location: z.string().max(200).optional().or(z.literal("")),
  startDate: z.coerce.date(),
  endDate: z.preprocess((val) => (val === "" ? null : val), z.coerce.date().optional().nullable()),
  description: z.string().min(1),
  highlights: z.array(z.string().max(500)),
  techTags: z.array(z.string().max(100)).transform((tags) => [...new Set(tags)]),
  logoUrl: httpUrl().or(z.literal("")).optional(),
  companyUrl: httpUrl().or(z.literal("")).optional(),
  displayOrder: z.number().int(),
  visible: z.boolean(),
};

export const experienceCreateSchema = z
  .object({
    ...experienceFields,
    // No defaults: an import would write them over stored values. The database has them.
    highlights: experienceFields.highlights.optional(),
    techTags: experienceFields.techTags.optional(),
    displayOrder: experienceFields.displayOrder.optional(),
    visible: experienceFields.visible.optional(),
  })
  .refine((data) => !data.endDate || data.startDate < data.endDate, {
    message: "End date must be after start date",
    path: ["endDate"],
  });

export const experienceUpdateSchema = z
  .object(experienceFields)
  .partial()
  .refine((data) => !data.startDate || !data.endDate || data.startDate < data.endDate, {
    message: "End date must be after start date",
    path: ["endDate"],
  });

export type ExperienceCreateInput = z.infer<typeof experienceCreateSchema>;
export type ExperienceUpdateInput = z.infer<typeof experienceUpdateSchema>;
