/**
 * Last checks on the words the user gets. They do not depend on the model:
 * no empty answer, no answer that is said twice, addresses as they were given.
 */

export const EMPTY_ANSWER_MESSAGE =
  "Your last message to the user was empty. Write it now, in the user's language: what was done or found, from the results above, " +
  "and what the user has to know. No tools, nothing about this note.";

const wordsOf = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

/**
 * One reply of the model can hold two messages; their words arrive without a
 * space between them. When the first says the same as the second, only the
 * second stays, otherwise both are paragraphs.
 */
export function joinedAnswer(text: string, last: unknown): string {
  if (typeof last !== "string") return text;
  const end = last.trim();
  const whole = text.trimEnd();
  if (end === "" || whole === end || !whole.endsWith(end)) return text;
  const start = whole.slice(0, whole.length - end.length);
  // words from before a tool call already stand in their own paragraph
  if (start.trim() === "" || /\n\s*$/u.test(start)) return text;
  const first = wordsOf(start);
  const second = wordsOf(end);
  const same = [...first].filter((word) => second.has(word)).length;
  return first.size > 0 && same / first.size >= 0.6 ? end : `${start.trimEnd()}\n\n${end}`;
}

const ADDRESS = /[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/gu;

export function addressesIn(text: string): string[] {
  return text.match(ADDRESS) ?? [];
}

/** Writes an address the way the user or the tool wrote it, the last one first. */
export function withKnownAddresses(text: string, known: readonly string[]): string {
  if (known.length === 0) return text;
  return text.replace(ADDRESS, (found) => {
    const same = known.filter((entry) => entry.toLowerCase() === found.toLowerCase());
    return same.length === 0 || same.includes(found) ? found : same[same.length - 1]!;
  });
}

/** Roman Urdu is written with Latin letters, so its sentences end with a Latin full stop. */
export function withLatinStops(text: string): string {
  return /[\u0620-\u064A\u0671-\u06D3\u0900-\u0963\u0970-\u097F]/u.test(text) ? text : text.replace(/\s*[۔।]/gu, ".").replace(/،/gu, ",").replace(/؟/gu, "?");
}

export type ToolOutcome = { tool: string; output: string; recipients?: readonly string[] };

const ROMAN_URDU = /\b(?:hai|hay|hy|hyn|hain|hn|kr|kro|karo|krdo|kardo|krna|karna|ko|ka|ki|ke|mein|mai|nh|nhi|nahi|aap|mujhe|mjhy|yeh|batao|bhej\w*|bana\w*)\b/iu;

const ENGLISH = /\b(?:the|and|is|are|was|were|it|my|your|you|please|what|which|how|who|when|with|for|from|that|this|of|can|send|show|give|change|add)\b/giu;

/**
 * Said out loud for the model when the message is clearly English: with many
 * Roman Urdu examples around, short answers after a tool slipped into Urdu.
 */
export function englishRule(goal: string): string {
  if (ROMAN_URDU.test(goal) || /[^\u0000-\u024F\u2000-\u2BFF\u{1F000}-\u{1FAFF}]/u.test(goal)) return "";
  return new Set((goal.match(ENGLISH) ?? []).map((word) => word.toLowerCase())).size < 2 ? ""
    : "\nThis message is in English: write every sentence to the user in English, also the one before a tool call and the one after it.";
}

/**
 * The other way round: a short reply ("Pro", a confirm word) or English texts
 * of a server made an answer in a Roman Urdu chat English.
 */
export function urduRule(goal: string, earlier: readonly string[]): string {
  if (englishRule(goal) !== "" || /[\u0600-\u06FF\u0900-\u097F]/u.test(goal)) return "";
  const own = ROMAN_URDU.test(goal);
  if (!own && !ROMAN_URDU.test(earlier.slice(-4).join("\n"))) return "";
  return "\nThe user writes Roman Urdu: write every sentence in simple Roman Urdu (Latin letters), also the one before a tool call and when a result or this message is in English. Only names, ids, links and a confirm word that must be typed exactly stay as they are.";
}

/** What was done, in one sentence, when the model wrote nothing even when asked again. */
export function answerFromOutcomes(goal: string, outcomes: readonly ToolOutcome[]): string {
  const urdu = ROMAN_URDU.test(goal);
  const lines = outcomes.flatMap(({ tool, output, recipients }): string[] => {
    const failed = /^Error:/iu.test(output);
    if (tool === "send_email") {
      const to = (recipients ?? []).join(", ");
      if (/^Email sent\b|^sent\b/iu.test(output)) return [urdu ? `Email ${to} ko bhej di gayi hai.` : `The email was sent to ${to}.`];
      return [urdu ? "Email nahi bheji gayi." : "The email was not sent."];
    }
    const file = /^Created file:?\s*"?([^"\n(]+?)"?\s*(?:\(|$)/mu.exec(output)?.[1];
    if (file !== undefined) return [urdu ? `File tayyar hai: **${file}**` : `The file is ready: **${file}**`];
    if (failed && tool.startsWith("create_")) return [urdu ? "File nahi ban saki." : "The file could not be made."];
    return [];
  });
  if (lines.length > 0) return [...new Set(lines)].join("\n");
  return urdu
    ? "Is dafa mera jawab nahi ban saka. Meherbani kar ke yahi baat dobara likh dein."
    : "I could not write an answer this time. Please send the same message again.";
}
