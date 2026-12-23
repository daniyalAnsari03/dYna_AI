import type { CSSProperties } from "react";

/** One sheet of a workbook as GET /files/:id/preview sends it. */
export type CellStyle = {
  font?: string;
  size?: number;
  bold?: true;
  italic?: true;
  color?: string;
  fill?: string;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  indent?: number;
  wrap?: true;
  rtl?: true;
  border?: ([number, string] | null)[];
};
export type SheetCell = [column: number, style: number, text: string, bar?: number];
export type SheetData = {
  columns: number[];
  rows: { height: number; cells: SheetCell[] }[];
  merges: [number, number, number, number][];
  styles: CellStyle[];
  bar: string | null;
  frozen: { rows: number; columns: number };
  rtl: boolean;
  grid: boolean;
  page: string | null;
  total: number;
};
export type WorkbookPreview = {
  sheets: { name: string; color: string | null }[];
  index: number;
  sheet: SheetData;
};

export function letterOf(column: number): string {
  let name = "";
  for (let at = column + 1; at > 0; at = Math.floor((at - 1) / 26)) name = String.fromCharCode(65 + ((at - 1) % 26)) + name;
  return name;
}

/** Where each row or column starts; the last number is the end. Whole pixels, so no lines show between fills. */
export function edges(sizes: readonly number[]): number[] {
  let sum = 0;
  return [0, ...sizes.map((size) => Math.round((sum += size)))];
}

/** The row that is drawn at this height. */
export function rowAt(tops: readonly number[], y: number): number {
  let low = 0;
  let high = tops.length - 2;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (tops[middle] <= y) low = middle;
    else high = middle - 1;
  }
  return Math.max(0, low);
}

export type PlacedCell = {
  key: string;
  row: number;
  column: number;
  /** last row and column that it covers */
  toRow: number;
  toColumn: number;
  /** last column its text may run into, as in Excel */
  textTo: number;
  style: CellStyle;
  text: string;
  bar: number | null;
};

const FONTS: Record<string, string> = { Georgia: "Georgia, 'Times New Roman', serif", "Calibri Light": "'Calibri Light', Calibri, Carlito, sans-serif" };

/** The cells of the rows, with merged ones once and in full size. */
export function placeCells(sheet: SheetData, from: number, to: number): PlacedCell[] {
  const merged = new Map(sheet.merges.map((merge) => [`${merge[0]}:${merge[1]}`, merge]));
  const covered = (row: number, column: number) =>
    sheet.merges.some(([top, left, bottom, right]) => row >= top && row <= bottom && column >= left && column <= right && (row !== top || column !== left));
  const result: PlacedCell[] = [];
  for (let row = from; row <= to && row < sheet.rows.length; row += 1) {
    const cells = sheet.rows[row].cells;
    cells.forEach(([column, style, text, bar], index) => {
      if (covered(row, column)) return;
      const merge = merged.get(`${row}:${column}`);
      const look = sheet.styles[style] ?? {};
      let textTo = merge?.[3] ?? column;
      if (merge === undefined && text !== "" && !look.wrap && (look.align ?? "left") === "left") {
        const next = cells.slice(index + 1).find((cell) => cell[2] !== "");
        textTo = next === undefined ? sheet.columns.length - 1 : next[0] - 1;
      }
      result.push({
        key: `${row}:${column}`, row, column, toRow: merge?.[2] ?? row, toColumn: merge?.[3] ?? column,
        textTo: Math.max(textTo, column), style: look, text, bar: bar ?? null,
      });
    });
  }
  return result;
}

export function cellCss(style: CellStyle, zoom: number): CSSProperties {
  const [top, right, bottom, left] = style.border ?? [];
  const line = (edge: [number, string] | null | undefined) =>
    edge ? `${Math.max(1, Math.round(edge[0] * zoom))}px solid ${edge[1]}` : undefined;
  return {
    background: style.fill,
    // half a pixel more, so no thin line shows between two filled cells
    boxShadow: style.fill === undefined ? undefined : `0 0 0 0.5px ${style.fill}`,
    borderTop: line(top), borderRight: line(right), borderBottom: line(bottom), borderLeft: line(left),
  };
}

export function textCss(style: CellStyle, zoom: number): CSSProperties {
  const near = `${(6 + (style.indent ?? 0) * 9) * zoom}px`;
  const align = style.align ?? "left";
  return {
    color: style.color,
    fontFamily: style.font === undefined ? undefined : (FONTS[style.font] ?? `'${style.font.replace(/['"\\;]/g, "")}', Calibri, sans-serif`),
    fontSize: `${((style.size ?? 11) / 0.75) * zoom}px`,
    fontWeight: style.bold ? 700 : style.font === "Calibri Light" ? 300 : undefined,
    fontStyle: style.italic ? "italic" : undefined,
    direction: style.rtl ? "rtl" : "ltr",
    textAlign: align,
    justifyContent: align === "center" ? "center" : (align === "right") === (style.rtl === true) ? "flex-start" : "flex-end",
    alignItems: style.valign === "top" ? "flex-start" : style.valign === "middle" ? "center" : "flex-end",
    whiteSpace: style.wrap ? "pre-wrap" : "pre",
    paddingLeft: align === "left" ? near : `${6 * zoom}px`,
    paddingRight: align === "right" ? near : `${6 * zoom}px`,
  };
}
