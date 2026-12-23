import type { Palette } from "../palettes.js";
import {
  blockPieces, heightWithGaps, textPieces, totalsPiece,
  type Highlight, type Look, type Pen, type Piece,
} from "./blocks.js";
import type { FontDoc, Family, Weight } from "./fonts.js";
import type { PdfDoc, Section } from "./model.js";
import { cleanText, heightOf, type Line, type Style, type TextEngine } from "./text.js";

/** Pages are drawn in the pixels of the approved designs (A4 = 794 x 1123). */
export const W = 794;
export const H = 1123;

type Area = { x: number; width: number; top: number; bottom: number };
export type Context = { doc: FontDoc; pen: Pen; text: TextEngine; data: PdfDoc; colors: Palette };

/** Puts pieces on pages, one below the other. */
export class Flow {
  page = 0;
  y = 0;
  private fresh = false;

  constructor(
    private readonly doc: FontDoc,
    private readonly area: (page: number) => Area,
    private readonly background: (page: number) => void,
  ) {
    this.next();
    this.fresh = false;
  }

  next(): void {
    this.doc.addPage({ size: "A4", margin: 0 });
    this.doc.scale(this.doc.page.width / W);
    this.page += 1;
    this.y = this.area(this.page).top;
    this.fresh = true;
    this.background(this.page);
  }

  skip(height: number): void {
    this.y += height;
  }

  add(pieces: readonly Piece[], left = 0, placed?: (index: number) => void): void {
    pieces.forEach((piece, index) => {
      const { top, bottom } = this.area(this.page);
      let need = piece.height;
      for (let at = index; pieces[at]!.keep === true && at + 1 < pieces.length; at += 1) {
        need += pieces[at + 1]!.gap + pieces[at + 1]!.height;
      }
      if (need > bottom - top) need = piece.height;
      const gap = this.fresh ? 0 : piece.gap;
      if (!this.fresh && this.y + gap + need > bottom + 0.5) {
        this.next();
        if (piece.again !== undefined && index > 0) {
          piece.again.draw(this.area(this.page).x + left, this.y);
          this.y += piece.again.height;
        }
      } else {
        this.y += gap;
      }
      piece.draw(this.area(this.page).x + left, this.y);
      placed?.(index);
      this.y += piece.height;
      this.fresh = false;
    });
  }
}

export const style = (family: Family, weight: Weight, size: number, color: string, leading: number, spacing = 0): Style =>
  ({ family, weight, size, color, leading, spacing });

export function eachPage(doc: FontDoc, draw: (page: number, total: number) => void): void {
  const total = doc.bufferedPageRange().count;
  for (let index = 0; index < total; index += 1) {
    doc.switchToPage(index);
    draw(index + 1, total);
  }
}

/** Text at both ends of the bottom line; the near one keeps to its first line. */
export function footer({ text, pen }: Context, look: Style, y: number, x: number, width: number, near: string, far: string): void {
  const right = text.lines(far, look, 200, "ltr")[0]!;
  text.draw(right, look, x, y, width, pen.rtl ? "left" : "right");
  const room = width - right.width - 40;
  let [left, ...rest] = text.lines(near, look, room - 14) as [Line, ...Line[]];
  if (rest.length > 0) {
    const chars = [...cleanText(near)];
    while (chars.length > 1 && text.width(`${chars.join("")}\u2026`, look) > room) chars.pop();
    left = text.lines(`${chars.join("").trimEnd()}\u2026`, look, width)[0]!;
  }
  text.draw(left, look, x, y - left.baseline + right.baseline, width, pen.rtl ? "right" : "left");
}

const NOTHING: Highlight = () => ({ height: 0, gap: 0, draw: () => {} });

