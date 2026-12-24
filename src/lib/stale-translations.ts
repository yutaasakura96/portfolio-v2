import { Prisma } from "../../generated/prisma/client";

/** English fields that have a Japanese copy in `<field>Ja`, by Prisma model. */
const TRANSLATED_FIELDS: Record<string, readonly string[]> = {
  hero: ["headline", "subheadline", "bio", "ctaButtons"],
  aboutPage: ["heading", "subheading", "profileTitle", "introHeadline", "introBio"],
  siteSettings: ["siteDescription"],
  project: ["title", "shortDescription", "description", "problem", "solution", "role"],
  blogPost: ["title", "content", "excerpt"],
  experience: ["role", "description", "highlights"],
  education: ["degree", "achievements"],
};

/** Value that empties a Japanese column. Text columns take a plain null. */
function emptyValue(field: string): unknown {
  if (field === "highlights") return [];
  if (field === "ctaButtons") return Prisma.JsonNull;
  return null;
}

/** Stable text form: Postgres jsonb reorders keys, and null and "" both mean empty. */
function canonical(value: unknown): string {
  return JSON.stringify(value || null, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v
  );
}

/**
 * Update data that empties the Japanese copy of every English field that `data`
 * changes. Without it, text removed in English stays public in Japanese. The site
 * shows the English text until the field is translated again.
 */
export function clearStaleTranslations(
  model: string,
  existing: object | null,
  data: object
): Record<string, unknown> {
  if (!existing) return {};
  const before = existing as Record<string, unknown>;
  const after = data as Record<string, unknown>;
  return Object.fromEntries(
    (TRANSLATED_FIELDS[model] ?? [])
      .filter(
        (field) =>
          after[field] !== undefined && canonical(after[field]) !== canonical(before[field])
      )
      .map((field) => [`${field}Ja`, emptyValue(field)])
  );
}
