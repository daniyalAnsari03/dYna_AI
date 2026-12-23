import ExcelJS from "exceljs";
import JSZip from "jszip";
import { PALETTES, type Palette } from "../palettes.js";
import { isRtl } from "../pdf/text.js";
import { sumOf, type Cell, type Column, type Sheet, type XlsxDesign, type XlsxLayout } from "./model.js";

/** Draws the sheets in one of the six Excel designs. */

type Font = Partial<ExcelJS.Font>;
type Edge = { style: ExcelJS.BorderStyle; color: string };
type Line = { top?: Edge; bottom?: Edge; right?: Edge };
type Paint = { font?: Font & { ink?: string }; fill?: string | undefined; line?: Line; align?: "near" | "far" | "center"; indent?: number; wrap?: boolean };
type Row = (index: number) => Paint;

type Design = {
  header: { height: number; paint: Row };
  row: { height: number; paint: (column: number, row: number) => Paint };
  group?: { height: number; paint: Row };
  total: { height: number; paint: Row };
  /** color of the page, also beside the table */
  page?: string;
  /** words of a status column: colored cells or colored text */
  status: "cell" | "text";
  center?: boolean;
};

const argb = (hex: string): string => `FF${hex.slice(1).toUpperCase()}`;
/** Light enough to read the number on it. */
const barColor = (hex: string): string =>
  `#${[1, 3, 5].map((at) => Math.round(Number.parseInt(hex.slice(at, at + 2), 16) * 0.6 + 102).toString(16).padStart(2, "0")).join("")}`;
const px = (height: number): number => height * 0.75;
const GOOD = /^(?:in stock|available|paid|done|complete[d]?|active|yes|delivered|approved|ok|open|ready|won|finished|on track|جاری|مکمل|ادا شدہ)$/iu;
const WAIT = /^(?:low|low stock|pending|partial(?:ly paid)?|processing|due soon|in progress|waiting|draft|shipped|on hold|new|زیر التوا)$/iu;
const BAD = /^(?:out|out of stock|overdue|cancell?ed|failed|rejected|unpaid|late|inactive|no|lost|refunded|expired|blocked|منسوخ)$/iu;
const SIGNS = { good: ["#dff1e4", "#1f6b45"], wait: ["#fdf0cf", "#7d5200"], bad: ["#fbdcd8", "#a32a1c"] } as const;

function letter(column: number): string {
  let name = "";
  for (let at = column; at > 0; at = Math.floor((at - 1) / 26)) name = String.fromCharCode(65 + ((at - 1) % 26)) + name;
  return name;
}

/** About how many letters a value takes in its cell. */
function lengthOf(cell: Cell): number {
  const { value, format } = cell;
  if (value === null) return 0;
  if (value instanceof Date) return format?.includes("hh") ? 18 : 12;
  if (typeof value === "boolean") return 5;
  if (typeof value === "number") {
    if (format?.endsWith("%")) return 6;
    const unit = /^"([^"]*)"/u.exec(format ?? "")?.[1] ?? "";
    return unit.length + value.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: format?.endsWith(".00") ? 2 : 0 }).length;
  }
  return Math.max(...value.split("\n").map((line) => [...line].length));
}

const WIDEST = 46;

class SheetWriter {
  row = 0;
  readonly widths: number[];
  readonly count: number;

  constructor(readonly ws: ExcelJS.Worksheet, readonly sheet: Sheet, readonly colors: Palette) {
    this.count = sheet.columns.length;
    const filter = this.filtered ? 3 : 0;
    this.widths = sheet.columns.map((column, index) => {
      if (column.mark) return Math.max(8, Math.min(14, [...(column.name.split("/").pop() ?? "").trim()].length + 2));
      const cells = sheet.groups.flatMap((group) => group.rows.map((row) => lengthOf(row[index]!)));
      const total = column.total ? lengthOf({ value: sumOf(sheet.groups.flatMap((group) => group.rows), index), format: this.formatOf(index) }) + 1 : 0;
      const names = sheet.grouped && index === 0 ? Math.max(...sheet.groups.map((group) => group.name.length)) : 0;
      let longest = 0;
      for (const size of cells) longest = Math.max(longest, size);
      const header = Math.min(24, [...column.name].length) + filter;
      return Math.min(WIDEST, Math.max(9, header + 2, longest + 3 + (index === 0 ? 2 : 0) + (column.bar ? 4 : 0), total + 3, names + 5));
    });
    // a very small table is made as wide as its title needs
    const sum = this.widths.reduce((all, width) => all + width, 0);
    const marks = sheet.columns.some((column) => column.mark);
    const least = Math.max(Math.min(70, [...sheet.title].length * 1.7 + ([...sheet.subtitle].length > 0 ? 6 : 0) + 4), marks ? 0 : Math.min(86, sum * 1.4));
    if (sum < least) this.widths = this.widths.map((width) => width * (least / sum));
    this.widths.forEach((width, index) => { ws.getColumn(index + 1).width = width; });
  }

