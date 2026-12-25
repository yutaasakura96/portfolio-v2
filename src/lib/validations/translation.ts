import { z } from "zod";

export const TRANSLATION_TARGETS = [
  "hero",
  "about",
  "settings",
  "project",
  "blogPost",
  "experience",
  "education",
] as const;

export type TranslationTarget = (typeof TRANSLATION_TARGETS)[number];

export const translationJobQuerySchema = z
  .object({
    target: z.enum(TRANSLATION_TARGETS).optional(),
    id: z.string().trim().min(1).optional(),
  })
  .refine((query) => !query.id || query.target, {
    error: "target is required with id",
    path: ["target"],
  });

export type TranslationJobQuery = z.infer<typeof translationJobQuerySchema>;

export const translationSaveSchema = z.object({
  target: z.enum(TRANSLATION_TARGETS),
  id: z.string().trim().min(1),
  sourceHash: z.string().min(1),
  translation: z.record(z.string(), z.union([z.string(), z.array(z.string())])),
});

export type TranslationSaveInput = z.infer<typeof translationSaveSchema>;
