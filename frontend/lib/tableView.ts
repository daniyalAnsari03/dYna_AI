import { imageUrls, isImageColumn } from "./imageUrl";

/** How a data card shows its rows: order of the columns, empty ones, widths. */

export type CardColumn = { key: string; kind: "text" | "number" | "date" | "boolean" };
export type CardRow = Record<string, unknown>;
export type ViewColumn = CardColumn & { label: string; role: "main" | "image" | "id" | "plain" };
export type TableView = { columns: ViewColumn[]; empty: string[] };

const ID = /(?:^|_)(?:id|uuid|guid)$/;
const NAME = /^(?:name|title|full_name|display_name|product_name|product|label)$/;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function plainKey(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[\s-]+/g, "_").toLowerCase();
}

export function columnLabel(key: string): string {
  const text = key.replace(/_/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "image_url" holds images, so its heading is "Image". */
export function imageLabel(key: string): string {
  const text = plainKey(key).replace(/_*(?:urls?|links?|src)$/, "");
  return columnLabel(isImageColumn(text) ? text : "image");
}

export function isEmptyCell(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.trim() === "" || value.trim() === "[]" || value.trim() === "{}";
  return typeof value === "object" && Object.keys(value).length === 0;
}

/** Main name first, ids last; columns without any value are only named. */
export function tableView(columns: readonly CardColumn[], rows: readonly CardRow[]): TableView {
  const filled = columns.filter((column) => rows.some((row) => !isEmptyCell(row[column.key])));
  const used = filled.length === 0 ? columns : filled;
  const empty = columns.filter((column) => !used.includes(column)).map((column) => columnLabel(column.key));
  const isImage = (column: CardColumn) => rows.some((row) => imageUrls(row[column.key], column.key) !== null);
  const isLink = (column: CardColumn) => rows.some((row) => /^https?:\/\//i.test(String(row[column.key] ?? "")));

  const images = new Set(used.filter(isImage));
  const ids = used.filter((column) => !images.has(column) && ID.test(plainKey(column.key)));
  const rest = used.filter((column) => !images.has(column) && !ids.includes(column));
  const main =
    rest.find((column) => NAME.test(plainKey(column.key))) ??
    rest.find((column) => column.kind === "text" && !isLink(column)) ??
    rest[0] ??
    ids[0] ??
    used[0];
  // the row's own id comes after the ids of other tables
  const lastIds = [...ids].sort((a, b) => Number(plainKey(a.key) === "id") - Number(plainKey(b.key) === "id"));
  const ordered = [
    main,
    ...used.filter((column) => column !== main && !ids.includes(column)),
    ...lastIds.filter((column) => column !== main),
  ].filter((column) => column !== undefined);
  return {
    empty,
    columns: ordered.map((column): ViewColumn => {
      const image = images.has(column);
      return {
        ...column,
        label: image ? imageLabel(column.key) : columnLabel(column.key),
        role: image ? "image" : ids.includes(column) ? "id" : column === main ? "main" : "plain",
      };
    }),
  };
}

/** Long ids are cut in a table; the whole one shows on hover. */
export function shortId(value: string): string {
  return UUID.test(value) || value.length > 16 ? `${value.slice(0, 8)}…` : value;
}

function decimals(text: string): number {
  const at = text.indexOf(".");
  return at < 0 ? 0 : text.length - at - 1;
}

export function formatCardValue(value: unknown, kind: CardColumn["kind"]): string {
  if (value === null || value === undefined || value === "") return "—";
  if (kind === "boolean" || typeof value === "boolean") return value === true || value === "true" ? "Yes" : "No";
  if (kind === "number") {
    const number = Number(value);
    if (Number.isFinite(number)) {
      const places = Math.min(decimals(String(value)), 2);
      return number.toLocaleString("en-US", { minimumFractionDigits: places, maximumFractionDigits: places });
    }
  }
  if (kind === "date" && typeof value === "string") {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
      return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    }
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** The text of a cell that is not an image. Ids are never written as amounts. */
export function cellText(value: unknown, column: ViewColumn): string {
  if (isEmptyCell(value)) return "—";
  return column.role === "id" ? String(value) : formatCardValue(value, column.kind);
}

export type Track = { min: number; css: string };

function longestText(column: ViewColumn, rows: readonly CardRow[]): number {
  return rows.reduce((most, row) => {
    const text = cellText(row[column.key], column);
    return Math.max(most, column.role === "id" ? shortId(text).length : text.length);
  }, 0);
}

function track(min: number, grow: number): Track {
  const width = Math.ceil(min);
  return { min: width, css: grow === 0 ? `${width}px` : `minmax(${width}px,${grow}fr)` };
}

/** Space of one column on a computer: names and texts share what is left. */
export function deskTrack(column: ViewColumn, rows: readonly CardRow[]): Track {
  const head = column.label.length * 6.6;
  const longest = longestText(column, rows);
  const tight = column.kind !== "text" && column.role !== "main";
  if (column.role === "image") return track(Math.max(124, head), 0);
  if (column.role === "id") return track(Math.max(80, head, longest * 7.6), 0);
  if (tight) return track(Math.max(column.kind === "boolean" ? 62 : 70, head, longest * 8), 0);
  const min = Math.min(Math.max(90, head, longest * 7.6), longest > 60 ? 200 : 150);
  return track(min, longest > 60 ? 2 : longest > 28 ? 1.6 : column.role === "main" ? 1.2 : 1.1);
}

/** A cell with more than this wraps to a second line, others stay on one. */
const LONG_TEXT = 28;
const PHONE_FIRST = [/price|total|amount/, /stock|quantity|qty/, /^sku$|code$|number$/, /status|role/];

/** Technical fields that nobody looks for first. */
const PHONE_LATE = /^(?:slug|sort_order|low_stock_threshold)$/;

/** Width of the widest cell in 13px letters; capitals are wider than small ones. */
function phoneText(column: ViewColumn, rows: readonly CardRow[]): number {
  return rows.reduce((most, row) => {
    const text = cellText(row[column.key], column);
    const shown = column.role === "id" ? shortId(text) : text;
    const wide = shown.match(/[A-ZMW@%…—mw]/g)?.length ?? 0;
    return Math.max(most, wide * 10.6 + (shown.length - wide) * (column.role === "id" ? 8.8 : 7.9));
  }, 0);
}

export type PhoneColumn = Track & { /** place of the column, from 1 */ at: number; long: boolean };

/** Columns of a phone: name, image, what people look for first, texts, dates, ids. */
export function phoneColumns(columns: readonly ViewColumn[], rows: readonly CardRow[]): PhoneColumn[] {
  const sized = columns.map((column) => {
    const longest = longestText(column, rows);
    const long = column.role === "plain" && column.kind === "text" && longest > LONG_TEXT;
    const key = plainKey(column.key);
    const useful = PHONE_FIRST.findIndex((pattern) => pattern.test(key));
    const rank =
      column.role === "main" ? 0
        : column.role === "image" ? 1
          : column.role === "id" ? 20
            : column.kind === "date" ? 19
              : useful >= 0 && !PHONE_LATE.test(key) ? 2 + useful
                : long ? 18
                  : PHONE_LATE.test(key) ? 17
                    : 2 + PHONE_FIRST.length;
    const head = column.label.length * 6.8;
    const width =
      column.role === "main" ? track(Math.min(Math.max(90, head, longest * 7.8), 140), 2)
        : column.role === "image" ? track(Math.max(104, head), 0)
          : long ? track(200, 2)
            : track(Math.min(Math.max(36, head, phoneText(column, rows)), 230), 1);
    return { ...width, long, rank };
  });
  const order = sized.map((_, index) => index).sort((a, b) => sized[a].rank - sized[b].rank || a - b);
  return sized.map(({ min, css, long }, index) => ({ min, css, long, at: order.indexOf(index) + 1 }));
}
