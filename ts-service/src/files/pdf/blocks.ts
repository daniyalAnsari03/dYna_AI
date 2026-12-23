import type { Palette } from "../palettes.js";
import type { FontDoc } from "./fonts.js";
import type { Block, Pair, TableBlock } from "./model.js";
import { heightOf, isRtl, mostlyUrdu, type Align, type Line, type Style, type TextEngine } from "./text.js";

/** A part of a page that is never cut. */
export type Piece = {
  height: number;
  /** space above it, not used at the top of a page */
  gap: number;
  /** stays on the page of the next piece */
  keep?: boolean;
  /** drawn again above this piece when it is the first one of a page */
  again?: Piece;
  draw(x: number, y: number): void;
};

export type TableLook = {
  head: { bg?: string; style: Style; padX: number; padY: number; line?: { width: number; color: string } };
  cell: { style: Style; padX: number; padY: number; line: string };
  strong: Style;
  stripe?: string;
  total: { bg?: string; style: Style; line: string };
  /** without a header: the last column is strong */
  lastStrong?: boolean;
  /** without a header: the first row starts at the very top */
  flush?: boolean;
};
export type Look = {
  body: Style;
  strong: Style;
  muted: Style;
  table: TableLook;
  colors: Palette;
  /** space between two blocks */
  gap: number;
  number: "circle" | "plain";
  /** items without a mark, one below the other */
  noBullets?: boolean;
};

export type Pen = { doc: FontDoc; text: TextEngine; rtl: boolean };

/** Lines of a text: a single line is never left alone on a page. */
export function textPieces(pen: Pen, text: string, style: Style, width: number, gap: number, align: Align = "start"): Piece[] {
  const lines = pen.text.lines(text, style, width);
  return lines.map((line, index) => ({
    height: line.height,
    gap: index === 0 ? gap : 0,
    keep: lines.length > 1 && (index === 0 || index === lines.length - 2),
    draw: (x, y) => pen.text.draw(line, style, x, y, width, align),
  }));
}

/** Several pieces that are always drawn together. */
export function together(pieces: readonly Piece[], gap: number, keep = false): Piece {
  const height = pieces.reduce((sum, piece, index) => sum + piece.height + (index === 0 ? 0 : piece.gap), 0);
  return {
    height, gap, keep,
    draw: (x, y) => {
      let at = y;
      pieces.forEach((piece, index) => {
        at += index === 0 ? 0 : piece.gap;
        piece.draw(x, at);
        at += piece.height;
      });
    },
  };
}

export const heightWithGaps = (pieces: readonly Piece[]): number => together(pieces, 0).height;

function listPieces(pen: Pen, items: readonly string[], numbered: boolean, look: Look, width: number, gap: number): Piece[] {
  const { body, colors } = look;
  const circle = numbered && look.number === "circle" && items.length < 100;
  const bare = !numbered && look.noBullets === true;
  const indent = bare ? 0 : circle ? 46 : numbered ? pen.text.width(`${items.length}.`, look.strong) + 12 : 20;
  return items.flatMap((item, index) => {
    const lines = pen.text.lines(item, body, width - indent);
    const rtl = lines[0]!.rtl;
    return lines.map((line, row): Piece => {
      const first = row === 0;
      const height = circle && lines.length === 1 ? Math.max(32, line.height) : line.height;
      return {
        height,
        gap: first ? (index === 0 ? gap : circle ? 10 : bare ? 8 : 6) : 0,
        // neither the first nor the last item stands alone
        keep: (lines.length > 1 && (first || row === lines.length - 2)) ||
          (row === lines.length - 1 && items.length > 1 && (index === 0 || index === items.length - 2)),
        draw: (x, y) => {
          const top = y + (height - line.height) / 2;
          pen.text.draw(line, body, rtl ? x : x + indent, top, width - indent);
          if (!first || bare) return;
          const middle = top + line.baseline - body.size * 0.34;
          if (circle) {
            const cx = rtl ? x + width - 16 : x + 16;
            pen.doc.circle(cx, middle, 16).fill(colors.main);
            const style: Style = { ...look.strong, weight: 700, color: "#ffffff", leading: 1 };
            const label = pen.text.lines(String(index + 1), style, 60, "ltr")[0]!;
            pen.text.draw(label, style, cx - 30, middle - label.baseline + style.size * 0.35, 60, "center");
          } else if (numbered) {
            const label = pen.text.lines(`${index + 1}.`, look.strong, 80, "ltr")[0]!;
            pen.text.draw(label, look.strong, rtl ? x + width - label.width : x, top + line.baseline - label.baseline, label.width, "left");
          } else {
            pen.doc.circle(rtl ? x + width - 5 : x + 5, middle, 2.6).fill(colors.main);
          }
        },
      };
    });
  });
}

