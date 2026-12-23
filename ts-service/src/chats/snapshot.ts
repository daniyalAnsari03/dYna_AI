import type { JsonValue, TaskDetail } from "../db/repository.js";
import { cleanAnswer } from "./cleanAnswer.js";

/**
 * What a public link shows: questions, answers, data cards and file names, as
 * they are at this moment. Built field by field, so nothing else of a run can
 * ever get into it: no ids, no steps, no approvals, no email address.
 */

type Column = { key: string; kind: "text" | "number" | "date" | "boolean" };
type Fields = { [key: string]: JsonValue };
export type SharedCard =
  | { kind: "stat"; title: string; value: JsonValue }
  | { kind: "table"; title: string; table?: string; columns: Column[]; rows: Fields[]; more: boolean };
export type SharedTurn = { question: string; answer: string; cards: SharedCard[]; files: string[] };
export type ChatSnapshot = { title: string; turns: SharedTurn[] };

function isFields(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function tableName(input: JsonValue | null): string | null {
  let value: unknown = input;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!isFields(value) || typeof value.table !== "string") return null;
  return value.table.split(".").pop()?.trim() || null;
}

function sharedCard(call: TaskDetail["tool_calls"][number]): SharedCard | null {
  const card = isFields(call.output) ? call.output.card : null;
  if (!isFields(card) || typeof card.title !== "string") return null;
  if (card.kind === "stat") return { kind: "stat", title: card.title, value: card.value ?? null };
  if (card.kind !== "table" || !Array.isArray(card.columns) || !Array.isArray(card.rows)) return null;
  const columns = card.columns.filter(isFields).flatMap((column): Column[] =>
    typeof column.key === "string"
      ? [{ key: column.key, kind: column.kind === "number" || column.kind === "date" || column.kind === "boolean" ? column.kind : "text" }]
      : [],
  );
  const table = tableName(call.input);
  return {
    kind: "table",
    title: card.title,
    ...(table === null ? {} : { table }),
    columns,
    // only the columns the card shows
    rows: card.rows.filter(isFields).map((row) =>
      Object.fromEntries(columns.map(({ key }) => [key, row[key] ?? null])),
    ),
    more: card.more === true,
  };
}

/** Null while the chat has no finished answer. */
export function chatSnapshot(title: string, turns: readonly TaskDetail[]): ChatSnapshot | null {
  const shared = turns
    .filter((turn) => turn.status === "completed")
    .map((turn): SharedTurn => ({
      question: turn.goal,
      answer: cleanAnswer(turn.summary).summary,
      cards: turn.tool_calls.flatMap((call) => sharedCard(call) ?? []),
      files: [...new Set(turn.files.map((file) => file.name))],
    }));
  return shared.length === 0 ? null : { title, turns: shared };
}