  get filtered(): boolean {
    return !this.sheet.grouped && this.sheet.groups[0]!.rows.length >= 5 && !this.sheet.columns.some((column) => column.mark);
  }

  formatOf(index: number): string {
    for (const group of this.sheet.groups) for (const row of group.rows) if (typeof row[index]!.value === "number" && row[index]!.format) return row[index]!.format!;
    return "#,##0";
  }

  add(height: number): number {
    this.row += 1;
    this.ws.getRow(this.row).height = px(height);
    return this.row;
  }

  put(row: number, column: number, cell: Cell | { formula: string; result: number; format: string }, paint: Paint, urdu = false): void {
    const target = this.ws.getCell(row, column);
    if ("formula" in cell) target.value = { formula: cell.formula, result: cell.result };
    else if (cell.value !== null) target.value = cell.value;
    if (cell.format !== undefined) target.numFmt = cell.format;
    const { ink = this.colors.ink, ...font } = paint.font ?? {};
    target.font = { name: "Calibri", size: 11.5, ...font, color: { argb: argb(ink) } };
    if (paint.fill !== undefined) target.fill = { type: "pattern", pattern: "solid", fgColor: { argb: argb(paint.fill) } };
    if (paint.line !== undefined) {
      const border: Partial<ExcelJS.Borders> = {};
      for (const side of ["top", "bottom", "right"] as const) {
        const edge = paint.line[side];
        if (edge !== undefined) border[side === "right" && this.sheet.rtl ? "left" : side] = { style: edge.style, color: { argb: argb(edge.color) } };
      }
      target.border = border;
    }
    const near = this.sheet.rtl || urdu ? "right" : "left";
    const far = near === "right" ? "left" : "right";
    const horizontal = paint.align === "center" ? "center" : paint.align === "far" ? (this.sheet.rtl ? far : "right") : near;
    target.alignment = {
      vertical: "middle", horizontal,
      ...(paint.wrap === true ? { wrapText: true } : {}),
      ...(paint.indent !== undefined && horizontal !== "center" ? { indent: paint.indent } : {}),
      ...(typeof target.value === "string" && (urdu || isRtl(target.value)) ? { readingOrder: "rtl" as const } : {}),
    };
  }

  /** One text over several columns. */
  span(row: number, from: number, to: number, cell: Cell, paint: Paint): void {
    for (let column = from; column <= to; column += 1) this.put(row, column, column === from ? cell : { value: null }, paint, column === from && typeof cell.value === "string" && isRtl(cell.value));
    if (to > from) this.ws.mergeCells(row, from, row, to);
  }

  /** Title on one side, period or date on the other when both have room. */
  title(height: number, paint: Paint, small: Paint, size: number): void {
    const { title, subtitle } = this.sheet;
    const need = (text: string, points: number) => ([...text].length * points) / 10.5 + 3;
    const total = this.widths.reduce((sum, width) => sum + width, 0);
    let split = this.count;
    if (subtitle !== "" && this.count > 1 && need(title, size) + need(subtitle, 12) <= total) {
      let right = 0;
      while (split > 1 && right < need(subtitle, 12)) right += this.widths[(split -= 1)]!;
      if (total - right < need(title, size)) split = this.count;
    }
    const lines = Math.ceil(need(title, size) / Math.max(total, 1));
    const row = this.add(height + (lines - 1) * size * 1.7);
    this.span(row, 1, split, { value: title, format: "@" }, { ...paint, wrap: lines > 1 });
    if (split < this.count) this.span(row, split + 1, this.count, { value: subtitle, format: "@" }, { ...small, align: "far" });
    else if (subtitle !== "") {
      const rows = Math.ceil(need(subtitle, 12) / Math.max(total, 1));
      this.span(this.add(8 + rows * 19), 1, this.count, { value: subtitle, format: "@" }, { ...small, wrap: rows > 1 });
    }
  }

