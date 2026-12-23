import type { ColorName } from "../palettes.js";
import { isRtl, mostlyUrdu } from "../pdf/text.js";

/** Turns the input of create_xlsx into sheets with real numbers and dates. */

export const XLSX_KINDS = ["sales", "stock", "budget", "list", "comparison", "schedule", "other"] as const;
export type XlsxKind = (typeof XLSX_KINDS)[number];
export const XLSX_LAYOUTS = ["navy_report", "green_stock", "warm_budget", "minimal_list", "teal_compare", "plum_planner"] as const;
export type XlsxLayout = (typeof XLSX_LAYOUTS)[number];
export type XlsxDesign = { layout: XlsxLayout; color: ColorName };
export const COLUMN_TYPES = ["text", "number", "money", "percent", "date", "status", "change"] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];

export type CellInput = string | number | boolean | null;
export type Pair = { label: string; value: string };
export type SheetInput = {
  name: string;
  columns: string[];
  rows: CellInput[][];
  title?: string | null | undefined;
  types?: ColumnType[] | null | undefined;
  totals?: string[] | null | undefined;
  bars?: string[] | null | undefined;
  highlight_column?: string | null | undefined;
  group_by?: string | null | undefined;
};
export type XlsxInput = {
  filename: string;
  sheets: SheetInput[];
  title?: string | null | undefined;
  subtitle?: string | null | undefined;
  key_numbers?: Pair[] | null | undefined;
};

export type Value = string | number | boolean | Date | null;
export type Cell = { value: Value; format?: string };
export type Column = {
  name: string;
  type: ColumnType;
  /** amounts stand on the far side */
  amount: boolean;
  urdu: boolean;
  total: boolean;
  bar: boolean;
  highlight: boolean;
  /** only marks: a part of a time line */
  mark: boolean;
};
export type Group = { name: string; rows: Cell[][] };
export type Sheet = {
  title: string;
  subtitle: string;
  numbers: { label: string; cell: Cell }[];
  columns: Column[];
  groups: Group[];
  /** the rows have names of groups above them */
  grouped: boolean;
  /** a total row that was given: values that are no sum stay as they are */
  given: Cell[] | null;
  totals: boolean;
  rtl: boolean;
};

const squash = (text: string | null | undefined): string => (text ?? "").replace(/\s+/gu, " ").trim();
const fold = (text: string): string => squash(text).toLowerCase();
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function utc(year: number, month: number, day: number, hour = 0, minute = 0): Date | null {
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute));
  return year >= 1900 && year < 2200 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}

/** A day written so that it can only be read in one way. */
export function readDate(text: string): { date: Date; time: boolean } | null {
  const said = squash(text);
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/u.exec(said);
  if (iso !== null) {
    const time = iso[4] !== undefined && `${iso[4]}${iso[5]}` !== "0000";
    const date = utc(+iso[1]!, +iso[2]!, +iso[3]!, time ? +iso[4]! : 0, time ? +iso[5]! : 0);
    return date === null ? null : { date, time };
  }
  const dayFirst = /^(\d{1,2})(?:st|nd|rd|th)?[ -]([a-z]{3,9})\.?,?[ -](\d{4})$/iu.exec(said);
  const monthFirst = /^([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})$/iu.exec(said);
  const parts = dayFirst !== null ? [dayFirst[1]!, dayFirst[2]!, dayFirst[3]!] : monthFirst !== null ? [monthFirst[2]!, monthFirst[1]!, monthFirst[3]!] : null;
  if (parts !== null) {
    const month = MONTHS.indexOf(parts[1]!.slice(0, 3).toLowerCase()) + 1;
    const date = month === 0 ? null : utc(+parts[2]!, month, +parts[0]!);
    return date === null ? null : { date, time: false };
  }
  // 13/05/2026 has one reading, 05/06/2026 has two and stays text
  const numbers = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/u.exec(said);
  if (numbers === null) return null;
  const [one, two, year] = [+numbers[1]!, +numbers[2]!, +numbers[3]!];
  const date = one > 12 ? utc(year, two, one) : two > 12 ? utc(year, one, two) : one === two ? utc(year, one, two) : null;
  return date === null ? null : { date, time: false };
}

const MONEY = /^(-|\()?\s*(rs\.?|pkr|usd|eur|gbp|aed|sar|inr|\$|€|£|₹|₨)\s*(-)?(\d{1,3}(?:,\d{2,3})*|\d+)(\.\d+)?\)?$/iu;
const GROUPED = /^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/u;
const PLAIN = /^-?\d+(?:\.\d+)?$/u;
const PERCENT = /^(-?\d+(?:\.\d+)?)\s*%$/u;

const decimals = (value: number): number => Math.min(2, (String(Math.abs(value)).split(".")[1] ?? "").length);
const zeros = (count: number): string => (count === 0 ? "" : `.${"0".repeat(count)}`);

