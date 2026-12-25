import { requireAuth } from "@/app/api/auth";
import { ApiError, ErrorCodes, withErrorHandler } from "@/lib/errors";
import { prisma } from "@/lib/prisma-client";
import { getClientIp, rateLimit } from "@/lib/rate-limit";
import {
  aboutItem,
  blogPostItem,
  cleanTranslation,
  educationItem,
  experienceItem,
  heroItem,
  projectItem,
  settingsItem,
  TRANSLATION_RULES,
  translationProblems,
  type TranslationItem,
} from "@/lib/translation";
import { TRANSLATION_TARGETS, type TranslationTarget } from "@/lib/validations/translation";
import { revalidatePath } from "next/cache";
import { NextRequest } from "next/server";
import { z } from "zod";

type TranslationCountKey =
  "hero" | "about" | "settings" | "projects" | "blog" | "experience" | "education";
type TranslationCounts = Record<TranslationCountKey, number>;

const translationRequestSchema = z.object({
  target: z.enum(TRANSLATION_TARGETS),
  id: z.string().optional(),
});

const SYSTEM_PROMPT = `${TRANSLATION_RULES}

## Output format
Return ONLY valid JSON with the exact same keys as the input. No markdown fences. No explanation.`;

type AnthropicResponse = {
  content?: Array<{
    type: string;
    text?: string;
  }>;
};

type TranslationPlan = {
  projectIds: string[];
  blogPostIds: string[];
};

function emptyCounts(): TranslationCounts {
  return {
    hero: 0,
    about: 0,
    settings: 0,
    projects: 0,
    blog: 0,
    experience: 0,
    education: 0,
  };
}

