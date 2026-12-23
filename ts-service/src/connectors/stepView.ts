import { MAX_TOOL_IO_CHARS, type JsonValue } from "../db/repository.js";
import type { DbToolName } from "./toolSpecs.js";

/**
 * What the chat shows for one database step: the request and a small preview
 * of the response. It is saved in tool_calls.input / output, so it must stay
 * under MAX_TOOL_IO_CHARS (a longer value would be cut to broken JSON).
 * Rows passed in are already cleaned: secret and hidden columns are gone.
 */
export type StepRecord = Record<string, JsonValue>;

const MAX_PREVIEW_ROWS = 3;
const MAX_PREVIEW_CELL_CHARS = 120;
const MAX_STEP_CHARS = MAX_TOOL_IO_CHARS - 100;

function cut(text: string, max = MAX_PREVIEW_CELL_CHARS): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function previewValue(value: JsonValue): JsonValue {
  if (value === null || typeof value === "number" || typeof value === "boolean") return value;
  return cut(typeof value === "string" ? value : JSON.stringify(value));
}

function previewRow(row: Record<string, JsonValue>): StepRecord {
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, previewValue(value)]));
}

function isRecord(value: unknown): value is StepRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Drops list items, then whole fields, from the end until the value fits. */
function fit(record: StepRecord): StepRecord {
  const out: StepRecord = { ...record };
  while (JSON.stringify(out).length > MAX_STEP_CHARS) {
    const list = Object.entries(out).find(([, value]) => Array.isArray(value) && value.length > 1);
    if (list !== undefined) {
      out[list[0]] = (list[1] as JsonValue[]).slice(0, -1);
      continue;
    }
    // One very wide row: drop its last columns, not the whole row.
    const wide = Object.entries(out).find(
      ([, value]) => Array.isArray(value) && isRecord(value[0]) && Object.keys(value[0]).length > 1,
    );
    if (wide !== undefined) {
      const row = (wide[1] as StepRecord[])[0]!;
      out[wide[0]] = [Object.fromEntries(Object.entries(row).slice(0, -1))];
      continue;
    }
    const last = Object.keys(out).at(-1);
    if (last === undefined) break;
    delete out[last];
  }
  return out;
}

export function rowsPreview(rows: ReadonlyArray<Record<string, JsonValue>>): JsonValue[] {
  return rows.slice(0, MAX_PREVIEW_ROWS).map(previewRow);
}

export function stepResponse(response: StepRecord): StepRecord {
  return fit(response);
}

type RequestInput = Record<string, unknown>;

export function stepRequest(connection: string, name: DbToolName, input: RequestInput): StepRecord {
  const out: StepRecord = { connection };
  if (typeof input.table === "string") out.table = input.table;
  if (input.id !== undefined) out.id = String(input.id);
  if (Array.isArray(input.columns)) out.columns = cut(input.columns.join(", "), 400);
  if (Array.isArray(input.filters) && input.filters.length > 0) {
    out.filters = cut(
      (input.filters as Array<{ column: string; op: string; value: unknown }>)
        .map((entry) => `${entry.column} ${entry.op} ${JSON.stringify(entry.value) ?? ""}`.trim())
        .join(" and "),
      400,
    );
  }
  for (const key of ["measure", "column", "group_by", "period"] as const) {
    if (typeof input[key] === "string") out[key] = input[key];
  }
  const order = input.order_by as { column?: unknown; direction?: unknown } | null | undefined;
  if (order && typeof order.column === "string") out.sort_by = `${order.column} ${String(order.direction)}`;
  if (typeof input.limit === "number") out.limit = input.limit;
  if (typeof input.offset === "number" && input.offset > 0) out.offset = input.offset;
  if (Array.isArray(input.values)) {
    for (const entry of input.values as Array<{ column: string; value: JsonValue }>) {
      out[`set ${entry.column}`] = previewValue(entry.value ?? null);
    }
  }
  if (typeof input.calculation === "string" && input.calculation.trim() !== "") out.calculation = cut(input.calculation.trim(), 200);
  return fit(out);
}
