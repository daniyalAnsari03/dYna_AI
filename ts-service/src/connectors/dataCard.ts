import type { JsonValue } from "../db/repository.js";
import { imageUrls } from "./imageUrl.js";
import type { VisibleTable } from "./sqlBuilder.js";

/**
 * Data shown to the user as a card in the chat (numbers and tables). It is
 * built from the real tool result, so no number ever passes through the model.
 */
export type CardColumn = { key: string; kind: "text" | "number" | "date" | "boolean" };
export type DataCard =
  | { kind: "stat"; title: string; value: JsonValue }
  | { kind: "table"; title: string; columns: CardColumn[]; rows: Record<string, JsonValue>[]; more: boolean; /** columns whose long texts are cut in the card */ shortened?: string[] };

/** Longer text (policies, descriptions, bios) is shortened in the card; smaller limits follow when a card is too big. */
const CARD_CELL_CHARS = [300, 160, 80];
/** Kept below MAX_CARD_IO_CHARS, the storage limit for a step with a card. */
const MAX_CARD_CHARS = 36_000;

export function cardTitle(input: Record<string, unknown>): string | null {
  const title = typeof input.card_title === "string" ? input.card_title.trim().slice(0, 60) : "";
  return title.length > 0 ? title : null;
}

function columnKind(name: string, table: VisibleTable): CardColumn["kind"] {
  const info = table.columns.find((entry) => entry.name === name);
  if (info === undefined || info.is_primary_key) return "text";
  if (/^(numeric|decimal|integer|bigint|smallint|real|double|money)/.test(info.type)) return "number";
  if (/^(timestamp|date)/.test(info.type)) return "date";
  return info.type === "boolean" ? "boolean" : "text";
}

const longText = (value: JsonValue, key: string): string | null => {
  if (value === null || typeof value === "number" || typeof value === "boolean") return null;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  // the page shows an image address as a button, so its length does not matter
  return text.length > CARD_CELL_CHARS[0]! && imageUrls(value, key) === null ? text : null;
};

function shorten(text: string, max: number): string {
  // half an address opens nothing, and marks like ** are no words
  const clean = text.replace(/https?:\/\/[^\s"',)\]}]+/giu, "(link)").replace(/\*\*|__|^#{1,6}\s+/gmu, "").replace(/\s+/gu, " ").trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

export function tableCard(
  title: string | null,
  table: VisibleTable,
  rows: Record<string, JsonValue>[],
  more: boolean,
  kinds: Record<string, CardColumn["kind"]> = {},
): DataCard | null {
  const first = rows[0];
  if (title === null || first === undefined) return null;
  const long = Object.keys(first).filter((key) => rows.some((row) => longText(row[key] ?? null, key) !== null));
  // one row that was read for its text: the answer gives that text in full
  if (long.length > 0 && rows.length === 1 && Object.keys(first).length <= 4) return null;
  const columns = Object.keys(first).map((key): CardColumn => ({ key, kind: kinds[key] ?? columnKind(key, table) }));
  for (const max of CARD_CELL_CHARS) {
    const card: DataCard = {
      kind: "table",
      title,
      columns,
      rows: long.length === 0 ? rows : rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => {
        const text = longText(value, key);
        return [key, text === null ? value : shorten(text, max)];
      }))),
      more,
      ...(long.length === 0 ? {} : { shortened: long }),
    };
    if (JSON.stringify(card).length <= MAX_CARD_CHARS) return card;
    if (long.length === 0) return null;
  }
  return null;
}

/** "team_members" as a title: "Team members". */
export function tableTitle(table: string): string {
  const name = table.replace(/^.*\./u, "").replace(/_/gu, " ").trim();
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/**
 * Titles for lists the user asked for, when the agent gave none: it leaves out
 * the title of tables with long texts. Every page of a list gets it once.
 */
export function wantedCards(wanted: (table: string) => boolean): (input: Record<string, unknown>) => string | null {
  const lists = new Map<string, { columns: string; offsets: Set<number> } | null>();
  return (input) => {
    const table = typeof input.table === "string" ? input.table : "";
    if (cardTitle(input) !== null) {
      // the agent shows this table itself
      if (!lists.has(table)) lists.set(table, null);
      return null;
    }
    if (!wanted(table) || (Array.isArray(input.filters) && input.filters.length > 0)) return null;
    const columns = JSON.stringify(input.columns);
    const list = lists.get(table) ?? (lists.has(table) ? null : { columns, offsets: new Set<number>() });
    lists.set(table, list);
    const offset = Number(input.offset ?? 0);
    if (list === null || list.columns !== columns || list.offsets.has(offset)) return null;
    list.offsets.add(offset);
    return tableTitle(table);
  };
}

/** Tells the model that the user already sees this result. */
export function cardNote(card: DataCard): string {
  const size = card.kind === "table" ? ` (${card.rows.length} rows)` : "";
  const note = card.kind === "table" && card.shortened !== undefined
    ? ` Long texts are shortened in that card (${card.shortened.join(", ")}): when the user asked to read such a text, write it in full in your answer.`
    : "";
  return `\nThe user already sees this result as the card "${card.title}"${size}. Do not repeat it row by row in your answer.${note}`;
}