async function callHaiku(apiKey: string, input: unknown, maxTokens = 4096): Promise<unknown> {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: maxTokens,
      system: [
        {
          type: "text",
          text: SYSTEM_PROMPT,
          cache_control: { type: "ephemeral" },
        },
      ],
      messages: [
        {
          role: "user",
          content: `Translate this JSON to Japanese:\n${JSON.stringify(input)}`,
        },
      ],
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    console.error("Anthropic API error:", response.status, errorBody);
    throw new Error(`Anthropic API returned ${response.status}`);
  }

  const result = (await response.json()) as AnthropicResponse;
  const text = result.content?.find((b: { type: string }) => b.type === "text")?.text;
  if (!text) throw new Error("No text in Anthropic response");

  const cleaned = text.replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch (error) {
    const firstJsonChar = cleaned.search(/[\[{]/);
    const lastObjectChar = cleaned.lastIndexOf("}");
    const lastArrayChar = cleaned.lastIndexOf("]");
    const lastJsonChar = Math.max(lastObjectChar, lastArrayChar);

    if (firstJsonChar >= 0 && lastJsonChar > firstJsonChar) {
      return JSON.parse(cleaned.slice(firstJsonChar, lastJsonChar + 1));
    }

    throw error;
  }
}

async function getTranslationPlan(): Promise<TranslationPlan> {
  const [projects, posts] = await Promise.all([
    prisma.project.findMany({
      where: { status: "PUBLISHED" },
      orderBy: [{ displayOrder: "asc" }, { updatedAt: "desc" }],
      select: { id: true },
    }),
    prisma.blogPost.findMany({
      where: { status: "PUBLISHED" },
      orderBy: [{ publishedAt: "desc" }, { updatedAt: "desc" }],
      select: { id: true },
    }),
  ]);

  return {
    projectIds: projects.map((project) => project.id),
    blogPostIds: posts.map((post) => post.id),
  };
}

/**
 * Saves a reply. Returns 0, without writing, when a field is missing or unusable, or
 * when the English text was edited while the model was working.
 */
async function saveReply(item: TranslationItem, raw: unknown): Promise<number> {
  const problems = translationProblems(raw, item);
  if (problems.length > 0) {
    console.error(`Incomplete translation for ${item.target} ${item.id}: ${problems.join("; ")}`);
    return 0;
  }
  return item.save(cleanTranslation(raw, item));
}

async function translateHero(apiKey: string): Promise<number> {
  const hero = await prisma.hero.findFirst();
  if (!hero) return 0;

  try {
    const item = heroItem(hero);
    const { ctaLabels, ...source } = item.source;
    const raw = await callHaiku(apiKey, source);
    let translatedLabels: unknown[] = [];
    if (ctaLabels.length > 0) {
      const reply = (await callHaiku(apiKey, { labels: ctaLabels })) as { labels?: unknown } | null;
      if (Array.isArray(reply?.labels)) translatedLabels = reply.labels;
    }
    // A label that did not come back stays in English.
    const labels = (ctaLabels as string[]).map((label, i) => {
      const translated = translatedLabels[i];
      return typeof translated === "string" && translated.trim() ? translated : label;
    });
    return await saveReply(item, {
      ...(raw as object),
      ctaLabels: labels,
    });
  } catch (e) {
    console.error("Failed to translate hero:", e);
    return 0;
  }
}

async function translateAbout(apiKey: string): Promise<number> {
  const about = await prisma.aboutPage.findUnique({ where: { id: "default" } });
  if (!about) return 0;

  try {
    const item = aboutItem(about);
    return await saveReply(item, await callHaiku(apiKey, item.source));
  } catch (e) {
    console.error("Failed to translate about:", e);
    return 0;
  }
}

async function translateSettings(apiKey: string): Promise<number> {
  const settings = await prisma.siteSettings.findUnique({ where: { id: "default" } });
  if (!settings) return 0;
  if (!settings.siteDescription) {
    // Nothing to translate: drop a copy left over from a removed description.
    if (!settings.siteDescriptionJa) return 0;
    await prisma.siteSettings.update({
      where: { id: "default" },
      data: { siteDescriptionJa: null },
    });
    return 1;
  }

  try {
    const item = settingsItem(settings);
    return await saveReply(item, await callHaiku(apiKey, item.source));
  } catch (e) {
    console.error("Failed to translate settings:", e);
    return 0;
  }
}

async function translateProject(apiKey: string, id: string): Promise<number> {
  const project = await prisma.project.findFirst({ where: { id, status: "PUBLISHED" } });
  if (!project) return 0;

  try {
    const item = projectItem(project);
    return await saveReply(item, await callHaiku(apiKey, item.source));
  } catch (e) {
    console.error(`Failed to translate project ${project.slug}:`, e);
    return 0;
  }
}

async function translateBlogPost(apiKey: string, id: string): Promise<number> {
  const post = await prisma.blogPost.findFirst({ where: { id, status: "PUBLISHED" } });
  if (!post) return 0;

  try {
    const item = blogPostItem(post);
    const maxTokens = post.content.length > 3000 ? 8192 : 4096;
    return await saveReply(item, await callHaiku(apiKey, item.source, maxTokens));
  } catch (e) {
    console.error(`Failed to translate blog post ${post.slug}:`, e);
    return 0;
  }
}

/** Translates several rows in one call. Replies are matched to rows by id. */
async function translateList(
  apiKey: string,
  items: TranslationItem[],
  maxTokens?: number
): Promise<number> {
  if (items.length === 0) return 0;

  try {
    const input = items.map(({ id, source }) => ({ id, ...source }));
    const raw = await callHaiku(apiKey, input, maxTokens);
    const replies = new Map(
      (Array.isArray(raw) ? raw : [])
        .filter((reply) => typeof reply?.id === "string")
        .map((reply) => [reply.id, reply])
    );
    let count = 0;
    for (const item of items) count += await saveReply(item, replies.get(item.id));
    return count;
  } catch (e) {
    console.error(`Failed to translate ${items[0].target}:`, e);
    return 0;
  }
}

async function translateExperience(apiKey: string): Promise<number> {
  const experiences = await prisma.experience.findMany({ where: { visible: true } });
  return translateList(apiKey, experiences.map(experienceItem), 8192);
}

async function translateEducation(apiKey: string): Promise<number> {
  const educations = await prisma.education.findMany({ where: { visible: true } });
  return translateList(apiKey, educations.map(educationItem));
}

async function translateTarget(
  apiKey: string,
  target: TranslationTarget,
  id?: string
): Promise<TranslationCounts> {
  const counts = emptyCounts();

  switch (target) {
    case "hero":
      counts.hero = await translateHero(apiKey);
      break;
    case "about":
      counts.about = await translateAbout(apiKey);
      break;
    case "settings":
      counts.settings = await translateSettings(apiKey);
      break;
    case "project":
      if (!id) {
        throw new ApiError("Project id is required", 400, ErrorCodes.VALIDATION_ERROR);
      }
      counts.projects = await translateProject(apiKey, id);
      break;
    case "blogPost":
      if (!id) {
        throw new ApiError("Blog post id is required", 400, ErrorCodes.VALIDATION_ERROR);
      }
      counts.blog = await translateBlogPost(apiKey, id);
      break;
    case "experience":
      counts.experience = await translateExperience(apiKey);
      break;
    case "education":
      counts.education = await translateEducation(apiKey);
      break;
  }

  return counts;
}

export const GET = withErrorHandler(async () => {
  await requireAuth();

  const plan = await getTranslationPlan();

  return Response.json({ data: plan });
});

export const POST = withErrorHandler(async (request: NextRequest) => {
  await requireAuth();

  const body = await request.json().catch(() => null);
  const parsed = translationRequestSchema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError(
      "Validation error",
      400,
      ErrorCodes.VALIDATION_ERROR,
      parsed.error.flatten()
    );
  }

  const ip = getClientIp(request);
  const rlResult = await rateLimit(`translate:${ip}`, 60, 60 * 1000);
  if (!rlResult.success) {
    throw new ApiError("Please wait before translating again", 429, ErrorCodes.RATE_LIMIT_EXCEEDED);
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new ApiError(
      "Translation is not configured (missing ANTHROPIC_API_KEY)",
      503,
      ErrorCodes.INTERNAL_ERROR
    );
  }

  const counts = await translateTarget(apiKey, parsed.data.target, parsed.data.id);

  revalidatePath("/", "layout");

  return Response.json({ data: counts });
});