  /** Key numbers next to each other, each over some columns. */
  numbers(label: Paint, value: Paint, gap: number, sizes: [number, number]): void {
    const list = this.sheet.numbers;
    if (list.length === 0) return;
    const most = Math.max(1, Math.min(this.count, 4));
    for (let from = 0; from < list.length; from += most) {
      const part = list.slice(from, from + most);
      const [names, values] = [this.add(sizes[0]), this.add(sizes[1])];
      let start = 1;
      part.forEach((item, index) => {
        const end = index === part.length - 1 ? this.count : Math.max(start, Math.round(((index + 1) * this.count) / part.length));
        this.span(names, start, end, { value: item.label, format: "@" }, label);
        this.span(values, start, end, item.cell, { ...value, align: "near" });
        start = end + 1;
      });
    }
    if (gap > 0) this.space(gap);
  }

  private fillOf(color: string): ExcelJS.Fill {
    return { type: "pattern", pattern: "solid", fgColor: { argb: argb(color) } };
  }

  /** Color of the whole page. Before the first cell: it would paint over them. */
  paper(color: string): void {
    for (let column = 1; column <= this.count + 14; column += 1) {
      this.ws.getColumn(column).fill = this.fillOf(color);
      if (column > this.count) this.ws.getColumn(column).width = 9;
    }
  }

  space(height: number, fill?: string): void {
    const row = this.add(height);
    if (fill !== undefined) for (let column = 1; column <= this.count; column += 1) this.ws.getCell(row, column).fill = { type: "pattern", pattern: "solid", fgColor: { argb: argb(fill) } };
  }

