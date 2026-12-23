import { tool } from "@openai/agents";
import { tavily } from "@tavily/core";
import { z } from "zod";
import type { TavilySearch } from "./webSearch.js";

/** Pictures from the web, shown in the answer (specs/chat-images.md). */

export const IMAGE_SEARCH_TOOL_NAME = "image_search";
const MAX_IMAGES_FOUND = 8;
const TIMEOUT_MS = 15_000;

const parameters = z
  .object({ query: z.string().trim().min(1).max(200).describe("What the picture must show, in English, 2 to 8 words, with brand, model, color or place when the user named them.") })
  .strict();

type Found = { url?: unknown; description?: unknown };

export function createImageSearchTool(options: { apiKey?: string | undefined; search?: TavilySearch | undefined }) {
  return tool({
    name: IMAGE_SEARCH_TOOL_NAME,
    description:
      "Finds pictures on the public web. Use it only when the user wants to see or get pictures from the internet. " +
      "Returns addresses with a description of each. Show the fitting ones in your answer as Markdown images, one per line: ![short caption](address). " +
      "Use only addresses of this result, never one you write yourself. Choose by the description; when none fits, search once more with other words, " +
      "and when still none fits, say so. You have not seen the pictures, so do not describe details the description does not give.",
    parameters,
    execute: async ({ query }: z.infer<typeof parameters>): Promise<string> => {
      const search = options.search ?? (options.apiKey ? tavily({ apiKey: options.apiKey }).search : undefined);
      if (search === undefined) return "Error: image search is not configured.";
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const response = await Promise.race([
          search(query, { includeImages: true, includeImageDescriptions: true, maxResults: 5 }),
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS);
          }),
        ]);
        const lines = ((response as { images?: Found[] }).images ?? [])
          .filter((image): image is Found & { url: string } => typeof image.url === "string" && /^https:\/\/[^\s()<>]+$/u.test(image.url))
          .slice(0, MAX_IMAGES_FOUND)
          .map((image, at) => `${at + 1}. ${image.url}\n   ${String(image.description ?? "no description").replace(/\s+/gu, " ").slice(0, 200)}`);
        return lines.length === 0 ? `No pictures found for "${query}".` : lines.join("\n");
      } catch {
        return "Error: the image search failed.";
      } finally {
        clearTimeout(timer);
      }
    },
    errorFunction: () => "Error: the image search failed.",
  });
}
