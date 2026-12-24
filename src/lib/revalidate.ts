import { revalidatePath } from "next/cache";

/**
 * Refreshes the public page and share image of each slug, e.g. `/projects/my-project`,
 * and the sitemap. Project pages also show the titles of their neighbours, so a
 * project change refreshes all of them.
 */
export function revalidateDetailPages(prefix: string, slugs: Iterable<string>): void {
  for (const slug of new Set(slugs)) {
    revalidatePath(`${prefix}/${slug}`);
    revalidatePath(`${prefix}/${slug}/opengraph-image`);
  }
  // The route group is part of the page's cache tag: without it nothing is refreshed.
  if (prefix === "/projects") revalidatePath("/(public)/projects/[slug]", "page");
  revalidatePath("/sitemap.xml");
}
