import { z } from "zod";

import { httpUrl } from "./shared";

export const siteSettingsUpdateSchema = z.object({
  siteName: z.string().min(1, "Site name is required").max(200),
  siteDescription: z.string().max(500).optional().or(z.literal("")),
  socialLinks: z
    .object({
      github: httpUrl().optional().or(z.literal("")),
      linkedin: httpUrl().optional().or(z.literal("")),
      twitter: httpUrl().optional().or(z.literal("")),
      youtube: httpUrl().optional().or(z.literal("")),
      website: httpUrl().optional().or(z.literal("")),
    })
    .optional(),
  email: z.string().email("Invalid email address").max(254),
  googleAnalyticsId: z
    .string()
    .trim()
    .max(50)
    .regex(/^[A-Z]{1,3}-[A-Z0-9-]+$/, "Enter a valid measurement ID, such as G-XXXXXXXXXX")
    .optional()
    .or(z.literal("")),
});

export type SiteSettingsUpdateInput = z.infer<typeof siteSettingsUpdateSchema>;
