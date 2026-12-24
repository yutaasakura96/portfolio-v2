import { isResumeAssetUrl } from "@/lib/resume-url";
import { z } from "zod";

export const heroUpdateSchema = z.object({
  headline: z.string().min(1).max(200),
  subheadline: z.string().max(300).optional().or(z.literal("")),
  bio: z.string().min(1),
  resumeUrl: z
    .url()
    .refine(isResumeAssetUrl, "The resume must be a file uploaded to this site")
    .or(z.literal(""))
    .optional(),
  ctaButtons: z
    .array(
      z.object({
        label: z.string().min(1).max(50),
        url: z.string(),
        variant: z.enum(["primary", "secondary"]),
        type: z.enum(["link", "resume"]).optional(),
      })
    )
    .max(4)
    .optional()
    .nullable(),
});

export type HeroUpdateInput = z.infer<typeof heroUpdateSchema>;
