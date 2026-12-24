import { z } from "zod";

/** A web address. Refuses other schemes such as `javascript:` or `data:`. */
export const httpUrl = () => z.url({ protocol: /^https?$/, error: "Must be a web address" });

export const reorderSchema = z.object({
  orderedIds: z.array(z.string().min(1)).min(1),
});

export type ReorderInput = z.infer<typeof reorderSchema>;
