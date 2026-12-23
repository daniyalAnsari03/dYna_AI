import { tool } from "@openai/agents";
import {
  TavilyRequestError,
  tavily,
  type TavilySearchFuncton,
  type TavilySearchResponse,
} from "@tavily/core";
import { z } from "zod";

/**
 * `web_search` function tool (E0.5).
 *
 * The tool never throws: every failure becomes a short text result starting
 * with "Error:" that the model can see, so the run keeps going (see
 * specs/engine-core.md, "E0.5"). The API key and the provider's raw message
 * are never part of any error text.
 */

export const WEB_SEARCH_TOOL_NAME = "web_search";
export const MAX_QUERY_CHARS = 300;
export const MAX_RESULTS = 8;
export const DEFAULT_MAX_RESULTS = 5;
export const MAX_SNIPPET_CHARS = 1200;
export const MAX_TOTAL_CHARS = 9000;
export const WEB_SEARCH_TIMEOUT_MS = 15_000;

/** Official Tavily client search function (the seam the tests replace). */
export type TavilySearch = TavilySearchFuncton;

/** One result row; the package keeps this type local, so derive it. */
export type TavilySearchResult = TavilySearchResponse["results"][number];

/** Plan A6.1 description: what it does, when to use, when NOT to use, what it returns. */
export const WEB_SEARCH_DESCRIPTION =
  "Searches the public web and returns the top results. Use it when you need " +
  "a current fact, a recent number or a source URL that is not in the " +
  "supplied material. Do not use it for facts already in the supplied " +
  "material, for opinions, for math, for questions about dYna itself, or to " +
  "look up private data. If the results miss a part (one of several prices, a " +
  "newer date), search once more for exactly that part with other words. " +
  "Returns up to 8 results, each with title, URL and the matching part of the " +
  "page; a text that ends in '...' was cut, so a value that is not written " +
  "there in full is not known. Returns 'Error: …' if search is off or fails.";

export const webSearchParameters = z
  .object({
    query: z
      .string()
      .trim()
      .min(1)
      .max(MAX_QUERY_CHARS)
      .describe(
        "Search words, 3 to 8 words, no full sentences. Include the place and year when they matter, e.g. 'Pakistan EV market size 2025'.",
      ),
    max_results: z
      .number()
      .int()
      .min(1)
      .max(MAX_RESULTS)
      .default(DEFAULT_MAX_RESULTS)
      .describe("How many results to return. Default 5. Use 3 for a single fact."),
  })
  .strict();

export type WebSearchInput = z.infer<typeof webSearchParameters>;

export type WebSearchToolOptions = {
  /** TAVILY_API_KEY; when absent the tool answers "not configured". */
  apiKey?: string;
  /** Test seam; defaults to the real Tavily client when an apiKey exists. */
  search?: TavilySearch;
  /** Request timeout in ms; defaults to 15 s (test seam). */
  timeoutMs?: number;
};

class WebSearchTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Web search timed out after ${timeoutMs}ms.`);
    this.name = "WebSearchTimeoutError";
  }
}

/** Rejects with a timeout error when the promise takes longer than `timeoutMs`. */
function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new WebSearchTimeoutError(timeoutMs));
    }, timeoutMs);
    timer.unref();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** Collapses whitespace and caps one snippet at MAX_SNIPPET_CHARS chars. */
export function truncateSnippet(
  text: string,
  limit = MAX_SNIPPET_CHARS,
): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (collapsed.length <= limit) return collapsed;
  const cut = collapsed.slice(0, limit);
  // never in the middle of a word or number: half a price looks like a price
  const space = /\s/.test(collapsed.charAt(limit)) ? -1 : cut.lastIndexOf(" ");
  // " ..." after a whole word, "..." right behind a word that had to be cut
  if (space > limit * 0.5) return `${cut.slice(0, space).trimEnd()} ...`;
  return `${cut.trimEnd()}${/\s/.test(collapsed.charAt(limit)) ? " " : ""}...`;
}

function formatBlock(index: number, result: TavilySearchResult): string {
  const title = truncateSnippet(result.title, 200) || "(untitled)";
  return (
    `${index}. ${title}\n` +
    `   URL: ${truncateSnippet(result.url, 500)}\n` +
    `   ${truncateSnippet(result.content)}`
  );
}

/**
 * Compact text list of {title, url, snippet}: snippet <= 500 chars and total
 * <= ~6000 chars, with a truncation marker when results had to be dropped.
 */
export function formatSearchResults(
  query: string,
  results: readonly TavilySearchResult[],
): string {
  if (results.length === 0) {
    return `No web results found for "${query}".`;
  }

  const blocks: string[] = [];
  let total = 0;
  for (const result of results) {
    const block = formatBlock(blocks.length + 1, result);
    const extra = blocks.length === 0 ? block.length : block.length + 2;
    if (total + extra > MAX_TOTAL_CHARS) {
      break;
    }
    blocks.push(block);
    total += extra;
  }

  const text =
    blocks.length > 0 ? blocks.join("\n\n") : formatBlock(1, results[0]);
  const withMarker =
    blocks.length < results.length ? `${text}\n\n[results truncated]` : text;
  return withMarker.length <= MAX_TOTAL_CHARS
    ? withMarker
    : truncateSnippet(withMarker, MAX_TOTAL_CHARS - 4);
}

/**
 * Maps any failure to a short model-visible "Error: ..." text. Provider
 * messages and keys are intentionally dropped: only an HTTP status can show.
 */
export function describeWebSearchError(error: unknown): string {
  if (error instanceof WebSearchTimeoutError) {
    return "Error: web search timed out.";
  }
  if (error instanceof TavilyRequestError) {
    if (error.status === 401 || error.status === 403) {
      return `Error: web search authentication failed (HTTP ${error.status}). Check TAVILY_API_KEY.`;
    }
    return `Error: web search request failed (HTTP ${error.status}).`;
  }
  return "Error: web search failed.";
}

/**
 * Builds the `web_search` tool bound to one API key (or none). Gating is the
 * registry's job: this factory is only called when "Web search" is enabled.
 */
export function createWebSearchTool(options: WebSearchToolOptions = {}) {
  const apiKey = options.apiKey;
  const timeoutMs = options.timeoutMs ?? WEB_SEARCH_TIMEOUT_MS;
  const search: TavilySearch | undefined =
    options.search ??
    (apiKey === undefined ? undefined : tavily({ apiKey }).search);

  return tool({
    name: WEB_SEARCH_TOOL_NAME,
    description: WEB_SEARCH_DESCRIPTION,
    parameters: webSearchParameters,
    execute: async (input: WebSearchInput): Promise<string> => {
      if (search === undefined) {
        return "Error: web search is not configured";
      }
      try {
        const response: TavilySearchResponse = await withTimeout(
          search(input.query, {
            maxResults: input.max_results,
            searchDepth: "basic",
            includeAnswer: false,
            timeout: timeoutMs,
          }),
          timeoutMs,
        );
        return formatSearchResults(input.query, response.results);
      } catch (error) {
        return describeWebSearchError(error);
      }
    },
    // SDK-level failures (e.g. invalid input) keep the same visible shape.
    errorFunction: () => "Error: web search failed.",
  });
}
