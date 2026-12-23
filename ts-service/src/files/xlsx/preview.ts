import ExcelJS from "exceljs";
import SSF from "ssf";

/** Reads a saved workbook the way Excel shows it, for the side panel. */

export type PreviewStyle = {
  font?: string;
  size?: number;
  bold?: true;
  italic?: true;
  color?: string;
  fill?: string;
  /** physical side, as in Excel */
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  indent?: number;
  wrap?: true;
  rtl?: true;
  /** top, right, bottom, left: width in pixels and color */
  border?: ([number, string] | null)[];
};
/** column, style, text, length of the bar (0 to 1) */
export type PreviewCell = [column: number, style: number, text: string, bar?: number];
export type PreviewRow = { height: number; cells: PreviewCell[] };
export type PreviewSheet = {
  columns: number[];
  rows: PreviewRow[];
  /** first row, first column, last row, last column; all from 0 */
  merges: [number, number, number, number][];
  styles: PreviewStyle[];
  bar: string | null;
  frozen: { rows: number; columns: number };
  rtl: boolean;
  grid: boolean;
  /** color of the page around the table */
  page: string | null;
  /** rows of the file, also when only the first ones are sent */
  total: number;
};
export type WorkbookPreview = { sheets: { name: string; color: string | null }[]; index: number; sheet: PreviewSheet };

const WIDTHS: Partial<Record<ExcelJS.BorderStyle, number>> = { medium: 2, thick: 3, double: 3, mediumDashed: 2 };
const PLAIN_ROW = 20;
const PLAIN_COLUMN = 64;
const MAX_COLUMNS = 60;

function hex(color: Partial<ExcelJS.Color> | undefined): string | undefined {
  const argb = color?.argb;
  return typeof argb === "string" && /^[0-9a-f]{8}$/iu.test(argb) ? `#${argb.slice(2).toLowerCase()}` : undefined;
}

type Shown = { text: string; kind: "number" | "text" | "boolean" };

function shown(cell: ExcelJS.Cell): Shown | null {
  let value: unknown = cell.value;
  if (typeof value === "object" && value !== null && !(value instanceof Date)) {
    const held = value as { result?: unknown; richText?: { text: string }[]; text?: unknown; error?: unknown };
    if (Array.isArray(held.richText)) value = held.richText.map((part) => part.text).join("");
    else if (held.error !== undefined) value = String(held.error);
    else value = held.result ?? held.text ?? null;
  }
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "boolean") return { text: value ? "TRUE" : "FALSE", kind: "boolean" };
  if (typeof value === "string") return { text: value, kind: "text" };
  if (value instanceof Date) value = value.getTime() / 86_400_000 + 25_569;
  if (typeof value !== "number") return null;
  try {
    return { text: SSF.format(cell.numFmt ?? "General", value), kind: "number" };
  } catch {
    return { text: String(value), kind: "number" };
  }
}

function styleOf(cell: ExcelJS.Cell, kind: Shown["kind"] | undefined): PreviewStyle {
  const style: PreviewStyle = {};
  const { font, fill, border, alignment } = cell;
  if (font?.name !== undefined && font.name !== "Calibri") style.font = font.name;
  if (font?.size !== undefined) style.size = font.size;
  if (font?.bold === true) style.bold = true;
  if (font?.italic === true) style.italic = true;
  const color = hex(font?.color);
  if (color !== undefined) style.color = color;
  if (fill?.type === "pattern" && fill.pattern === "solid") {
    const back = hex(fill.fgColor);
    if (back !== undefined) style.fill = back;
  }
  const side = alignment?.horizontal;
  if (side === "left" || side === "center" || side === "right") style.align = side;
  else if (kind === "number") style.align = "right";
  else if (kind === "boolean") style.align = "center";
  if (alignment?.vertical === "top" || alignment?.vertical === "middle") style.valign = alignment.vertical;
  if ((alignment?.indent ?? 0) > 0) style.indent = alignment!.indent!;
  if (alignment?.wrapText === true) style.wrap = true;
  if ((alignment?.readingOrder as unknown) === "rtl" || (alignment?.readingOrder as unknown) === 2) style.rtl = true;
  const edges = (["top", "right", "bottom", "left"] as const).map((name): [number, string] | null => {
    const edge = border?.[name];
    return edge?.style === undefined ? null : [WIDTHS[edge.style] ?? 1, hex(edge.color) ?? "#000000"];
  });
  if (edges.some((edge) => edge !== null)) style.border = edges;
  return style;
}

