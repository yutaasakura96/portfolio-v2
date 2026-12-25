import { Prisma, prisma } from "@/lib/prisma-client";
import type { TranslationTarget } from "@/lib/validations/translation";
import { createHash } from "crypto";
import type {
  AboutPage,
  BlogPost,
  Education,
  Experience,
  Hero,
  Project,
  SiteSettings,
} from "../../generated/prisma/client";

/** The Japanese hero headline is fixed, not translated from the English one. */
export const HERO_HEADLINE_JA = "朝倉優太です！";

/** Rules for anyone who translates the site: the Haiku route and Claude over MCP. */
export const TRANSLATION_RULES = `You are translating a personal portfolio website from English to Japanese.

## Owner
- English name: Yuta Asakura
- Japanese name (kanji): 朝倉優太 — ALWAYS use this exact kanji. Never use 雄太, 悠太, or other variants.
- The hero headline is always ${HERO_HEADLINE_JA}

## Company name mappings (use the Japanese form when the English name appears)
- "Sogo & Seibu" / "Sogo & Seibu Co., Ltd." → 株式会社そごう・西武
- "HCLTech" → 株式会社エイチシーエルジャパン
- "TierLine Inc." → 株式会社ティアライン
- "Watanabe Construction Industry Co." → 株式会社渡部建設工業
- "AMA University" → AMA University (keep in English)
- "Le Wagon Tokyo" → Le Wagon Tokyo (keep in English)
- "Southville International School and Colleges" → Southville International School and Colleges (keep in English)

## Translation rules
- Write natural, professional Japanese suitable for a portfolio site. Avoid stiff machine-translation tone.
- Use です/ます form (polite style) for descriptions and bios.
- Preserve all Markdown formatting, HTML tags, URLs, and code blocks exactly as-is.
- Keep technical terms in English: AWS, Next.js, TypeScript, React, Spring Boot, Docker, PostgreSQL, Prisma, etc.
- Keep certification names, degree program names, and institution names in English unless a well-known Japanese form exists.
- For job titles, translate the role but keep company names in their Japanese form from the mappings above.`;

type Text = string | string[];
export type TranslationFields = Record<string, Text>;

/** One row of the site with its English text and a way to store the Japanese. */
export interface TranslationItem {
  target: TranslationTarget;
  id: string;
  label: string;
  /** English text by field. Empty fields are "" or []. */
  source: TranslationFields;
  /** Japanese text stored now, by the same fields. */
  current: TranslationFields;
  /** Longest Japanese text allowed, where it differs from the default. */
  limits: Record<string, number>;
  /**
   * Writes a translation that passed `translationProblems`. The write matches only
   * while the English text is still `source`, so removed text cannot come back in
   * Japanese. Returns the number of rows written: 0 means the English changed.
   */
  save: (translation: TranslationFields) => Promise<number>;
}

const DEFAULT_MAX_LENGTH = 10_000;

const text = (fields: TranslationFields, key: string) => fields[key] as string;
const list = (fields: TranslationFields, key: string) => fields[key] as string[];

/** Conditions that match a row only while these fields are unchanged. */
function sameSource<T extends { id: string }, K extends keyof T>(row: T, fields: K[]) {
  const where = { id: row.id } as Pick<T, K> & { id: string };
  for (const field of fields) where[field] = row[field] as (typeof where)[K];
  return where;
}

