import { requireAuthOrApiKey } from "@/app/api/auth";
import { deleteUnusedAsset } from "@/lib/aws/s3";
import { ApiError, ErrorCodes, withErrorHandler } from "@/lib/errors";
import { prisma } from "@/lib/prisma-client";
import { certificationUpdateSchema } from "@/lib/validations/certification";
import { revalidatePath } from "next/cache";
import { NextRequest } from "next/server";

/** Remove the uploaded file once no certification record uses it. */
function deleteOldFile(before: string | null, after: string | null) {
  return deleteUnusedAsset(
    before,
    after,
    async (url) => (await prisma.certification.count({ where: { certificateImage: url } })) > 0
  );
}

export const PUT = withErrorHandler(
  async (request: NextRequest, context: { params: Promise<{ id: string }> }) => {
    await requireAuthOrApiKey(request);
    const { id } = await context.params;

    const existing = await prisma.certification.findUnique({ where: { id } });
    if (!existing) {
      throw new ApiError("Certification not found", 404, ErrorCodes.NOT_FOUND);
    }

    const body = await request.json();
    const parsed = certificationUpdateSchema.safeParse(body);

    if (!parsed.success) {
      throw new ApiError(
        "Validation error",
        400,
        ErrorCodes.VALIDATION_ERROR,
        parsed.error.flatten()
      );
    }

    const data = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined));

    const certification = await prisma.certification.update({
      where: { id },
      data,
    });

    revalidatePath("/about");

    await deleteOldFile(existing.certificateImage, certification.certificateImage);

    return Response.json({ data: certification });
  }
);

export const DELETE = withErrorHandler(
  async (request: NextRequest, context: { params: Promise<{ id: string }> }) => {
    await requireAuthOrApiKey(request);
    const { id } = await context.params;

    const existing = await prisma.certification.findUnique({ where: { id } });
    if (!existing) {
      throw new ApiError("Certification not found", 404, ErrorCodes.NOT_FOUND);
    }

    await prisma.certification.delete({ where: { id } });

    revalidatePath("/about");

    await deleteOldFile(existing.certificateImage, null);

    return new Response(null, { status: 204 });
  }
);