const position = (name: string): [number, number] => {
  const [, letters = "A", row = "1"] = /^([A-Z]+)(\d+)$/u.exec(name) ?? [];
  return [Number(row) - 1, [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1];
};

function readSheet(ws: ExcelJS.Worksheet, maxRows: number): PreviewSheet {
  const area = /\$?([A-Z]+)\$?\d+:\$?([A-Z]+)\$?\d+/u.exec(ws.pageSetup?.printArea ?? "");
  // the page color beside a table is not part of the table
  const count = Math.min(MAX_COLUMNS, area === null ? Math.max(1, ws.columnCount) : position(`${area[2]!}1`)[1] + 1);
  const total = ws.rowCount;
  const styles: PreviewStyle[] = [];
  const known = new Map<string, number>();
  const styleAt = (style: PreviewStyle): number => {
    const key = JSON.stringify(style);
    let at = known.get(key);
    if (at === undefined) {
      at = styles.push(style) - 1;
      known.set(key, at);
    }
    return at;
  };

  const bars = new Map<number, { from: number; to: number; max: number }>();
  let bar: string | null = null;
  const rules = (ws as unknown as { conditionalFormattings?: { ref: string; rules: { type: string; color?: Partial<ExcelJS.Color> }[] }[] }).conditionalFormattings ?? [];
  for (const { ref, rules: list } of rules) {
    const rule = list.find((item) => item.type === "dataBar");
    if (rule === undefined) continue;
    const [start = "A1", end = start] = ref.split(":");
    const [[from, column], [to]] = [position(start), position(end)];
    let max = 0;
    for (let row = from; row <= to; row += 1) {
      const value = ws.getCell(row + 1, column + 1).value;
      if (typeof value === "number") max = Math.max(max, value);
    }
    bars.set(column, { from, to, max });
    bar = hex(rule.color) ?? bar;
  }

  const rows: PreviewRow[] = [];
  for (let index = 0; index < Math.min(total, maxRows); index += 1) {
    const row = ws.getRow(index + 1);
    const cells: PreviewCell[] = [];
    for (let column = 0; column < count; column += 1) {
      const cell = row.getCell(column + 1);
      const covered = cell.isMerged && cell.master !== cell;
      const said = covered ? null : shown(cell);
      const style = styleOf(cell, said?.kind);
      if (said === null && style.fill === undefined && style.border === undefined) continue;
      const made: PreviewCell = [column, styleAt(style), said?.text ?? ""];
      const range = bars.get(column);
      if (range !== undefined && index >= range.from && index <= range.to && range.max > 0 && typeof cell.value === "number") {
        made.push(Math.max(0, Math.min(1, cell.value / range.max)));
      }
      cells.push(made);
    }
    rows.push({ height: Math.round((row.height ?? PLAIN_ROW * 0.75) / 0.75), cells });
  }

  const view = ws.views?.[0] as { state?: string; xSplit?: number; ySplit?: number; rightToLeft?: boolean; showGridLines?: boolean } | undefined;
  const merges = (ws.model.merges ?? []).map((ref): [number, number, number, number] => {
    const [start = "A1", end = start] = ref.split(":");
    return [...position(start), ...position(end)];
  }).filter(([row, column]) => row < rows.length && column < count);
  return {
    columns: Array.from({ length: count }, (_, index) => {
      const width = ws.getColumn(index + 1).width;
      return width === undefined ? PLAIN_COLUMN : Math.round(width * 7 + 5);
    }),
    rows, merges, styles, bar,
    frozen: view?.state === "frozen" ? { rows: view.ySplit ?? 0, columns: view.xSplit ?? 0 } : { rows: 0, columns: 0 },
    rtl: view?.rightToLeft === true,
    grid: view?.showGridLines !== false,
    page: (area !== null && styleOf(ws.getCell(total + 1, count + 1), undefined).fill) || null,
    total,
  };
}

export async function previewWorkbook(bytes: Buffer, index: number, maxRows: number): Promise<WorkbookPreview | null> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes as unknown as ExcelJS.Buffer);
  const ws = workbook.worksheets[index];
  if (ws === undefined) return null;
  return {
    sheets: workbook.worksheets.map((sheet) => ({ name: sheet.name, color: hex(sheet.properties?.tabColor) ?? null })),
    index,
    sheet: readSheet(ws, maxRows),
  };
}