export function heroItem(hero: Hero): TranslationItem {
  const buttons = Array.isArray(hero.ctaButtons)
    ? (hero.ctaButtons as Array<Record<string, unknown> & { label: string }>)
    : null;
  const buttonsJa = Array.isArray(hero.ctaButtonsJa)
    ? (hero.ctaButtonsJa as Array<{ label: string }>)
    : [];
  return {
    target: "hero",
    id: hero.id,
    label: "Hero",
    source: {
      headline: hero.headline,
      subheadline: hero.subheadline ?? "",
      bio: hero.bio,
      ctaLabels: buttons?.map((button) => button.label) ?? [],
    },
    current: {
      headline: hero.headlineJa ?? "",
      subheadline: hero.subheadlineJa ?? "",
      bio: hero.bioJa ?? "",
      ctaLabels: buttonsJa.map((button) => button.label),
    },
    limits: { headline: 200, subheadline: 300 },
    save: async (ja) => {
      // The button labels are JSON, so compare the edit time instead of the text.
      const { count } = await prisma.hero.updateMany({
        where: { id: hero.id, updatedAt: hero.updatedAt },
        data: {
          headlineJa: HERO_HEADLINE_JA,
          subheadlineJa: text(ja, "subheadline") || null,
          bioJa: text(ja, "bio"),
          ctaButtonsJa: buttons
            ? (buttons.map((button, i) => ({
                ...button,
                label: list(ja, "ctaLabels")[i],
              })) as unknown as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        },
      });
      return count;
    },
  };
}

export function aboutItem(about: AboutPage): TranslationItem {
  return {
    target: "about",
    id: about.id,
    label: "About page",
    source: {
      heading: about.heading,
      subheading: about.subheading,
      profileTitle: about.profileTitle ?? "",
      introHeadline: about.introHeadline ?? "",
      introBio: about.introBio ?? "",
    },
    current: {
      heading: about.headingJa ?? "",
      subheading: about.subheadingJa ?? "",
      profileTitle: about.profileTitleJa ?? "",
      introHeadline: about.introHeadlineJa ?? "",
      introBio: about.introBioJa ?? "",
    },
    limits: { heading: 200, subheading: 500, profileTitle: 150, introHeadline: 200 },
    save: async (ja) => {
      const { count } = await prisma.aboutPage.updateMany({
        where: sameSource(about, [
          "heading",
          "subheading",
          "profileTitle",
          "introHeadline",
          "introBio",
        ]),
        data: {
          headingJa: text(ja, "heading"),
          subheadingJa: text(ja, "subheading"),
          profileTitleJa: text(ja, "profileTitle") || null,
          introHeadlineJa: text(ja, "introHeadline") || null,
          introBioJa: text(ja, "introBio") || null,
        },
      });
      return count;
    },
  };
}

export function settingsItem(settings: SiteSettings): TranslationItem {
  return {
    target: "settings",
    id: settings.id,
    label: "Site description",
    source: { siteDescription: settings.siteDescription ?? "" },
    current: { siteDescription: settings.siteDescriptionJa ?? "" },
    limits: { siteDescription: 500 },
    save: async (ja) => {
      const { count } = await prisma.siteSettings.updateMany({
        where: sameSource(settings, ["siteDescription"]),
        data: { siteDescriptionJa: text(ja, "siteDescription") || null },
      });
      return count;
    },
  };
}

export function projectItem(project: Project): TranslationItem {
  return {
    target: "project",
    id: project.id,
    label: project.title,
    source: {
      title: project.title,
      shortDescription: project.shortDescription,
      description: project.description ?? "",
      problem: project.problem ?? "",
      solution: project.solution ?? "",
      role: project.role ?? "",
    },
    current: {
      title: project.titleJa ?? "",
      shortDescription: project.shortDescriptionJa ?? "",
      description: project.descriptionJa ?? "",
      problem: project.problemJa ?? "",
      solution: project.solutionJa ?? "",
      role: project.roleJa ?? "",
    },
    limits: { title: 200, shortDescription: 500 },
    save: async (ja) => {
      const { count } = await prisma.project.updateMany({
        where: sameSource(project, [
          "title",
          "shortDescription",
          "description",
          "problem",
          "solution",
          "role",
        ]),
        data: {
          titleJa: text(ja, "title"),
          shortDescriptionJa: text(ja, "shortDescription"),
          descriptionJa: text(ja, "description") || null,
          problemJa: text(ja, "problem") || null,
          solutionJa: text(ja, "solution") || null,
          roleJa: text(ja, "role") || null,
        },
      });
      return count;
    },
  };
}

export function blogPostItem(post: BlogPost): TranslationItem {
  return {
    target: "blogPost",
    id: post.id,
    label: post.title,
    source: { title: post.title, content: post.content, excerpt: post.excerpt },
    current: {
      title: post.titleJa ?? "",
      content: post.contentJa ?? "",
      excerpt: post.excerptJa ?? "",
    },
    limits: { title: 200, content: 50_000, excerpt: 500 },
    save: async (ja) => {
      const { count } = await prisma.blogPost.updateMany({
        where: sameSource(post, ["title", "content", "excerpt"]),
        data: {
          titleJa: text(ja, "title"),
          contentJa: text(ja, "content"),
          excerptJa: text(ja, "excerpt"),
        },
      });
      return count;
    },
  };
}

export function experienceItem(experience: Experience): TranslationItem {
  const { id, role, description, highlights } = experience;
  return {
    target: "experience",
    id,
    label: `${role}, ${experience.company}`,
    source: { role, description, highlights },
    current: {
      role: experience.roleJa ?? "",
      description: experience.descriptionJa ?? "",
      highlights: experience.highlightsJa,
    },
    limits: {},
    save: async (ja) => {
      const { count } = await prisma.experience.updateMany({
        where: { id, role, description, highlights: { equals: highlights } },
        data: {
          roleJa: text(ja, "role"),
          descriptionJa: text(ja, "description"),
          highlightsJa: list(ja, "highlights"),
        },
      });
      return count;
    },
  };
}

export function educationItem(education: Education): TranslationItem {
  return {
    target: "education",
    id: education.id,
    label: `${education.degree}, ${education.institution}`,
    source: { degree: education.degree, achievements: education.achievements ?? "" },
    current: { degree: education.degreeJa ?? "", achievements: education.achievementsJa ?? "" },
    limits: {},
    save: async (ja) => {
      const { count } = await prisma.education.updateMany({
        where: sameSource(education, ["degree", "achievements"]),
        data: {
          degreeJa: text(ja, "degree"),
          achievementsJa: text(ja, "achievements") || null,
        },
      });
      return count;
    },
  };
}

/** Public rows of a target, in the order the site shows them. */
const LOADERS: Record<TranslationTarget, (id?: string) => Promise<TranslationItem[]>> = {
  hero: async (id) => (await prisma.hero.findMany({ where: { id }, take: 1 })).map(heroItem),
  about: async (id) => (await prisma.aboutPage.findMany({ where: { id } })).map(aboutItem),
  settings: async (id) => (await prisma.siteSettings.findMany({ where: { id } })).map(settingsItem),
  project: async (id) =>
    (
      await prisma.project.findMany({
        where: { id, status: "PUBLISHED" },
        orderBy: [{ displayOrder: "asc" }, { updatedAt: "desc" }],
      })
    ).map(projectItem),
  blogPost: async (id) =>
    (
      await prisma.blogPost.findMany({
        where: { id, status: "PUBLISHED" },
        orderBy: [{ publishedAt: "desc" }, { updatedAt: "desc" }],
      })
    ).map(blogPostItem),
  experience: async (id) =>
    (
      await prisma.experience.findMany({
        where: { id, visible: true },
        orderBy: { displayOrder: "asc" },
      })
    ).map(experienceItem),
  education: async (id) =>
    (
      await prisma.education.findMany({
        where: { id, visible: true },
        orderBy: { displayOrder: "asc" },
      })
    ).map(educationItem),
};

/** Items the public site shows, optionally of one target or one row of it. */
export async function loadTranslationItems(
  options: { target?: TranslationTarget; id?: string } = {}
): Promise<TranslationItem[]> {
  const targets = options.target ? [options.target] : (Object.keys(LOADERS) as TranslationTarget[]);
  const items = await Promise.all(targets.map((target) => LOADERS[target](options.id)));
  return items.flat();
}

/** True when a field with English text has no Japanese yet. */
export function isWaiting({ source, current }: TranslationItem): boolean {
  return Object.entries(source).some(([key, english]) =>
    Array.isArray(english)
      ? english.length !== current[key].length
      : english !== "" && current[key] === ""
  );
}

/** Identifies the English text a translation was made from. */
export function sourceHash({ source }: TranslationItem): string {
  return createHash("sha256").update(JSON.stringify(source)).digest("hex").slice(0, 16);
}

/**
 * What is wrong with a translation, or [] when it can be saved. Every field with
 * English text must come back, so a dropped field is an error instead of silently
 * leaving an old translation in place.
 */
export function translationProblems(
  raw: unknown,
  { source, limits }: Pick<TranslationItem, "source" | "limits">
): string[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return ["Not an object of fields"];
  const reply = raw as Record<string, unknown>;
  const problems: string[] = [];
  for (const [key, english] of Object.entries(source)) {
    if (english.length === 0) continue;
    const max = limits[key] ?? DEFAULT_MAX_LENGTH;
    const value = reply[key];
    if (Array.isArray(english)) {
      if (!Array.isArray(value) || value.length !== english.length) {
        problems.push(`${key}: must be a list of ${english.length} texts`);
        continue;
      }
      if (value.some((entry, i) => typeof entry !== "string" || (english[i] && !entry.trim()))) {
        problems.push(`${key}: has an empty entry`);
      } else if (value.some((entry) => entry.length > max)) {
        problems.push(`${key}: an entry is longer than ${max} characters`);
      }
    } else if (typeof value !== "string" || !value.trim()) {
      problems.push(`${key}: missing`);
    } else if (value.length > max) {
      problems.push(`${key}: ${value.length} characters, the limit is ${max}`);
    }
  }
  return problems;
}

/**
 * Keeps only the fields of `source`, with fields that are empty in English left
 * empty. Call it after `translationProblems` found nothing.
 */
export function cleanTranslation(
  raw: unknown,
  { source }: Pick<TranslationItem, "source">
): TranslationFields {
  const reply = raw as TranslationFields;
  return Object.fromEntries(
    Object.entries(source).map(([key, english]) => [
      key,
      english.length === 0 ? english : reply[key],
    ])
  );
}
