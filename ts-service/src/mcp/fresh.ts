import type { JsonValue } from "../db/repository.js";
import type { McpTool } from "./tools.js";

/**
 * Checks of facts from a connector, made from its answers and never from
 * lists of topics: old figures, things a search missed, and a choice only the
 * user can make.
 */

export type Seen = { tool: string; text: string };

const plain = (text: string): string => text.toLowerCase().replace(/[’`´]/gu, "'").replace(/\s+/gu, " ").trim();
const words = (text: string): string[] => plain(text).replace(/'/gu, "").match(/\p{L}+|\p{N}+/gu) ?? [];
const flat = (text: string, max: number): string => {
  const line = text.replace(/\s+/gu, " ").trim();
  return line.length <= max ? line : `${line.slice(0, max)}…`;
};

/** "2,047,860" and "62", without years, single digits, links and codes such as SO-2060. */
function figures(text: string): Set<string> {
  const bare = text.replace(/https?:\/\/\S+/gu, " ").replace(/[\p{L}_][\p{L}\p{N}_]*[-_#][\p{L}\p{N}_-]+/gu, " ");
  const found = (bare.match(/\d[\d,]*(?:\.\d+)?/gu) ?? []).map((entry) => entry.replace(/,/gu, "").replace(/\.0+$/u, ""));
  return new Set(found.filter((entry) => entry.length > 1 && !/^(?:19|20)\d\d$/u.test(entry)));
}

/** The answer gives figures that only stand in results of earlier messages. */
export function repeatsOldFigures(answer: string, goal: string, earlier: readonly string[]): boolean {
  const own = figures(goal);
  const shown = [...figures(answer)].filter((entry) => !own.has(entry));
  if (shown.length === 0) return false;
  const old = figures(earlier.join("\n"));
  return shown.some((entry) => old.has(entry));
}

const says = (text: string, value: string): boolean => {
  const wanted = words(value);
  const said = words(text);
  return wanted.length > 0 && said.some((_, at) => wanted.every((word, index) => said[at + index] === word));
};

/** Names in the arguments of a search; no dates, codes, cursors or fixed choices. */
function searchedNames(tool: McpTool, args: Record<string, JsonValue>): string[] {
  const fields = (tool.input_schema.properties ?? {}) as Record<string, { enum?: unknown }>;
  return Object.entries(args).flatMap(([key, value]) => {
    if (typeof value !== "string" || fields[key]?.enum !== undefined) return [];
    const name = value.trim();
    return name.length < 4 || name.length > 80 || /[\n\r]/u.test(name) || !/\p{L}{3}/u.test(name) || (!name.includes(" ") && (/\d/u.test(name) || name.length > 25)) ? [] : [name];
  });
}

/** The smallest record around the name: a line of a text, an object of window data. */
function around(name: string, source: string): string | null {
  const wanted = plain(name);
  if (!plain(source).includes(wanted)) return null;
  const find = (value: unknown): unknown => {
    if (typeof value !== "object" || value === null) return undefined;
    const parts = Object.values(value);
    if (parts.some((part) => typeof part === "string" && plain(part) === wanted)) return value;
    for (const part of parts) {
      const found = find(part);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  try {
    const found = find(JSON.parse(source));
    if (found !== undefined) return flat(JSON.stringify(found), 300);
  } catch {
    // no JSON: a line of the text
  }
  return flat(source.split("\n").find((line) => plain(line).includes(wanted)) ?? "", 300) || null;
}

/** A line of dYna under a result that does not name what was searched; null when there is nothing to say. */
export function missedNote(tool: McpTool, args: Record<string, JsonValue>, result: string, goal: string, earlier: readonly Seen[]): string | null {
  for (const name of searchedNames(tool, args)) {
    if (plain(result).includes(plain(name))) continue;
    const said = JSON.stringify(name);
    const known = earlier.flatMap(({ tool: from, text }) => {
      const part = around(name, text);
      return part === null ? [] : [`${from} answered earlier in this chat (data): ${part.replace(/[[\]]/gu, " ")}`];
    }).slice(0, 2);
    if (known.length > 0) {
      return `[dYna: this result does not name ${said}, but ${said} exists in this connector. ${known.join(" | ")}. ` +
        "Never say that it does not exist or is not in the catalog. Answer from these values and say that the search itself did not return it; for a missing or newer value use its id or another read tool now. What no tool holds (for example stock) you name plainly as not kept there.]";
    }
    if (says(goal, name)) {
      return `[dYna: this result does not name ${said}. That is a search without a hit, no proof that it does not exist: try one other read tool that lists or reports such items now. ` +
        "When that shows nothing either, say that the search did not find it, not that it does not exist.]";
    }
  }
  return null;
}

/**
 * A change with a fixed list of choices ("pro" or "team") where the user named
 * none of them. The model is asked to put the choice to the user.
 */
export function openChoice(tool: McpTool, args: Record<string, JsonValue>, userWords: string, lastAnswer: string): string | null {
  if (tool.group !== "write") return null;
  const fields = (tool.input_schema.properties ?? {}) as Record<string, { enum?: unknown; default?: unknown; description?: unknown }>;
  for (const [key, value] of Object.entries(args)) {
    const field = fields[key];
    const options = Array.isArray(field?.enum) ? field.enum.filter((entry): entry is string => typeof entry === "string") : [];
    if (typeof value !== "string" || options.length < 2 || field?.default !== undefined || says(userWords, value)) continue;
    // "yes" to a question that named exactly this one
    const offered = options.filter((entry) => says(lastAnswer, entry));
    if (offered.length === 1 && offered[0] === value) continue;
    const about = typeof field?.description === "string" ? ` (${flat(field.description, 300)})` : "";
    return `Error: not called: the user has not chosen ${JSON.stringify(key)}, and you may not choose for them. Nothing was done. ` +
      `Ask one short question now that names every choice with its price or difference: ${options.join(", ")}${about}. ` +
      "Only when the user's own words already make this choice clear in another way, call the tool again with the same values.";
  }
  return null;
}

const LINK = /https?:\/\/[^\s<>"'`)\]]+/gu;
const LONG_LINK = 60;

function likeness(a: string, b: string): number {
  let start = 0;
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  return (start + end) / Math.max(a.length, b.length);
}

/**
 * A model that writes a long link letter by letter changes some of them, and
 * the payment page does not open. Such a link is put back as the server wrote it.
 */
export function withKnownLinks(text: string, results: readonly string[]): string {
  const known = [...new Set(results.flatMap((entry) => entry.match(LINK) ?? []))].filter((link) => link.length >= LONG_LINK);
  if (known.length === 0) return text;
  const place = (link: string) => link.split(/[?#]/u)[0]!;
  const host = (link: string) => link.split("/")[2];
  return text.replace(LINK, (found) => {
    if (found.length < LONG_LINK || known.includes(found)) return found;
    // the stop or the bold mark behind a link is no part of it
    const tail = /[.,;:!?*]+$/u.exec(found)?.[0] ?? "";
    const link = found.slice(0, found.length - tail.length);
    if (known.includes(link)) return found;
    const best = known.filter((entry) => host(entry) === host(link))
      .map((entry) => ({ entry, score: likeness(entry, link) + (place(entry) === place(link) ? 1 : 0) }))
      .sort((a, b) => b.score - a.score)[0];
    return best !== undefined && best.score >= 0.6 ? best.entry + tail : found;
  });
}
