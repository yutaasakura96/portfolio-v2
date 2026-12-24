import { ApiError, ErrorCodes } from "@/lib/errors";

import type { ImportMode } from "./types";

/**
 * Picks the stored row that an import row refers to. Query with `take: 2`: names
 * are not unique in the database, and updating an arbitrary match could overwrite
 * and publish a hidden row.
 */
export function pickImportMatch<T>(matches: T[], mode: ImportMode): T | null {
  if (mode === "upsert" && matches.length > 1) {
    throw new ApiError(
      "More than one stored record matches an import row. Resolve the duplicate first.",
      409,
      ErrorCodes.CONFLICT
    );
  }
  return matches[0] ?? null;
}