/** Sections that are only a few lines of text can stand side by side. */
export function groups({ pen, data }: Context, look: Look, column: number, limit: number): Section[][] {
  const short = (section: Section): boolean =>
    section.blocks.length > 0 && section.blocks.every((block) => block.kind === "text") &&
    heightWithGaps(blockPieces(pen, section.blocks, look, column, NOTHING)) <= limit;
  const result: Section[][] = [];
  for (let i = 0; i < data.sections.length; i += 1) {
    const [one, two] = [data.sections[i]!, data.sections[i + 1]];
    if (two !== undefined && short(one) && short(two)) {
      result.push([one, two]);
      i += 1;
    } else result.push([one]);
  }
  return result;
}

export function beside(pen: Pen, columns: readonly Piece[], width: number, space: number, gap: number): Piece {
  const column = (width - space * (columns.length - 1)) / columns.length;
  return {
    gap, height: Math.max(...columns.map((piece) => piece.height)),
    draw: (x, y) => columns.forEach((piece, index) => {
      piece.draw(x + (pen.rtl ? columns.length - 1 - index : index) * (column + space), y);
    }),
  };
}

type Cell = { height: number; draw(x: number, y: number, height: number): void };

export const columnWidth = (width: number, count: number, space: number): number => (width - space * (count - 1)) / Math.max(count, 1);

/** Rows of small cells, for example key numbers. */
export function grid<T>(pen: Pen, items: readonly T[], perRow: number, width: number, space: number, gap: number, cell: (item: T, index: number, width: number) => Cell): Piece[] {
  const column = columnWidth(width, perRow, space);
  const rows: Piece[] = [];
  for (let from = 0; from < items.length; from += perRow) {
    const cells = items.slice(from, from + perRow).map((item, index) => cell(item, from + index, column));
    const height = Math.max(...cells.map((item) => item.height));
    rows.push({
      height, gap: from === 0 ? gap : space,
      draw: (x, y) => cells.forEach((item, index) => {
        item.draw(x + (pen.rtl ? perRow - 1 - index : index) * (column + space), y, height);
      }),
    });
  }
  return rows;
}

export const perRow = (count: number): number => (count <= 4 ? count : count === 5 || count === 6 || count === 9 ? 3 : 4);

/** Name and value pairs in small columns: customer, dates, order number. */
export function detailPieces({ pen, text, data }: Context, label: Style, value: Style, width: number, gap: number): Piece[] {
  const count = data.details.length;
  const align = pen.rtl ? "right" : "left";
  return grid(pen, data.details, count === 1 || count === 2 ? count : count === 4 ? 2 : 3, width, 24, gap, (pair, _index, column) => {
    const [names, values] = [text.lines(pair.label, label, column), text.lines(pair.value, value, column)];
    return {
      height: heightOf(names) + 4 + heightOf(values),
      draw: (x, y) => {
        text.block(names, label, x, y, column, align);
        text.block(values, value, x, y + heightOf(names) + 4, column, align);
      },
    };
  });
}

/** Where the totals stand: after the last table, else after the last content. */
export function lastTable(data: PdfDoc): number {
  const last = (test: (section: Section) => boolean): number => data.sections.map(test).lastIndexOf(true);
  const at = last((section) => section.blocks.some((block) => block.kind === "table"));
  return at >= 0 ? at : last((section) => section.blocks.length > 0);
}

/** Heading and content of a section, with the totals when they belong here. */
export function sectionPieces({ pen, data }: Context, section: Section, look: Look, heading: Style, width: number, gap: number, under: number, highlight: Highlight): Piece[] {
  const content = blockPieces(pen, section.blocks, look, width, highlight);
  const title = textPieces(pen, section.heading, heading, width, gap).map((piece): Piece => ({ ...piece, keep: content.length > 0 }));
  if (content[0] !== undefined) content[0] = { ...content[0], gap: under };
  if (data.totals.length > 0 && section === data.sections[lastTable(data)]) {
    content.push(totalsPiece(pen, data.totals, look, width, 26));
  }
  return [...title, ...content];
}

export const joined = (...parts: string[]): string => parts.filter((part) => part !== "").join("  \u00b7  ");
