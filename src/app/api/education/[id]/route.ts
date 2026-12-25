import { requireAuthOrApiKey } from "@/app/api/auth";
import { deleteUnusedAsset } from "@/lib/aws/s3";
import { ApiError, ErrorCodes, withErrorHandler } from "@/lib/errors";
import { prisma } from "@/lib/prisma-client";
import { clearStaleTranslations } from "@/lib/stale-translations";
import { educationUpdateSchema } from "@/lib/validations/education";
import { revalidatePath } from "next/cache";
import { NextRequest } from "next/server";

/** Remove the uploaded file once no education record uses it. */
function deleteOldFile(before: string | null, after: string | null) {
  return deleteUnusedAsset(
    before,
    after,
    async (url) => (await prisma.education.count({ where: { documentUrl: url } })) > 0
  );
}

export const PUT = withErrorHandler(
  async (request: NextRequest, context: { params: Promise<{ id: string }> }) => {
    await requireAuthOrApiKey(request);
    const { id } = await context.params;

    const existing = await prisma.education.findUnique({ where: { id } });
    if (!existing) {
      throw new ApiError("Education not found", 404, ErrorCodes.NOT_FOUND);
    }

    const body = await request.json();
    const parsed = educationUpdateSchema.safeParse(body);

    if (!parsed.success) {
      throw new ApiError(
        "Validation error",
        400,
        ErrorCodes.VALIDATION_ERROR,
        parsed.error.flatten()
      );
    }

    const data = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined));

    const education = await prisma.education.update({
      where: { id },
      data: { ...data, ...clearStaleTranslations("education", existing, data) },
    });

    revalidatePath("/about");

    await deleteOldFile(existing.documentUrl, education.documentUrl);

    return Response.json({ data: education });
  }
);

export const DELETE = withErrorHandler(
  async (request: NextRequest, context: { params: Promise<{ id: string }> }) => {
    await requireAuthOrApiKey(request);
    const { id } = await context.params;

    const existing = await prisma.education.findUnique({ where: { id } });
    if (!existing) {
      throw new ApiError("Education not found", 404, ErrorCodes.NOT_FOUND);
    }

    await prisma.education.delete({ where: { id } });

    revalidatePath("/about");

    await deleteOldFile(existing.documentUrl, null);

    return new Response(null, { status: 204 });
  }
);
