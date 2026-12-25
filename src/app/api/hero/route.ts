import { requireAuthOrApiKey } from "@/app/api/auth";
import { deleteUnusedAsset } from "@/lib/aws/s3";
import { ApiError, ErrorCodes, withErrorHandler } from "@/lib/errors";
import { Prisma, prisma } from "@/lib/prisma-client";
import { clearStaleTranslations } from "@/lib/stale-translations";
import { heroUpdateSchema } from "@/lib/validations/hero";
import { revalidatePath } from "next/cache";
import { NextRequest } from "next/server";

export const GET = withErrorHandler(async () => {
  const hero = await prisma.hero.findFirst();

  if (!hero) {
    throw new ApiError("Hero not found", 404, ErrorCodes.NOT_FOUND);
  }

  return Response.json({ data: hero });
});

export const PUT = withErrorHandler(async (request: NextRequest) => {
  await requireAuthOrApiKey(request);

  const body = await request.json();
  const parsed = heroUpdateSchema.safeParse(body);

  if (!parsed.success) {
    throw new ApiError(
      "Validation error",
      400,
      ErrorCodes.VALIDATION_ERROR,
      parsed.error.flatten()
    );
  }

  const existingHero = await prisma.hero.findFirst();

  const hero = await prisma.hero.upsert({
    where: { id: existingHero?.id ?? "default" },
    update: {
      headline: parsed.data.headline,
      subheadline: parsed.data.subheadline,
      bio: parsed.data.bio,
      resumeUrl: parsed.data.resumeUrl,
      ctaButtons: parsed.data.ctaButtons ?? Prisma.JsonNull,
      ...clearStaleTranslations("hero", existingHero, {
        ...parsed.data,
        ctaButtons: parsed.data.ctaButtons ?? null,
      }),
    },
    create: {
      headline: parsed.data.headline,
      subheadline: parsed.data.subheadline,
      bio: parsed.data.bio,
      resumeUrl: parsed.data.resumeUrl,
      ctaButtons: parsed.data.ctaButtons ?? Prisma.JsonNull,
    },
  });

  revalidatePath("/");
  // A "resume" button opens the current resume whatever address it stores, so only
  // a plain link can still need the old file.
  await deleteUnusedAsset(existingHero?.resumeUrl, hero.resumeUrl, async (url) =>
    (parsed.data.ctaButtons ?? []).some((b) => b.type !== "resume" && b.url === url)
  );

  return Response.json({ data: hero });
});
