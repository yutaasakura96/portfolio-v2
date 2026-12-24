import { requireAuthOrApiKey } from "@/app/api/auth";
import { getVisibleFilter } from "@/app/api/visibility";
import { ApiError, ErrorCodes, withErrorHandler } from "@/lib/errors";
import { Prisma, prisma } from "@/lib/prisma-client";
import { certificationCreateSchema } from "@/lib/validations/certification";
import { revalidatePath } from "next/cache";
import { NextRequest } from "next/server";

export const GET = withErrorHandler(async (request: NextRequest) => {
  const where: Prisma.CertificationWhereInput = await getVisibleFilter(request);

  const certifications = await prisma.certification.findMany({
    where,
    orderBy: { displayOrder: "asc" },
  });

  return Response.json({
    data: certifications,
    meta: { total: certifications.length },
  });
});

export const POST = withErrorHandler(async (request: NextRequest) => {
  await requireAuthOrApiKey(request);

  const body = await request.json();
  const parsed = certificationCreateSchema.safeParse(body);

  if (!parsed.success) {
    throw new ApiError(
      "Validation error",
      400,
      ErrorCodes.VALIDATION_ERROR,
      parsed.error.flatten()
    );
  }

  const certification = await prisma.certification.create({ data: parsed.data });

  revalidatePath("/about");

  return Response.json({ data: certification }, { status: 201 });
});