/** "Rs 412,500" as a number that still looks like that. */
export function readAmount(text: string): { value: number; format: string; type: "money" | "number" | "percent" } | null {
  const said = squash(text);
  const percent = PERCENT.exec(said);
  if (percent !== null) {
    const places = decimals(Number(percent[1]));
    return { value: Number((Number(percent[1]) / 100).toFixed(6)), format: `0${zeros(places)}%`, type: "percent" };
  }
  const money = MONEY.exec(said);
  if (money !== null) {
    const value = Number(`${money[4]!.replaceAll(",", "")}${money[5] ?? ""}`) * (money[1] !== undefined || money[3] !== undefined ? -1 : 1);
    const unit = /^[$€£₹]$/u.test(money[2]!) ? money[2]! : `${money[2] === "₨" ? "Rs" : money[2]!} `;
    return { value, format: `"${unit}"#,##0${zeros(money[5] === undefined ? 0 : 2)}`, type: "money" };
  }
  if (GROUPED.test(said) || (PLAIN.test(said) && !/^-?0\d/u.test(said) && said.length <= 15)) {
    const value = Number(said.replaceAll(",", ""));
    return { value, format: `#,##0${zeros(decimals(value))}`, type: "number" };
  }
  return null;
}

const CODE = /(?:^|[\s_(])(?:id|code|no\.?|number|phone|mobile|sku|zip|postcode|year|invoice|order no|cnic|account)(?:$|[\s_.)])/iu;
const MARK = /^(?:x|✓|✔|■|●|▪|1|true|done)$/iu;
const isMark = (cell: CellInput): boolean => cell === true || (cell !== null && cell !== false && MARK.test(String(cell).trim()));
const isEmpty = (cell: CellInput | undefined): boolean => cell === null || cell === undefined || cell === false || String(cell).trim() === "";

/** The type of a column nobody described, read from its cells. */
function guessType(name: string, cells: readonly CellInput[]): ColumnType {
  const filled = cells.filter((cell) => cell !== null && cell !== "");
  if (filled.length === 0) return "text";
  const all = (test: (cell: CellInput) => boolean) => filled.every(test);
  if (all((cell) => typeof cell === "number")) {
    return CODE.test(name) ? "text" : /(?:\(|\b)(?:pkr|rs|usd|eur|gbp)\b|[$€£]/iu.test(name) ? "money" : "number";
  }
  if (all((cell) => typeof cell === "string" && /^\d{4}-\d{2}-\d{2}/u.test(cell) && readDate(cell) !== null)) return "date";
  if (all((cell) => typeof cell === "string" && PERCENT.test(cell.trim()))) return "percent";
  if (all((cell) => typeof cell === "string" && MONEY.test(cell.trim()))) return "money";
  if (!CODE.test(name) && all((cell) => typeof cell === "number" || (typeof cell === "string" && GROUPED.test(cell.trim())))) return "number";
  if (/^(?:status|state|حالت)$/iu.test(name.trim()) && all((cell) => typeof cell === "string" && cell.length <= 24)) return "status";
  return "text";
}

function readCell(raw: CellInput | undefined, column: { name: string; type: ColumnType }, places: number): Cell {
  if (raw === null || raw === undefined) return { value: null };
  if (typeof raw === "boolean") return { value: raw };
  const { type } = column;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return { value: null };
    if (type === "percent") return { value: Number((raw / 100).toFixed(6)), format: `0${zeros(places)}%` };
    // a year or a number of an order has no thousands
    const whole = CODE.test(column.name) && Number.isInteger(raw);
    return { value: raw, format: whole ? "0" : `#,##0${zeros(type === "money" && places > 0 ? 2 : places)}` };
  }
  if (type === "date") {
    const found = readDate(raw);
    if (found !== null) return { value: found.date, format: found.time ? "d mmm yyyy hh:mm" : "d mmm yyyy" };
  }
  if (type === "number" || type === "money" || type === "percent" || type === "change") {
    const found = readAmount(raw);
    if (found !== null && (type !== "percent" || found.type === "percent")) return { value: found.value, format: found.format };
    if (found !== null) return { value: Number((found.value / 100).toFixed(6)), format: "0%" };
  }
  return raw.trim() === "" ? { value: null } : { value: raw, format: "@" };
}

const TOTAL = /^(?:grand )?total$|^کل$|^مجموعہ$/iu;
const numeric = (type: ColumnType): boolean => type === "number" || type === "money" || type === "change";
export const sumOf = (rows: readonly Cell[][], index: number): number =>
  Number(rows.reduce((sum, row) => sum + (typeof row[index]?.value === "number" ? (row[index]!.value as number) : 0), 0).toFixed(6));

/** Name of a file as words, for a sheet that is only called "Sheet1". */
const wordsOf = (filename: string): string => {
  const words = squash((filename.split(/[\\/]/).pop() ?? "").replace(/\.xlsx$/iu, "").replace(/[_-]+/gu, " "));
  return words === "" ? "" : words[0]!.toUpperCase() + words.slice(1);
};