  private height(cells: readonly Cell[], least: number): number {
    let lines = 1;
    cells.forEach((cell, index) => {
      if (typeof cell.value !== "string") return;
      const wide = this.widths[index]! - 2;
      lines = Math.max(lines, cell.value.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(([...line].length * 1.05) / wide)), 0));
    });
    // Excel allows 409 points for one row
    return Math.min(540, least + (lines - 1) * 20);
  }

  private align(column: Column, design: Design, index: number): "near" | "far" | "center" {
    if (column.mark || (design.center === true && index > 0)) return "center";
    if (column.type === "status" && design.status === "cell") return "center";
    return column.amount ? "far" : "near";
  }

  private statusPaint(value: string, design: Design, first: string): Paint {
    const kind = GOOD.test(value.trim()) ? "good" : WAIT.test(value.trim()) ? "wait" : BAD.test(value.trim()) ? "bad" : null;
    if (design.status === "cell") {
      const [fill, ink] = kind === null ? [this.colors.soft, this.colors.main] : SIGNS[kind];
      return { fill, font: { bold: true, ink }, line: { bottom: { style: "thin", color: "#ffffff" } } };
    }
    if (kind === "bad") return { font: { bold: true, ink: SIGNS.bad[1] } };
    return value === first ? { font: { bold: true, ink: this.colors === PALETTES.black ? this.colors.accent : this.colors.main } } : { font: { ink: this.colors.muted } };
  }

  /** Header, rows, sums and everything Excel needs around them. */
  table(design: Design): void {
    const { sheet, ws, colors } = this;
    const { columns } = sheet;
    const marks = columns.findIndex((column) => column.mark);
    const grouped = marks > 0 && columns.slice(marks).every((column) => /\S\s*\/\s*\S/u.test(column.name));
    const heads = columns.map((column) => (grouped && column.mark ? column.name.split("/").slice(1).join("/").trim() : column.name));
    if (grouped) {
      // "January / Week 1": the months stand above the weeks
      const row = this.add(26);
      for (let index = 0; index < marks; index += 1) this.put(row, index + 1, { value: null }, { ...design.header.paint(index), line: {} });
      let start = marks;
      const name = (index: number) => columns[index]!.name.split("/")[0]!.trim();
      while (start < columns.length) {
        let end = start;
        while (end + 1 < columns.length && name(end + 1) === name(start)) end += 1;
        this.span(row, start + 1, end + 1, { value: name(start), format: "@" }, {
          fill: colors.line, font: { bold: true, ink: colors.main }, align: "center", line: { right: { style: "medium", color: "#ffffff" } },
        });
        start = end + 1;
      }
    }
    const lines = Math.max(1, ...heads.map((name, index) => Math.ceil([...name].length / Math.max(4, this.widths[index]! - (this.filtered ? 4 : 1)))));
    const header = this.add(design.header.height + (lines - 1) * 19);
    columns.forEach((column, index) => this.put(header, index + 1, { value: heads[index]!, format: "@" }, {
      ...design.header.paint(index), align: this.align(column, design, index), wrap: lines > 1,
    }, column.urdu));

    const tones = [colors.mid, colors.accent, "#7fb8a4", "#d98a8a", "#8fa9cf", "#c9b27c"];
    const people = new Map<string, string>();
    const groupRows: number[] = [];
    const first = header + 1;
    let counter = 0;
    const firstStatus = new Map<number, string>();
    for (const group of sheet.groups) {
      if (sheet.grouped && design.group !== undefined) {
        const row = this.add(design.group.height);
        groupRows.push(row);
        columns.forEach((column, index) => {
          const paint = { ...design.group!.paint(index), align: this.align(column, design, index) };
          if (index === 0) this.put(row, 1, { value: group.name, format: "@" }, paint, isRtl(group.name));
          else if (column.total) {
            this.put(row, index + 1, {
              formula: `SUM(${letter(index + 1)}${row + 1}:${letter(index + 1)}${row + group.rows.length})`,
              result: sumOf(group.rows, index), format: this.formatOf(index),
            }, paint);
          } else this.put(row, index + 1, { value: null }, paint);
        });
      }
      for (const cells of group.rows) {
        const row = this.add(this.height(cells, design.row.height));
        const wraps = cells.map((cell, index) => typeof cell.value === "string" && [...cell.value].length > this.widths[index]! - 2);
        columns.forEach((column, index) => {
          const base = design.row.paint(index, counter);
          const cell = cells[index]!;
          let paint: Paint = { ...base, align: this.align(column, design, index), wrap: wraps[index]! || (typeof cell.value === "string" && cell.value.includes("\n")) };
          if (sheet.grouped && index === 0) paint.indent = 1;
          if (column.type === "status" && typeof cell.value === "string") {
            if (!firstStatus.has(index)) firstStatus.set(index, cell.value);
            paint = { ...paint, ...this.statusPaint(cell.value, design, firstStatus.get(index)!) };
          }
          if (column.type === "change" && typeof cell.value === "number") {
            paint.font = cell.value < 0 ? { ...base.font, bold: true, ink: "#a32a1c" } : { ...base.font, ink: "#2f6b3f" };
          }
          if (column.mark) {
            const person = marks > 1 ? String(cells[1]!.value ?? "") : "";
            if (!people.has(person)) people.set(person, tones[people.size % tones.length]!);
            const thin = { style: "thin" as const, color: "#ffffff" };
            this.put(row, index + 1, { value: null }, cell.value === true
              ? { fill: people.get(person)!, line: { top: { style: "thick", color: "#ffffff" }, bottom: thin, right: thin } }
              : { ...(design.page === undefined ? {} : { fill: design.page }), line: { bottom: { style: "thin", color: colors.line }, right: { style: "thin", color: colors.line } } });
            return;
          }
          this.put(row, index + 1, cell, paint, column.urdu);
        });
        counter += 1;
      }
    }
    const last = this.row;
    if (sheet.totals && last >= first) this.total(design, first, last, groupRows);

    columns.forEach((column, index) => {
      if (!column.bar || last - first < 1) return;
      const name = letter(index + 1);
      ws.addConditionalFormatting({
        ref: `${name}${first}:${name}${last}`,
        rules: [{
          type: "dataBar", priority: 1, gradient: false, border: false, minLength: 0, maxLength: 100,
          cfvo: [{ type: "num", value: 0 }, { type: "max" }], color: { argb: argb(barColor(this.colors.mid)) },
        } as unknown as ExcelJS.ConditionalFormattingRule],
      });
    });
    if (this.filtered && last >= first) ws.autoFilter = { from: { row: header, column: 1 }, to: { row: last, column: this.count } };
    const size = this.widths.reduce((sum, width) => sum + width, 0);
    ws.views = [{
      state: "frozen", ySplit: header, xSplit: marks > 0 ? Math.min(marks, 2) : this.count > 7 ? 1 : 0,
      showGridLines: false, rightToLeft: sheet.rtl, activeCell: "A1",
    }];
    ws.properties.tabColor = { argb: argb(colors.main) };
    ws.pageSetup = {
      paperSize: 9, orientation: size > 95 ? "landscape" : "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.45, right: 0.45, top: 0.55, bottom: 0.65, header: 0.3, footer: 0.3 },
      printTitlesRow: `${header}:${header}`, printArea: `A1:${letter(this.count)}${this.row}`, horizontalCentered: true,
    };
    ws.headerFooter.oddFooter = `&L${sheet.title.replaceAll("&", "&&").slice(0, 120)}&RPage &P of &N`;
    if (design.page !== undefined) {
      // the empty part beside and below the table has the color as well
      const fill = this.fillOf(design.page);
      for (let row = 1; row <= this.row; row += 1) {
        for (let column = 1; column <= this.count + 14; column += 1) {
          const cell = ws.getCell(row, column);
          if (cell.fill === undefined || cell.fill.type !== "pattern" || cell.fill.pattern === "none") cell.fill = fill;
        }
      }
    }
  }

  private total(design: Design, first: number, last: number, groupRows: readonly number[]): void {
    const { sheet } = this;
    const rows = sheet.groups.flatMap((group) => group.rows);
    const row = this.add(design.total.height);
    sheet.columns.forEach((column, index) => {
      const paint: Paint = { ...design.total.paint(index), align: this.align({ ...column, type: column.type === "status" ? "text" : column.type }, design, index) };
      const told = sheet.given?.[index];
      if (column.total) {
        const name = letter(index + 1);
        const sums: string[] = [];
        for (let at = 0; at < groupRows.length; at += 200) sums.push(`SUM(${groupRows.slice(at, at + 200).map((item) => `${name}${item}`).join(",")})`);
        this.put(row, index + 1, {
          formula: sums.length === 0 ? `SUM(${name}${first}:${name}${last})` : sums.join("+"),
          result: sumOf(rows, index), format: this.formatOf(index),
        }, paint);
      } else if (told !== undefined) this.put(row, index + 1, told, paint, column.urdu);
      else this.put(row, index + 1, index === 0 ? { value: sheet.rtl ? "کل" : "Total", format: "@" } : { value: null }, paint, index === 0 && sheet.rtl);
    });
  }
}

