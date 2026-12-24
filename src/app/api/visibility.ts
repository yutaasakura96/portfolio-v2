import { requireAuthOrApiKey } from "@/app/api/auth";
import { NextRequest } from "next/server";

/**
 * Build the `visible` filter for a public list route from `?visible=`.
 * Anonymous callers only ever get visible rows: every value other than "true"
 * requires auth, so an unrecognised value can never expose hidden rows.
 */
export async function getVisibleFilter(request: NextRequest): Promise<{ visible?: boolean }> {
  const visible = request.nextUrl.searchParams.get("visible") ?? "true";
  if (visible === "true") return { visible: true };

  await requireAuthOrApiKey(request);
  return visible === "all" ? {} : { visible: false };
}
