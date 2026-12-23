import type { JsonValue, ToolCallRow } from "../db/repository.js";

/**
 * Where a chat is working: in one of the user's own servers or in the
 * database. "yes", a confirm word or "Pro" names no place, so the place of the
 * messages before it counts. It comes from the user's words and the records,
 * never from the words of an answer.
 */

export type Turn = { id: string; goal: string };
export type Place = { kind: "connector" | "database"; name: string };

const isRecord = (value: unknown): value is Record<string, JsonValue> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const words = (text: string): string[] => text.toLowerCase().replace(/['’`]/gu, "").match(/\p{L}+|\p{N}+/gu) ?? [];
/** Words that say what a thing is, not which one. */
const KIND = new Set(["mcp", "connector", "server", "database", "db", "my", "the"]);

/** "step 20" and "Step-20" both name the connector "MCP-Step-20". */
export function namedIn(goal: string, name: string): boolean {
  const all = words(name);
  const own = all.filter((word) => !KIND.has(word));
  const wanted = own.length === 0 ? all : own;
  if (wanted.join("").length < 3) return false;
  const said = words(goal);
  return said.some((_, at) => wanted.every((word, index) => said[at + index] === word));
}

/** The longest name wins, so "Step 20 Test" is not taken for "Step 20". */
function named(goal: string, places: readonly Place[]): Place | null {
  return places.filter((place) => namedIn(goal, place.name)).sort((a, b) => b.name.length - a.name.length)[0] ?? null;
}

export function workingPlace(
  goal: string,
  earlier: readonly Turn[],
  calls: readonly ToolCallRow[],
  databaseTasks: ReadonlySet<string>,
  connectors: readonly string[],
  database: string | null,
): Place | null {
  const places: Place[] = [
    ...connectors.map((name): Place => ({ kind: "connector", name })),
    ...(database === null ? [] : [{ kind: "database", name: database } satisfies Place]),
  ];
  const now = named(goal, places);
  if (now !== null) return now;
  for (const turn of [...earlier].reverse()) {
    const said = named(turn.goal, places);
    if (said !== null) return said;
    const call = calls.filter((entry) => entry.task_id === turn.id && entry.tool_name === "mcp_call")
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    const used = call !== undefined && isRecord(call.input) ? connectors.find((name) => name === (call.input as Record<string, JsonValue>).connection) : undefined;
    if (used !== undefined) return { kind: "connector", name: used };
    if (database !== null && databaseTasks.has(turn.id)) return { kind: "database", name: database };
  }
  return null;
}

const MAX_REPLY_WORDS = 6;

/** A few words right after a question or a request of dYna: they belong to it. */
export function isReply(goal: string, lastAnswer: string | undefined): boolean {
  if (lastAnswer === undefined || goal.includes("\n")) return false;
  const count = goal.trim().split(/\s+/u).length;
  if (count > MAX_REPLY_WORDS || /[?؟]/u.test(goal)) return false;
  const said = words(goal).join(" ");
  // the very words dYna asked for, for example IMPORT or "Yes, submit the draft."
  const quoted = [...lastAnswer.matchAll(/\*\*(.+?)\*\*|[“"`](.+?)[”"`]/gu)].map((match) => words(match[1] ?? match[2] ?? "").join(" "));
  return said !== "" && (quoted.includes(said) || /[?؟]/u.test(lastAnswer.slice(-400)));
}

/** Order numbers and other codes ("SO-9999") the chat has never seen: only a look can tell what they are. */
export function unseenCodes(goal: string, known: string, names: readonly string[]): string[] {
  const seen = known.toLowerCase();
  const own = names.join(" ").toLowerCase();
  const codes = goal.match(/\b[\p{L}]{1,10}[-_#][\p{L}\d_-]*\d{2,}[\p{L}\d_-]*/gu) ?? [];
  return [...new Set(codes)].filter((code) => !seen.includes(code.toLowerCase()) && !own.includes(code.toLowerCase()));
}

const ANNOUNCES = /\b(?:rah[aie]|rhi|rha)\s+(?:h(?:oo?|u)n?|hn|hain)\b[\s.!…:*]*$|\b(?:kart[ai]|krt[ai]|dekht[ai]|nikalt[ai]|banat[ai])\s+h(?:oo?|u)n\b[\s.!…:*]*$|\b(?:i['’]ll|i will|let me|i am going to|i['’]m going to)\b(?!\s+know)[^.!?]*[.!…:*\s]*$/iu;

/** The whole answer only says what will be done now, and nothing was done. */
export function onlyAnnounces(answer: string): boolean {
  const text = answer.trim();
  return text !== "" && text.length <= 400 && !/[?؟]|\b(?:madad|help)\b/iu.test(text) && ANNOUNCES.test(text);
}

/** What the model reads next to the request. */
export function placeNote(place: Place, reply: boolean): string {
  const name = JSON.stringify(place.name);
  const where = place.kind === "connector"
    ? `This chat is working in the user's connector ${name}. Unless the current request names another place, it is about ${name}: use the tools of ${name}, not the database, not another connector and not the web. A question about figures, lists or states needs a new call now, also when this chat already shows an answer.`
    : `This chat is working in the user's database ${name}. Unless the current request names another place, it is about that database.`;
  return !reply ? where
    : `${where} The current request is the reply to your last message: go on with exactly that open step now, with everything already agreed. ` +
      "It is a new order of the user, also when an earlier try failed or was denied.";
}
