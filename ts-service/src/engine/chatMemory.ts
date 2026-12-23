import { imageUrls } from "../connectors/imageUrl.js";
import type { VisibleTable } from "../connectors/sqlBuilder.js";
import type { JsonValue, ToolCallRow } from "../db/repository.js";

/**
 * What a new message of a chat gets from the messages before it: the words,
 * the rows that were read from the database and the text of the files that
 * were made. Everything has a size limit; the newest part is kept in full.
 */

/** All words of the earlier messages together (about 10,000 tokens). */
export const MAX_CHAT_CHARS = 40_000;
/** All rows and file texts together. */
export const MAX_DATA_CHARS = 40_000;
export const MAX_FILES_CHARS = 15_000;
/** Database changes named one by one, newest first. */
const MAX_CHANGES = 20;
/** The newest messages keep long answers; older ones are shortened. */
const FULL_TURNS = 4;
const FULL_ANSWER_CHARS = 12_000;
const OLD_ANSWER_CHARS = 2_400;
const MAX_GOAL_CHARS = 2_000;
/** When the budget is used up, the messages before stay as one short line each. */
const SHORT_CHARS = 220;
const MAX_SHORT_CHARS = 8_000;

export type EarlierTurn = { goal: string; summary: string | null };

function cut(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}… [cut]`;
}

/** The earlier messages as JSON, first one first; undefined when there are none. */
export function chatText(turns: readonly EarlierTurn[]): string | undefined {
  const newestFirst = [...turns].reverse().map(({ goal, summary }, back) => ({
    goal: cut(goal, MAX_GOAL_CHARS),
    answer: cut(summary ?? "", back < FULL_TURNS ? FULL_ANSWER_CHARS : OLD_ANSWER_CHARS),
  }));
  const fits = JSON.stringify(newestFirst).length <= MAX_CHAT_CHARS;
  const limit = fits ? MAX_CHAT_CHARS : MAX_CHAT_CHARS - MAX_SHORT_CHARS;
  const kept: unknown[] = [];
  let size = 0;
  let short = 0;
  for (const [back, turn] of newestFirst.entries()) {
    size += JSON.stringify(turn).length;
    if (kept.length > 0 && size > limit) {
      const line = { goal: cut(turn.goal, SHORT_CHARS), answer: cut(turn.answer, SHORT_CHARS) };
      short += JSON.stringify(line).length;
      if (short > MAX_SHORT_CHARS) {
        kept.unshift({ note: `${turns.length - back} older messages are left out` });
        break;
      }
      size = limit;
      kept.unshift(line);
      continue;
    }
    kept.unshift(turn);
  }
  return kept.length === 0 ? undefined : JSON.stringify(kept);
}

/**
 * The same text as real messages, so the model sees a conversation and not a
 * document about one: "shorter" then means the last answer. Null when it is no
 * text of chatText.
 */
export function chatMessages(text: string): { messages: { role: "user" | "assistant"; text: string }[]; notes: string[] } | null {
  try {
    const turns = JSON.parse(text) as unknown;
    if (!Array.isArray(turns)) return null;
    const messages: { role: "user" | "assistant"; text: string }[] = [];
    const notes: string[] = [];
    for (const turn of turns as { goal?: unknown; answer?: unknown; note?: unknown }[]) {
      if (typeof turn.note === "string") notes.push(turn.note);
      if (typeof turn.goal !== "string") continue;
      messages.push({ role: "user", text: turn.goal });
      messages.push({ role: "assistant", text: typeof turn.answer === "string" && turn.answer.trim() !== "" ? turn.answer : "(this message got no answer)" });
    }
    return messages.length === 0 ? null : { messages, notes };
  } catch {
    return null;
  }
}

type Row = Record<string, JsonValue>;
type TableData = { rows: Map<string, Row>; readAt: string; more: boolean; partial: boolean; filters: Set<string>; left: number; changed: boolean; applied: boolean };

const isRecord = (value: unknown): value is Row =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRecord) : []);

function cellText(value: JsonValue | undefined, column: string, max: number): JsonValue {
  if (value === undefined || value === null || typeof value === "number" || typeof value === "boolean") return value ?? null;
  if (imageUrls(value, column) !== null) return "(image)";
  return cut(typeof value === "string" ? value : JSON.stringify(value), max);
}

function tableText(name: string, data: TableData, max: number): string {
  const rows = [...data.rows.values()];
  // a column that is empty in every row says nothing
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))]
    .filter((column) => rows.some((row) => row[column] !== null && row[column] !== undefined));
  const notes = [
    `read ${data.readAt.slice(0, 16).replace("T", " ")} UTC`, `${rows.length} rows here`,
    ...(data.filters.size === 0 ? [] : [`filters: ${[...data.filters].join(" | ")}`]),
    ...(data.left > 0 ? [`${data.left} more rows were read but do not fit here`] : []),
    ...(data.partial ? ["only the first rows of what was read were kept"] : []),
    ...(data.changed ? ["a row was changed after this read"] : []),
    ...(data.applied ? ["the changes made in this chat after this read are already in these rows"] : []),
    ...(data.more ? ["the database has more rows that were not read"] : []),
  ];
  return [`Table ${name} (${notes.join("; ")})`, `columns: ${JSON.stringify(columns)}`,
    ...rows.map((row) => JSON.stringify(columns.map((column) => cellText(row[column], column, max))))].join("\n");
}

/**
 * The rows and numbers the earlier messages read, grouped by table. Only
 * tables and columns the user still shows to dYna are used.
 */
export function databaseText(
  calls: readonly ToolCallRow[],
  connection: string,
  tables: readonly VisibleTable[],
  limit = MAX_DATA_CHARS,
  /** Longest text of one cell, tried one after the other until everything fits. */
  cells: readonly number[] = [1_500, 400, 150, 60],
): string {
  const byTable = new Map<string, TableData>();
  const numbers = new Map<string, string>();
  const seen = new Set<string>();
  const changed = new Set<string>();
  /** What was changed after the read that is being built, by table and row id. */
  const updates = new Map<string, Map<string, Row>>();
  const changes: string[] = [];
  for (const call of [...calls].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    const { input, output } = call;
    if (call.status !== "ok" || !isRecord(input) || !isRecord(output) || input.connection !== connection) continue;
    const table = tables.find((entry) => entry.display === input.table);
    if (table === undefined) continue;
    const visible = new Set(table.columns.map((column) => column.name));
    const filters = typeof input.filters === "string" ? input.filters : "";
    const when = call.created_at.slice(0, 16).replace("T", " ");
    const card = isRecord(output.card) ? output.card : {};
    if (/^(?:add|update|delete)_row$/.test(call.tool_name)) {
      const shown = (value: unknown): Row => Object.fromEntries(Object.entries(rowsOf(value)[0] ?? {}).filter(([key]) => visible.has(key)));
      const id = output.row === undefined || output.row === null ? "" : String(output.row);
      const before = shown(output.before);
      const after = shown(output.after);
      if (call.tool_name === "update_row" && id !== "" && Object.keys(after).length > 0) {
        const rows = updates.get(table.display) ?? new Map<string, Row>();
        // the newest change of a column wins
        rows.set(id, { ...after, ...rows.get(id) });
        updates.set(table.display, rows);
      } else {
        changed.add(table.display);
      }
      if (changes.length < MAX_CHANGES) {
        const words = (row: Row) => JSON.stringify(Object.fromEntries(Object.entries(row).map(([key, value]) => [key, cellText(value, key, 150)])));
        changes.push(`- ${when} UTC, ${call.tool_name} on ${table.display}${id === "" ? "" : `, row ${id}`}` +
          `${Object.keys(before).length === 0 ? "" : `, before ${words(before)}`}${Object.keys(after).length === 0 ? "" : `, now ${words(after)}`}`);
      }
      continue;
    }
    if (call.tool_name === "show_rows") {
      const full = Array.isArray(output.kept) || Array.isArray(card.rows);
      const pending = updates.get(table.display);
      const rows = rowsOf(output.kept ?? card.rows ?? output.rows)
        .map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => visible.has(key))))
        // read before a change and without its id: nobody can tell whether it is still true
        .filter((row) => pending === undefined || (table.primaryKey !== null && row[table.primaryKey] !== undefined && row[table.primaryKey] !== null));
      if (rows.length === 0) continue;
      let data = byTable.get(table.display);
      if (data === undefined) {
        // the newest page tells whether the database has more
        data = { rows: new Map(), readAt: call.created_at, more: output.more_rows === true, partial: false, filters: new Set(), left: 0, changed: changed.has(table.display), applied: false };
        byTable.set(table.display, data);
      }
      if (filters !== "") data.filters.add(filters);
      const page = new Map<string, Row>();
      for (const row of rows) {
        const id = table.primaryKey === null ? undefined : row[table.primaryKey];
        const key = id === undefined || id === null ? JSON.stringify(row) : String(id);
        const newer = data.rows.get(key);
        // a row that was read again after the change already has the new values
        const update = newer === undefined ? pending?.get(key) : undefined;
        if (update !== undefined) data.applied = true;
        // a newer read of the same row wins, column by column
        page.set(key, { ...row, ...update, ...newer });
      }
      if (!full && Number(output.rows_returned) > rows.length && [...page.keys()].some((key) => !data!.rows.has(key))) data.partial = true;
      data.rows = new Map([...page, ...[...data.rows].filter(([key]) => !page.has(key))]);
      continue;
    }
    if (call.tool_name !== "count_rows" && call.tool_name !== "sum_and_group") continue;
    if ([input.column, input.group_by].some((name) => typeof name === "string" && !visible.has(name))) continue;
    const what = [input.measure ?? "count", input.column && `of ${String(input.column)}`, input.group_by && `per ${String(input.period ?? input.group_by)}`,
      filters && `where ${filters}`].filter(Boolean).join(" ");
    const key = `${call.tool_name} ${table.display} ${what}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const result = output.count ?? output.kept ?? card.rows ?? output.results;
    if (result !== undefined) numbers.set(key, cut(`${table.display}, ${what} (read ${when} UTC${changed.has(table.display) || updates.has(table.display) ? "; a row was changed after this, read it again" : ""}): ${JSON.stringify(result)}`, 4_000));
  }

  const build = (max: number): string =>
    [...(changes.length === 0 ? [] : [`Changes that WERE made in the database in this chat, newest first:\n${changes.join("\n")}`]),
      ...[...byTable].map(([name, data]) => tableText(name, data, max)), ...numbers.values()].join("\n\n");
  let text = "";
  for (const max of cells) {
    text = build(max);
    if (text.length <= limit) return text;
  }
  // Still too much: the longest table gives up its last rows, and says so.
  while (text.length > limit) {
    const longest = [...byTable.values()].sort((a, b) => b.rows.size - a.rows.size)[0];
    if (longest === undefined || longest.rows.size <= 1) return cut(text, limit);
    const keep = Math.floor(longest.rows.size * 0.8);
    longest.left += longest.rows.size - keep;
    longest.rows = new Map([...longest.rows].slice(0, keep));
    text = build(cells.at(-1) ?? 60);
  }
  return text;
}

/** Text of the files made in the chat, newest first, within the limit. */
export function filesText(files: readonly { name: string; text: string }[], limit = MAX_FILES_CHARS): string {
  const parts: string[] = [];
  let left = limit;
  for (const { name, text } of files) {
    if (left < 200) break;
    const part = cut(`File ${name}:\n${text.trim()}`, left);
    parts.push(part);
    left -= part.length;
  }
  return parts.join("\n\n");
}
