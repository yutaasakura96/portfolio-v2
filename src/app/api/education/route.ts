import { requireAuthOrApiKey } from "@/app/api/auth";
import { getVisibleFilter } from "@/app/api/visibility";
import { ApiError, ErrorCodes, withErrorHandler } from "@/lib/errors";
import { Prisma, prisma } from "@/lib/prisma-client";
import { educationCreateSchema } from "@/lib/validations/education";
import { revalidatePath } from "next/cache";
import { NextRequest } from "next/server";

export const GET = withErrorHandler(async (request: NextRequest) => {
  const where: Prisma.EducationWhereInput = await getVisibleFilter(request);

  const education = await prisma.education.findMany({
    where,
    orderBy: { displayOrder: "asc" },
  });

  return Response.json({ data: education, meta: { total: education.length } });
});

export const POST = withErrorHandler(async (request: NextRequest) => {
  await requireAuthOrApiKey(request);

  const body = await request.json();
  const parsed = educationCreateSchema.safeParse(body);

  if (!parsed.success) {
    throw new ApiError(
      "Validation error",
      400,
      ErrorCodes.VALIDATION_ERROR,
      parsed.error.flatten()
    );
  }

  const education = await prisma.education.create({
    data: { ...parsed.data, field: parsed.data.field ?? "" },
  });

  revalidatePath("/about");

  return Response.json({ data: education }, { status: 201 });
});
