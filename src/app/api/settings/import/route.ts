import { requireAuth } from "@/app/api/auth";
import { ApiError, ErrorCodes, withErrorHandler } from "@/lib/errors";
import { entityConfigs } from "@/lib/import-export";
import { prisma } from "@/lib/prisma-client";
import { getClientIp, rateLimit } from "@/lib/rate-limit";
import { clearStaleTranslations } from "@/lib/stale-translations";
import { revalidatePath } from "next/cache";
import { NextRequest } from "next/server";

const config = entityConfigs.settings;

export const POST = withErrorHandler(async (request: NextRequest) => {
  await requireAuth();

  const rl = await rateLimit(getClientIp(request), 10, 60_000);
  if (!rl.success) {
    throw new ApiError("Rate limit exceeded", 429, ErrorCodes.RATE_LIMIT_EXCEEDED);
  }

  const body = await request.json();
  const parsed = config.importSchema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError(
      "Validation error",
      400,
      ErrorCodes.VALIDATION_ERROR,
      parsed.error.flatten()
    );
  }

  const existing = await prisma.siteSettings.findFirst();
  const id = existing?.id ?? "default";

  await prisma.siteSettings.upsert({
    where: { id },
    create: { id, ...(parsed.data as Record<string, unknown>) } as never,
    update: {
      ...(parsed.data as object),
      ...clearStaleTranslations("siteSettings", existing, parsed.data as object),
    } as never,
  });

  // The shared layout shows the settings, so every public page is affected.
  revalidatePath("/", "layout");

  return Response.json({ data: { created: 0, updated: 1, skipped: 0 } });
});