const thin = (color: string): Edge => ({ style: "thin", color });

const LAYOUTS: Record<XlsxLayout, (writer: SheetWriter) => void> = {
  navy_report: (writer) => {
    const c = writer.colors;
    writer.title(48, { fill: c.main, font: { size: 19, bold: true, ink: "#ffffff" }, indent: 1 }, { fill: c.main, font: { size: 11.5, ink: c.onMain }, indent: 1 }, 19);
    writer.space(8, c.accent);
    writer.numbers({ fill: c.soft, font: { ink: c.muted }, indent: 1 }, { fill: c.soft, font: { size: 17, bold: true, ink: c.main }, indent: 1 }, 0, [28, 42]);
    writer.space(14);
    writer.table({
      status: "cell",
      header: { height: 34, paint: () => ({ fill: c.main, font: { bold: true, ink: "#ffffff" } }) },
      row: { height: 31, paint: (column, row) => ({ ...(row % 2 === 1 ? { fill: c.stripe } : {}), font: { bold: column === 0 }, line: { bottom: thin(c.line) } }) },
      group: { height: 33, paint: () => ({ fill: c.soft, font: { bold: true, ink: c.main }, line: { bottom: thin(c.mid) } }) },
      total: { height: 34, paint: () => ({ fill: c.accentSoft, font: { bold: true, ink: c.accentInk }, line: { top: { style: "medium", color: c.accent } } }) },
    });
  },
  green_stock: (writer) => {
    const c = writer.colors;
    const under: Line = { bottom: { style: "thick", color: c.main } };
    writer.title(44, { font: { size: 18, bold: true, ink: c.main }, line: under }, { font: { ink: c.muted }, line: under }, 18);
    writer.space(12);
    writer.numbers({ font: { ink: c.muted } }, { font: { size: 17, bold: true, ink: c.main } }, 12, [24, 36]);
    const code = /^(?:code|id|no\.?|sku)$/iu.test(writer.sheet.columns[0]!.name);
    writer.table({
      status: "cell",
      header: { height: 33, paint: () => ({ fill: c.soft, font: { bold: true, ink: c.main }, line: { right: thin("#ffffff"), bottom: thin(c.mid) } }) },
      row: { height: 33, paint: (column) => ({ font: code && column === 0 ? { ink: c.muted } : { bold: column === (code ? 1 : 0) }, line: { bottom: thin(c.line) } }) },
      group: { height: 33, paint: () => ({ fill: c.stripe, font: { bold: true, ink: c.main }, line: { bottom: thin(c.mid) } }) },
      total: { height: 36, paint: () => ({ font: { bold: true, ink: c.main }, line: { top: { style: "medium", color: c.main } } }) },
    });
  },
  warm_budget: (writer) => {
    const c = writer.colors;
    const page = c.paper;
    writer.paper(page);
    writer.title(58, { font: { name: "Georgia", size: 20 } }, { font: { ink: c.muted } }, 21);
    writer.numbers({ font: { ink: c.muted } }, { font: { name: "Georgia", size: 17, ink: c.main } }, 10, [24, 36]);
    writer.table({
      status: "text", page,
      header: { height: 32, paint: () => ({ font: { ink: c.muted }, line: { bottom: { style: "medium", color: c.ink } } }) },
      row: { height: 30, paint: () => ({ line: { bottom: thin(c.line) } }) },
      group: { height: 36, paint: (column) => ({ font: { bold: true, ink: c.main, ...(column === 0 ? { name: "Georgia", size: 12.5 } : {}) }, line: { bottom: thin(c.main) } }) },
      total: { height: 44, paint: () => ({ fill: c.main, font: { name: "Georgia", bold: true, size: 12.5, ink: "#ffffff" } }) },
    });
  },
  minimal_list: (writer) => {
    const c = writer.colors;
    writer.space(24);
    const { sheet } = writer;
    writer.span(writer.add(50), 1, writer.count, { value: sheet.title, format: "@" }, { font: { name: "Calibri Light", size: 23 } });
    if (sheet.subtitle !== "") writer.span(writer.add(24), 1, writer.count, { value: sheet.subtitle, format: "@" }, { font: { ink: c.muted } });
    writer.space(18);
    writer.numbers({ font: { ink: c.muted } }, { font: { name: "Calibri Light", size: 20, ink: c === PALETTES.black ? c.accent : c.main } }, 14, [22, 38]);
    writer.table({
      status: "text",
      header: { height: 32, paint: () => ({ font: { bold: true }, line: { top: { style: "medium", color: c.ink }, bottom: thin(c.ink) } }) },
      row: { height: 36, paint: (column) => ({ font: { bold: column === 0 }, line: { bottom: thin("#e6e6e6") } }) },
      group: { height: 36, paint: () => ({ font: { bold: true, ink: c === PALETTES.black ? c.accent : c.main }, line: { bottom: thin(c.ink) } }) },
      total: { height: 38, paint: () => ({ font: { bold: true }, line: { top: thin(c.ink), bottom: { style: "medium", color: c.ink } } }) },
    });
  },
  teal_compare: (writer) => {
    const c = writer.colors;
    const { columns, groups } = writer.sheet;
    writer.title(52, { fill: c.soft, font: { size: 19, ink: c.main }, indent: 1 }, { fill: c.soft, font: { ink: c.muted }, indent: 1 }, 19);
    writer.space(14);
    writer.numbers({ font: { ink: c.muted }, indent: 1 }, { font: { size: 17, bold: true, ink: c.main }, indent: 1 }, 12, [24, 36]);
    const rows = groups.flatMap((group) => group.rows);
    // the last line of a comparison is often its result
    const result = rows.length > 1 && /\b(?:score|rating|overall|result|total|points)\b/iu.test(String(rows.at(-1)![0]!.value ?? "")) ? rows.length - 1 : -1;
    for (const row of rows) {
      row.forEach((cell, index) => {
        if (index > 0 && typeof cell.value === "boolean") row[index] = { value: cell.value ? "Yes" : "No", format: "@" };
      });
    }
    writer.table({
      status: "cell", center: true,
      header: { height: 42, paint: (column) => ({
        font: { bold: true, size: 12.5, ...(columns[column]!.highlight ? { ink: "#ffffff" } : {}) },
        ...(columns[column]!.highlight ? { fill: c.main } : {}), line: { bottom: { style: "medium", color: c.main } }, ...(column === 0 ? { indent: 1 } : {}),
      }) },
      row: { height: 36, paint: (column, row) => {
        const value = rows[row]![column]!.value;
        const on = columns[column]!.highlight;
        if (row === result) {
          return {
            font: { bold: true, ...(column > 0 ? { size: 15, ink: on ? "#ffffff" : c.main } : {}) },
            ...(on ? { fill: c.main } : {}), line: { top: { style: "medium", color: c.main } }, ...(column === 0 ? { indent: 1 } : {}),
          };
        }
        const font: Paint["font"] = column === 0 || value === "Yes" ? { bold: true, ...(column > 0 ? { ink: c.main } : {}) } : value === "No" ? { ink: "#767676" } : {};
        return { font, ...(on ? { fill: c.soft } : {}), line: { bottom: thin(c.line) }, ...(column === 0 ? { indent: 1 } : {}) };
      } },
      group: { height: 34, paint: () => ({ fill: c.stripe, font: { bold: true, ink: c.main }, line: { bottom: thin(c.mid) } }) },
      total: { height: 44, paint: (column) => ({
        font: { bold: true, ...(column > 0 ? { size: 14, ink: columns[column]!.highlight ? "#ffffff" : c.main } : {}) },
        ...(columns[column]!.highlight ? { fill: c.main } : {}), line: { top: { style: "medium", color: c.main } }, ...(column === 0 ? { indent: 1 } : {}),
      }) },
    });
  },
  plum_planner: (writer) => {
    const c = writer.colors;
    writer.title(54, { fill: c.main, font: { name: "Georgia", size: 18, bold: true, ink: "#ffffff" }, indent: 1 }, { fill: c.main, font: { ink: c.onMain }, indent: 1 }, 20);
    writer.numbers({ fill: c.soft, font: { ink: c.muted }, indent: 1 }, { fill: c.soft, font: { size: 17, bold: true, ink: c.main }, indent: 1 }, 10, [28, 40]);
    const { columns } = writer.sheet;
    writer.table({
      status: "cell",
      header: { height: 32, paint: (column) => ({ fill: c.soft, font: { ...(columns[column]!.mark ? { size: 10.5 } : { bold: true }), ink: c.main }, ...(column === 0 ? { indent: 1 } : {}) }) },
      row: { height: 38, paint: (column) => ({ font: { bold: column === 0 }, line: { bottom: thin(c.line) }, ...(column === 0 ? { indent: 1 } : {}) }) },
      group: { height: 34, paint: (column) => ({ fill: c.stripe, font: { bold: true, ink: c.main }, line: { bottom: thin(c.mid) }, ...(column === 0 ? { indent: 1 } : {}) }) },
      total: { height: 36, paint: (column) => ({ fill: c.accentSoft, font: { bold: true, ink: c.accentInk }, line: { top: { style: "medium", color: c.accent } }, ...(column === 0 ? { indent: 1 } : {}) }) },
    });
  },
};

/** exceljs leaves out the color that Excel reads for bars without a gradient. */
async function withBarColors(bytes: Buffer, color: string): Promise<Buffer> {
  const zip = await JSZip.loadAsync(bytes);
  for (const file of zip.file(/^xl\/worksheets\/sheet\d+\.xml$/u)) {
    const xml = await file.async("string");
    if (xml.includes("</x14:dataBar>")) zip.file(file.name, xml.replaceAll("</x14:dataBar>", `<x14:fillColor rgb="${argb(color)}"/></x14:dataBar>`));
  }
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

export async function drawXlsx(sheets: readonly { name: string; sheet: Sheet }[], design: XlsxDesign): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.title = sheets[0]?.sheet.title ?? "";
  for (const { name, sheet } of sheets) {
    LAYOUTS[design.layout](new SheetWriter(workbook.addWorksheet(name), sheet, PALETTES[design.color]));
  }
  const bytes = Buffer.from(await workbook.xlsx.writeBuffer());
  return sheets.some(({ sheet }) => sheet.columns.some((column) => column.bar)) ? withBarColors(bytes, barColor(PALETTES[design.color].mid)) : bytes;
}
