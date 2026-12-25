import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { apiGet, apiPut } from "../client.js";
import { ok, err } from "../types.js";

const PATH = "/api/admin/translate/items";

const target = z.enum([
  "hero",
  "about",
  "settings",
  "project",
  "blogPost",
  "experience",
  "education",
]);

export function registerTranslationTools(server: McpServer): void {
  server.tool(
    "get-translation-job",
    [
      "Get one item to translate from English to Japanese. You write the translation yourself; no translation API is called.",
      "Without an id it returns the next item with missing Japanese, and `waiting` says how many are left.",
      "Follow `rules`. Translate every non-empty field of `source`, keep list lengths and order, and stay within `maxLengths` (characters).",
      "`current` is the Japanese stored now: keep a field that is already there, unless the user asks to redo it.",
      "Then call save-translation. To translate everything, repeat until `item` is null.",
      "If a save is refused, fix what the error names. If the same item is refused twice, stop and tell the user, because this tool will return it again.",
      "Pass target and id to redo an item that already has Japanese.",
    ].join(" "),
    {
      target: target.optional().describe("Only this kind of content"),
      id: z.string().optional().describe("Row id from a list-* or get-* tool. Needs target."),
    },
    async (input) => {
      try {
        return ok(await apiGet(PATH, input));
      } catch (e) {
        return err(e);
      }
    }
  );

  server.tool(
    "save-translation",
    "Save the Japanese you wrote for an item from get-translation-job. It goes live on this environment at once. Changes only Japanese text, never English. Refused if a field is missing or too long, or if the English changed since the job was read.",
    {
      target,
      id: z.string(),
      sourceHash: z.string().describe("sourceHash of the job, unchanged"),
      translation: z
        .record(z.string(), z.union([z.string(), z.array(z.string())]))
        .describe("Japanese text under the same field names as `source`"),
    },
    async (input) => {
      try {
        return ok(await apiPut(PATH, input));
      } catch (e) {
        return err(e);
      }
    }
  );
}
