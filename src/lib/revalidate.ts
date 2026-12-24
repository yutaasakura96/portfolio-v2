import { revalidatePath } from "next/cache";

/** Refreshes the public page and share image of each slug, e.g. `/projects/my-project`. */
export function revalidateDetailPages(prefix: string, slugs: Iterable<string>): void {
  for (const slug of new Set(slugs)) {
    revalidatePath(`${prefix}/${slug}`);
    revalidatePath(`${prefix}/${slug}/opengraph-image`);
  }
}
