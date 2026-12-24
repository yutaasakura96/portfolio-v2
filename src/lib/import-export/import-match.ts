import { ApiError, ErrorCodes } from "@/lib/errors";

import type { EntityConfig, ImportMode } from "./types";
import { lookupUniqueKey } from "./validation-helpers";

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

/**
 * Refuses an upsert file in which two rows would update the same stored record.
 * Otherwise a hidden and a visible row with the same key are merged, and the
 * hidden row's text becomes public.
 */
export function assertUniqueImportKeys(
  config: EntityConfig,
  items: Record<string, unknown>[],
  mode: ImportMode
): void {
  if (mode !== "upsert") return;
  const seen = new Set<string>();
  for (const item of items) {
    const key = lookupUniqueKey(config, item);
    if (!key) continue;
    const id = JSON.stringify(key);
    if (seen.has(id)) {
      throw new ApiError(
        `Two rows in the file have the same key: ${Object.values(key).join(", ")}. Resolve the duplicate first.`,
        409,
        ErrorCodes.CONFLICT
      );
    }
    seen.add(id);
  }
}
