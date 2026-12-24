import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma-client";
import { requireAuthOrApiKey } from "@/app/api/auth";
import { withErrorHandler, ApiError, ErrorCodes } from "@/lib/errors";
import { skillUpdateSchema } from "@/lib/validations/skill";
import { revalidatePath } from "next/cache";

export const PUT = withErrorHandler(
  async (request: NextRequest, context: { params: Promise<{ id: string }> }) => {
    await requireAuthOrApiKey(request);
    const { id } = await context.params;

    const existing = await prisma.skill.findUnique({ where: { id } });
    if (!existing) {
      throw new ApiError("Skill not found", 404, ErrorCodes.NOT_FOUND);
    }

    const body = await request.json();
    const parsed = skillUpdateSchema.safeParse(body);

    if (!parsed.success) {
      throw new ApiError(
        "Validation error",
        400,
        ErrorCodes.VALIDATION_ERROR,
        parsed.error.flatten()
      );
    }

    const data = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined));

    const skill = await prisma.skill.update({ where: { id }, data });

    if (parsed.data.category) {
      await prisma.skillCategory.upsert({
        where: { name: parsed.data.category },
        update: {},
        create: { name: parsed.data.category, displayOrder: 0 },
      });
    }

    revalidatePath("/about");

    return Response.json({ data: skill });
  }
);

export const DELETE = withErrorHandler(
  async (request: NextRequest, context: { params: Promise<{ id: string }> }) => {
    await requireAuthOrApiKey(request);
    const { id } = await context.params;

    const existing = await prisma.skill.findUnique({ where: { id } });
    if (!existing) {
      throw new ApiError("Skill not found", 404, ErrorCodes.NOT_FOUND);
    }

    // iconUrl is supplied by the caller, so it does not prove which stored file belongs
    // to this skill. Files are deleted only through DELETE /api/upload.
    await prisma.skill.delete({ where: { id } });

    revalidatePath("/about");

    return new Response(null, { status: 204 });
  }
);