export function readSheet(input: SheetInput, book: XlsxInput, index: number): Sheet {
  const names = input.columns.map(squash);
  const at = (name: string | null | undefined): number => (squash(name) === "" ? -1 : names.findIndex((item) => fold(item) === fold(name!)));
  const groupAt = at(input.group_by);
  const lastRow = input.rows.at(-1);
  const hasGiven = input.rows.length > 1 && lastRow !== undefined && lastRow.some((cell) => typeof cell === "string" && TOTAL.test(cell.trim())) &&
    typeof lastRow.find((cell) => !isEmpty(cell)) === "string" && TOTAL.test(String(lastRow.find((cell) => !isEmpty(cell))).trim());
  const data = hasGiven ? input.rows.slice(0, -1) : input.rows;

  // a time line: the last columns hold nothing but marks
  let firstMark = names.length;
  while (firstMark > 1 && data.some((row) => !isEmpty(row[firstMark - 1])) && data.every((row) => isEmpty(row[firstMark - 1]) || isMark(row[firstMark - 1]!))) firstMark -= 1;
  if (names.length - firstMark < 3) firstMark = names.length;

  const wanted = (list: string[] | null | undefined) => new Set((list ?? []).map(at).filter((item) => item >= 0));
  const totals = wanted(input.totals);
  const bars = wanted(input.bars);
  const highlight = at(input.highlight_column);
  const all: Column[] = names.map((name, position) => {
    const cells = data.map((row) => row[position] ?? null);
    const mark = position >= firstMark;
    const type = mark ? "text" : (input.types?.[position] ?? guessType(name, cells));
    const amount = !mark && (numeric(type) || type === "percent" ||
      (cells.some((cell) => typeof cell === "number") && cells.every((cell) => cell === null || cell === "" || typeof cell === "number") && !CODE.test(name)));
    return {
      name, type, amount, mark, total: false, bar: false, highlight: position === highlight,
      urdu: mostlyUrdu([name, ...cells.slice(0, 200).map(String)]),
    };
  });
  const places = all.map((_, position) => Math.max(0, ...data.map((row) => (typeof row[position] === "number" ? decimals(row[position]) : 0))));
  const read = (row: CellInput[]): Cell[] => all.map((column, position) => {
    const raw = row[position];
    if (column.mark) return { value: raw !== undefined && raw !== null && isMark(raw) ? true : null };
    return readCell(raw, column, places[position]!);
  });
  const rows = data.map(read);
  const given = hasGiven ? read(lastRow) : null;
  all.forEach((column, position) => {
    const numbersOnly = rows.length > 0 && rows.every((row) => row[position]!.value === null || typeof row[position]!.value === "number") &&
      rows.some((row) => typeof row[position]!.value === "number");
    const sum = sumOf(rows, position);
    const told = given?.[position]?.value;
    const matches = typeof told === "number" && Math.abs(told - sum) <= Math.max(0.011, Math.abs(sum) * 1e-6);
    column.total = numbersOnly && (given !== null ? matches || (told === null && totals.has(position))
      : totals.has(position) || (groupAt >= 0 && input.totals == null && numeric(column.type) && !/\b(?:price|rate|avg|average)\b/iu.test(column.name)));
    column.bar = numbersOnly && bars.has(position) && rows.every((row) => ((row[position]!.value as number | null) ?? 0) >= 0);
  });

  const keep = all.map((_, position) => position).filter((position) => position !== groupAt || all.length === 1);
  const pick = (row: Cell[]): Cell[] => keep.map((position) => row[position]!);
  const groups: Group[] = [];
  if (groupAt >= 0 && all.length > 1) {
    rows.forEach((row) => {
      const name = String(row[groupAt]!.value ?? "").trim();
      let group = groups.find((item) => item.name === name);
      if (group === undefined) groups.push((group = { name, rows: [] }));
      group.rows.push(pick(row));
    });
  } else groups.push({ name: "", rows });
  const columns = keep.map((position) => all[position]!);
  const plain = /^(?:sheet|table|data)\s*\d*$/iu.test(squash(input.name));
  const title = squash(input.title) || (index === 0 ? squash(book.title) : "") || (plain ? wordsOf(book.filename) : squash(input.name)) || squash(input.name);
  return {
    title,
    subtitle: index === 0 ? squash(book.subtitle) : "",
    numbers: index === 0 ? (book.key_numbers ?? []).map((pair) => {
      const amount = readAmount(pair.value);
      return { label: squash(pair.label), cell: amount === null ? { value: squash(pair.value), format: "@" } : { value: amount.value, format: amount.format } };
    }) : [],
    columns, groups, grouped: groupAt >= 0 && all.length > 1,
    given: given === null ? null : pick(given),
    totals: given !== null || columns.some((column) => column.total),
    rtl: mostlyUrdu([title, ...columns.map((column) => column.name), ...rows.slice(0, 200).flatMap((row) => row.map((cell) => (typeof cell.value === "string" ? cell.value : "")))]) || (isRtl(title) && columns.every((column) => isRtl(column.name))),
  };
}