const AMOUNT = /^[-+(]?\s*(?:rs\.?|pkr|usd|eur|gbp|aed|sar|inr|\$|€|£|₹)?\s*[-+]?\d[\d,.]*/iu;
const DAY = /^\d{1,2}[ ./-](?:\d{1,2}|\p{L}{3,9})[ ./-]\d{2,4}$|^\d{4}-\d{2}-\d{2}/u;

/** Columns of amounts stand on the far side, like in the designs. */
export function amountColumns(table: TableBlock): boolean[] {
  const count = table.rows[0]!.length;
  if (table.record === true) return Array.from({ length: count }, () => false);
  return Array.from({ length: count }, (_, index) => {
    if (index === 0) return false;
    if (count === 2 && table.columns.length === 0) return true;
    const cells = table.rows.map((row) => row[index]!).filter((cell) => cell !== "" && cell !== "-" && cell !== "—");
    const amounts = cells.filter((cell) => AMOUNT.test(cell) && !DAY.test(cell) && cell.length <= 40);
    return cells.length > 0 && amounts.length / cells.length >= 0.8;
  });
}

const CHUNK = 18;

/** Columns that fit get what they need; the long ones share the rest. */
function shareWidth(limits: readonly { full: number; least: number }[], amounts: readonly boolean[], width: number): number[] {
  const sum = (list: readonly number[]) => list.reduce((all, item) => all + item, 0);
  const full = sum(limits.map((item) => item.full));
  const least = sum(limits.map((item) => item.least));
  if (full <= width) {
    const share = limits.map((item, index) => (amounts[index] ? item.full * 0.6 : item.full + 60));
    return limits.map((item, index) => item.full + ((width - full) * share[index]!) / sum(share));
  }
  if (least > width) return limits.map((item) => (width * item.least) / least);
  const given = limits.map((item) => item.least);
  let left = width - least;
  let open = limits.map((item, index) => index).filter((index) => limits[index]!.full > given[index]!);
  while (left > 0.01 && open.length > 0) {
    const part = left / open.length;
    for (const index of open) {
      const more = Math.min(part, limits[index]!.full - given[index]!);
      given[index]! += more;
      left -= more;
    }
    open = open.filter((index) => limits[index]!.full - given[index]! > 0.01);
  }
  return given;
}

type Limits = { full: number; least: number }[];
const enough = (limits: Limits, width: number) => limits.reduce((sum, item) => sum + item.least, 0) <= width;
const SCALES = [1, 0.93, 0.86, 0.8] as const;
/** A table with so few rows is easier to read as name and value lines. */
const MOST_RECORDS = 3;
const MANY_COLUMNS = 5;
/** A long text squeezed into a narrow column of many short lines. */
const tall = (limits: Limits, widths: readonly number[]) => limits.some((item, index) => item.full > widths[index]! * 4);

function smaller(look: Look, scale: number): Look {
  if (scale === 1) return look;
  const { head, cell, strong, total } = look.table;
  const small = (used: Style): Style => ({ ...used, size: used.size * scale });
  const pad = (value: number) => value * scale * scale;
  return {
    ...look, strong: small(look.strong),
    table: {
      ...look.table, strong: small(strong), total: { ...total, style: small(total.style) },
      head: { ...head, style: small(head.style), padX: pad(head.padX) }, cell: { ...cell, style: small(cell.style), padX: pad(cell.padX) },
    },
  };
}

/** What each column needs: `least` keeps its longest word and a whole amount in one piece. */
function columnLimits(pen: Pen, table: TableBlock, look: Look, width: number): Limits {
  const { head, cell, strong } = look.table;
  const count = table.rows[0]!.length;
  const amounts = amountColumns(table);
  const names = table.columns.length > 0;
  const measured = table.rows.length > 400 ? table.rows.filter((_, index) => index % Math.ceil(table.rows.length / 400) === 0) : table.rows;
  return Array.from({ length: count }, (_, index) => {
    const style = index === 0 ? strong : cell.style;
    const texts = measured.map((row) => row[index]!);
    const wide = (text: string, used: Style) => Math.max(0, ...text.split("\n").map((line) => pen.text.width(line, used)));
    const word = (text: string, used: Style) => Math.max(0, ...text.split(/\s+/u).map((part) => pen.text.width(part, used)));
    const full = Math.max(names ? wide(table.columns[index]!, head.style) : 0, ...texts.map((text) => wide(text, style)));
    const least = Math.max(names ? word(table.columns[index]!, head.style) : 0, ...texts.map((text) => word(text, style)));
    const pad = cell.padX > 0 ? cell.padX * 2 : 14;
    // an amount is not broken, "Rs" and its number stay together
    const smallest = amounts[index] && full < width / 4 ? full : least;
    return { full: full + pad + 1, least: Math.min(smallest + pad + 1, width / Math.min(count, 2)) };
  });
}

/** Parts of a table that has too many columns; each part starts with the first column. */
function columnParts(table: TableBlock, limits: Limits, width: number): TableBlock[] {
  const parts: number[][] = [];
  let open: number[] = [0];
  let used = limits[0]!.least;
  for (let index = 1; index < limits.length; index += 1) {
    if (open.length > 1 && used + limits[index]!.least > width) {
      parts.push(open);
      open = [0];
      used = limits[0]!.least;
    }
    open.push(index);
    used += limits[index]!.least;
  }
  parts.push(open);
  const only = (row: readonly string[], part: readonly number[]) => part.map((index) => row[index]!);
  return parts.map((part) => ({
    ...table, columns: table.columns.length === 0 ? [] : only(table.columns, part), rows: table.rows.map((row) => only(row, part)),
  }));
}

/** Words and numbers stay whole: smaller letters first, then another shape of the table. */
function tablePieces(pen: Pen, table: TableBlock, look: Look, width: number, gap: number): Piece[] {
  const few = table.columns.length >= MANY_COLUMNS && table.rows.length <= MOST_RECORDS;
  for (const scale of SCALES) {
    const used = smaller(look, scale);
    const limits = columnLimits(pen, table, used, width);
    if (!enough(limits, width)) continue;
    if (few && tall(limits, shareWidth(limits, amountColumns(table), width))) break;
    return drawTable(pen, table, used, width, gap);
  }
  if (few) {
    return table.rows.flatMap((row, index) => {
      const lines = table.columns.map((name, at) => [name, row[at]!]).filter(([, value]) => value !== "");
      return lines.length === 0 ? [] : drawTable(pen, { kind: "table", columns: [], rows: lines, total: false, record: true }, look, width, index === 0 ? gap : look.gap * 2);
    });
  }
  const used = smaller(look, 0.93);
  return columnParts(table, columnLimits(pen, table, used, width), width)
    .flatMap((part, index) => drawTable(pen, part, used, width, index === 0 ? gap : look.gap * 2));
}

function drawTable(pen: Pen, table: TableBlock, look: Look, width: number, gap: number): Piece[] {
  const { head, cell, strong, stripe, total } = look.table;
  const count = table.rows[0]!.length;
  const amounts = amountColumns(table);
  const urdu = pen.rtl || mostlyUrdu([...table.columns, ...table.rows.flat()]);
  const names = table.columns.length > 0;
  const limits = columnLimits(pen, table, look, width);
  const widths = shareWidth(limits, amounts, width);
  const lefts = widths.map((_, index) => {
    const before = widths.slice(0, index).reduce((sum, item) => sum + item, 0);
    return urdu ? width - before - widths[index]! : before;
  });
  const near: Align = urdu ? "right" : "left";
  const far: Align = urdu ? "left" : "right";
  const inside = (index: number, padX: number): { x: number; w: number } => {
    // without side padding the outer columns touch the edges of the table
    const pad = padX > 0 ? padX : 7;
    const outer = padX > 0 ? padX : 0;
    const [start, end] = [index === 0 ? outer : pad, index === count - 1 ? outer : pad];
    return { x: lefts[index]! + (urdu ? end : start), w: Math.max(8, widths[index]! - start - end) };
  };
  const cells = (texts: readonly string[], styles: (index: number) => Style, padX: number): Line[][] =>
    texts.map((text, index) => pen.text.lines(text, styles(index), inside(index, padX).w));
  const drawCells = (rows: Line[][], styles: (index: number) => Style, padX: number, x: number, y: number, height: number) => {
    const top = Math.max(0, ...rows.map((lines) => lines[0]?.baseline ?? 0));
    rows.forEach((lines, index) => {
      const area = inside(index, padX);
      const shift = lines.length === 1 && height > 0 ? top - lines[0]!.baseline : 0;
      pen.text.block(lines, styles(index), x + area.x, y + shift, area.w, amounts[index] ? far : near);
    });
  };

  let header: Piece | undefined;
  if (names) {
    const lines = cells(table.columns, () => head.style, head.padX);
    const inner = Math.max(...lines.map(heightOf));
    const height = inner + head.padY * 2 + (head.line?.width ?? 0);
    header = {
      height, gap, keep: true,
      draw: (x, y) => {
        if (head.bg !== undefined) pen.doc.rect(x, y, width, height).fill(head.bg);
        drawCells(lines, () => head.style, head.padX, x, y + head.padY, inner);
        if (head.line !== undefined) pen.doc.rect(x, y + height - head.line.width, width, head.line.width).fill(head.line.color);
      },
    };
  }

  const pieces: Piece[] = header === undefined ? [] : [header];
  table.rows.forEach((row, rowIndex) => {
    const last = table.total && rowIndex === table.rows.length - 1;
    const styles = (index: number): Style => (last ? total.style : index === 0 || (index === count - 1 && !names && table.record !== true && look.table.lastStrong === true) ? (index === 0 ? strong : look.strong) : cell.style);
    const all = cells(row, styles, cell.padX);
    const longest = Math.max(...all.map((lines) => lines.length));
    const bg = last ? total.bg : stripe !== undefined && rowIndex % 2 === 1 ? stripe : undefined;
    for (let from = 0; from < longest; from += CHUNK) {
      const part = all.map((lines) => lines.slice(from, from + CHUNK));
      const inner = Math.max(...part.map(heightOf));
      const [start, end] = [from === 0, from + CHUNK >= longest];
      const above = start && !(rowIndex === 0 && !names && look.table.flush === true) ? cell.padY : 0;
      const height = inner + above + (end ? cell.padY : 0);
      pieces.push({
        height,
        gap: header === undefined && rowIndex === 0 && start ? gap : 0,
        keep: end && table.total && rowIndex === table.rows.length - 2,
        ...(header === undefined ? {} : { again: { ...header, gap: 0 } }),
        draw: (x, y) => {
          if (bg !== undefined) pen.doc.rect(x, y, width, height).fill(bg);
          if (last && start) pen.doc.rect(x, y, width, 2).fill(total.line);
          drawCells(part, styles, cell.padX, x, y + above, longest === 1 ? inner : 0);
          if (end && !last) pen.doc.rect(x, y + height - 1, width, 1).fill(cell.line);
        },
      });
    }
  });
  return pieces;
}

/** 42000 becomes 42k, the exact numbers belong in a table. */
export function shortNumber(value: number, unit: string): string {
  const size = Math.abs(value);
  const [divided, ending] = size >= 1e9 ? [value / 1e9, "B"] : size >= 1e6 ? [value / 1e6, "M"] : size >= 1e4 ? [value / 1e3, "k"] : [value, ""];
  const text = divided.toLocaleString("en-US", { maximumFractionDigits: size >= 1e4 ? 1 : 2 }) + ending;
  if (unit === "") return text;
  if (unit === "%") return `${text}%`;
  return /^(?:rs\.?|pkr|usd|eur|gbp|aed|sar|inr|[$€£₹])$/iu.test(unit) ? (unit.length === 1 ? unit + text : `${unit} ${text}`) : text;
}

function chartPieces(pen: Pen, chart: Extract<Block, { kind: "chart" }>, look: Look, width: number, gap: number): Piece[] {
  const { colors } = look;
  const small: Style = { ...look.strong, size: 12, color: colors.muted, leading: 1.5 };
  const label: Style = { ...look.muted, size: 12, leading: 1.5 };
  const count = chart.values.length;
  const [low, high] = [Math.min(0, ...chart.values), Math.max(0, ...chart.values)];
  const span = high - low || 1;
  const best = chart.values.indexOf(Math.max(...chart.values));
  const values = chart.values.map((value) => shortNumber(value, chart.unit));
  const column = width / count;
  const urduLabels = mostlyUrdu(chart.labels);
  const fits = count <= 12 && chart.labels.every((text) => pen.text.width(text, label) <= column * 1.7) &&
    values.every((text) => pen.text.width(text, small) <= column - 4);
  if (fits) {
    const names = chart.labels.map((text) => pen.text.lines(text, label, column - 8));
    const nameHeight = Math.max(...names.map(heightOf));
    const area = 126;
    const zero = 24 + (high / span) * area;
    return [{
      height: 24 + area + (low < 0 ? 20 : 0) + 6 + nameHeight,
      gap,
      draw: (x, y) => {
        chart.values.forEach((value, position) => {
          const slot = urduLabels || pen.rtl ? count - 1 - position : position;
          const left = x + slot * column;
          const bar = Math.max(value === 0 ? 0 : 1.5, (Math.abs(value) / span) * area);
          const wide = Math.min(column * 0.6, 70);
          const top = y + (value >= 0 ? zero - bar : zero);
          if (bar > 0) pen.doc.roundedRect(left + (column - wide) / 2, top, wide, bar, Math.min(3, bar / 2)).fill(position === best ? colors.main : colors.mid);
          const text = pen.text.lines(values[position]!, small, column + 20, "ltr")[0]!;
          pen.text.draw(text, small, left - 10, value >= 0 ? top - 21 : top + bar + 2, column + 20, "center");
          pen.text.block(names[position]!, label, left + 4, y + 24 + area + (low < 0 ? 20 : 0) + 6, column - 8, "center");
        });
        if (low < 0) pen.doc.rect(x, y + zero, width, 1).fill(colors.line);
      },
    }];
  }
  // many or long names: bars from the side
  const nameWidth = Math.min(width * 0.36, Math.max(...chart.labels.map((text) => pen.text.width(text, label))) + 4);
  const valueWidth = Math.max(...values.map((text) => pen.text.width(text, small))) + 14;
  const area = width - nameWidth - 14 - valueWidth;
  const rtl = pen.rtl || urduLabels;
  return chart.values.map((value, position): Piece => {
    const lines = pen.text.lines(chart.labels[position]!, label, nameWidth);
    const height = Math.max(24, heightOf(lines) + 4);
    return {
      height, gap: position === 0 ? gap : 4, keep: position === 0 || position === count - 2,
      draw: (x, y) => {
        const bar = Math.max(value === 0 ? 0 : 1.5, (Math.abs(value) / Math.max(high, -low, 1e-9)) * area);
        pen.text.block(lines, label, rtl ? x + width - nameWidth : x, y + (height - heightOf(lines)) / 2, nameWidth, rtl ? "right" : "left");
        const from = rtl ? x + width - nameWidth - 14 - bar : x + nameWidth + 14;
        if (bar > 0) pen.doc.roundedRect(from, y + height / 2 - 8, bar, 16, Math.min(3, bar / 2)).fill(position === best ? colors.main : colors.mid);
        const text = pen.text.lines(values[position]!, small, valueWidth, "ltr")[0]!;
        pen.text.draw(text, small, rtl ? from - 8 - text.width : from + bar + 8, y + (height - text.height) / 2, text.width, "left");
      },
    };
  });
}

/** Subtotal, discount and total; the last line is the big one. */
export function totalsPiece(pen: Pen, totals: readonly Pair[], look: Look, width: number, gap: number): Piece {
  const box = Math.min(width, 310);
  const big: Style = { ...look.strong, size: 19, weight: 600, color: "#ffffff", leading: 1.4 };
  const rows = totals.map((pair, index) => {
    const last = index === totals.length - 1;
    const style = last ? big : look.body;
    const value = pen.text.lines(pair.value, style, box * 0.62, "ltr");
    const label = pen.text.lines(pair.label, style, box - 48 - Math.max(...value.map((line) => line.width)));
    const pad = last ? 14 : 6;
    return { last, style, value, label, pad, height: Math.max(heightOf(value), heightOf(label)) + pad * 2, above: last && index > 0 ? 8 : 0 };
  });
  return {
    height: rows.reduce((sum, row) => sum + row.height + row.above, 0), gap,
    draw: (x, y) => {
      const left = pen.rtl ? x : x + width - box;
      let at = y;
      for (const row of rows) {
        at += row.above;
        if (row.last) pen.doc.rect(left, at, box, row.height).fill(look.colors.main);
        pen.text.block(row.label, row.style, left + 18, at + row.pad, box - 36, pen.rtl ? "right" : "left");
        pen.text.block(row.value, row.style, left + 18, at + row.pad, box - 36, pen.rtl ? "left" : "right");
        at += row.height;
      }
    },
  };
}

/** A quiet highlight: a bar in the accent colour beside the text. */
export function sideNote(pen: Pen, number: string, text: string, look: Look, width: number, gap: number, bar: string): Piece {
  const inner = width - 24;
  const big: Style = { ...look.strong, size: 32, color: look.colors.main, leading: 1.25 };
  const said: Style = { ...look.body, size: look.body.size * 1.12 };
  const numbers = number === "" ? [] : pen.text.lines(number, big, inner);
  const lines = text === "" ? [] : pen.text.lines(text, said, inner);
  const height = heightOf(numbers) + heightOf(lines) + 8;
  const rtl = lines[0]?.rtl ?? isRtl(number);
  return {
    height, gap,
    draw: (x, y) => {
      pen.doc.rect(rtl ? x + width - 4 : x, y, 4, height).fill(bar);
      const left = rtl ? x : x + 24;
      const used = pen.text.block(numbers, big, left, y + 4, inner, rtl ? "right" : "left");
      pen.text.block(lines, said, left, y + 4 + used, inner);
    },
  };
}

export type Highlight = (number: string, text: string, width: number, gap: number) => Piece;

export function blockPieces(pen: Pen, blocks: readonly Block[], look: Look, width: number, highlight: Highlight): Piece[] {
  return blocks.flatMap((block, index) => {
    const gap = index === 0 ? 0 : look.gap;
    switch (block.kind) {
      case "text": {
        const pieces = textPieces(pen, block.text, look.body, width, gap);
        // "Do this first:" stays with what follows
        if (/[:\u061b]$/u.test(block.text) && index < blocks.length - 1) pieces[pieces.length - 1] = { ...pieces.at(-1)!, keep: true };
        return pieces;
      }
      case "list": return listPieces(pen, block.items, block.numbered, look, width, gap);
      case "table": return tablePieces(pen, block, look, width, gap);
      case "chart": return chartPieces(pen, block, look, width, gap);
      case "highlight": return [highlight(block.number, block.text, width, gap)];
    }
  });
}
