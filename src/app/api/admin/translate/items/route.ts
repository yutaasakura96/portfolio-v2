import { requireAuthOrApiKey } from "@/app/api/auth";
import { ApiError, ErrorCodes, withErrorHandler } from "@/lib/errors";
import {
  cleanTranslation,
  isWaiting,
  loadTranslationItems,
  sourceHash,
  TRANSLATION_RULES,
  translationProblems,
} from "@/lib/translation";
import { translationJobQuerySchema, translationSaveSchema } from "@/lib/validations/translation";
import { revalidatePath } from "next/cache";
import { NextRequest } from "next/server";

/**
 * Translation done by the caller instead of the Anthropic API. The MCP server hands
 * the job to Claude, which translates on the user's own plan and saves with PUT.
 *
 * Without an id, GET returns the first item that has English text without Japanese.
 */
export const GET = withErrorHandler(async (request: NextRequest) => {
  await requireAuthOrApiKey(request);

  const parsed = translationJobQuerySchema.safeParse(
    Object.fromEntries(request.nextUrl.searchParams)
  );
  if (!parsed.success) {
    throw new ApiError(
      "Validation error",
      400,
      ErrorCodes.VALIDATION_ERROR,
      parsed.error.flatten()
    );
  }

  const items = await loadTranslationItems(parsed.data);
  const waiting = items.filter(isWaiting);
  const item = parsed.data.id ? items[0] : waiting[0];
  if (parsed.data.id && !item) {
    throw new ApiError("No public item with this id", 404, ErrorCodes.NOT_FOUND);
  }

  return Response.json({
    data: {
      waiting: waiting.length,
      rules: TRANSLATION_RULES,
      item: item
        ? {
            target: item.target,
            id: item.id,
            label: item.label,
            sourceHash: sourceHash(item),
            source: item.source,
            current: item.current,
            maxLengths: item.limits,
          }
        : null,
    },
  });
});

export const PUT = withErrorHandler(async (request: NextRequest) => {
  await requireAuthOrApiKey(request);

  const parsed = translationSaveSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    throw new ApiError(
      "Validation error",
      400,
      ErrorCodes.VALIDATION_ERROR,
      parsed.error.flatten()
    );
  }

  const { target, id, translation } = parsed.data;
  const [item] = await loadTranslationItems({ target, id });
  if (!item) throw new ApiError("No public item with this id", 404, ErrorCodes.NOT_FOUND);

  const changed = () =>
    new ApiError(
      "The English text changed. Get the job again and translate the new text.",
      409,
      ErrorCodes.CONFLICT
    );
  if (sourceHash(item) !== parsed.data.sourceHash) throw changed();

  const problems = translationProblems(translation, item);
  if (problems.length > 0) {
    throw new ApiError(
      `Translation not saved. ${problems.join("; ")}`,
      400,
      ErrorCodes.VALIDATION_ERROR,
      problems
    );
  }

  if ((await item.save(cleanTranslation(translation, item))) === 0) throw changed();

  revalidatePath("/", "layout");

  return Response.json({ data: { target, id, label: item.label } });
});
