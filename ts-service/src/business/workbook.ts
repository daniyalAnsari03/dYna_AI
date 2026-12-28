import ExcelJS from "exceljs";
import JSZip from "jszip";
import { MAX_MONEY, MAX_QTY, roundCost, roundMoney, roundQty } from "./rules/money.js";
import { tidyColour, tidySize } from "./rules/variants.js";

/**
 * Reads a list of products from an Excel file that a person sent. The file can
 * come from anybody, so its real unpacked size is measured before it is opened
 * and only plain values are taken: no formula runs, no link is followed.
 */

export const MAX_FILE_BYTES = 3 * 1024 * 1024;
export const MAX_ROWS = 2000;
const MAX_UNPACKED = 40 * 1024 * 1024;
const MAX_PARTS = 500;
const MAX_COLUMNS = 40;
const MAX_TEXT = 200;

export type Value = string | number | null;
export type Sheet = {
  name: string;
  columns: string[];
  /** line = the row number that Excel shows */
  rows: { line: number; values: Value[] }[];
  /** rows after the limit, not read */
  left_out: number;
};

export class FileProblem extends Error {
  constructor(readonly code: "file_type" | "file_too_large" | "file_empty") {
    super(code);
    this.name = "FileProblem";
  }
}

async function unpackedIsSmall(bytes: Buffer): Promise<boolean> {
  const zip = await JSZip.loadAsync(bytes);
  const parts = Object.values(zip.files);
  if (parts.length > MAX_PARTS) return false;
  let total = 0;
  for (const part of parts) {
    if (part.dir) continue;
    // counted while it is unpacked: the size written in the file can be a lie
    const small = await new Promise<boolean>((resolve, reject) => {
      const stream = part.nodeStream();
      stream.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total > MAX_UNPACKED) {
          stream.pause();
          resolve(false);
        }
      });
      stream.on("end", () => resolve(true));
      stream.on("error", reject);
    });
    if (!small) return false;
  }
  return true;
}

const clean = (text: string): string => text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, " ").trim().slice(0, MAX_TEXT);

function plain(value: ExcelJS.CellValue): Value {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") return clean(value) || null;
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  if ("richText" in value) return clean(value.richText.map((part) => part.text).join("")) || null;
  if ("result" in value) return plain(value.result as ExcelJS.CellValue);
  if ("text" in value) return plain(value.text as ExcelJS.CellValue);
  return null;
}

/** The row with the most different words among the first ones; a title over several cells is one word. */
function headerAt(rows: { values: Value[] }[]): number {
  let best = 0;
  let most = 0;
  rows.slice(0, 15).forEach(({ values }, index) => {
    const words = new Set(values.filter((value) => typeof value === "string")).size;
    if (words > most) {
      most = words;
      best = index;
    }
  });
  return best;
}

export async function readWorkbook(bytes: Buffer): Promise<Sheet> {
  if (bytes.length > MAX_FILE_BYTES) throw new FileProblem("file_too_large");
  if (bytes.subarray(0, 2).toString("latin1") !== "PK") throw new FileProblem("file_type");
  const workbook = new ExcelJS.Workbook();
  try {
    if (!(await unpackedIsSmall(bytes))) throw new FileProblem("file_too_large");
    await workbook.xlsx.load(bytes as unknown as ArrayBuffer);
  } catch (error) {
    throw error instanceof FileProblem ? error : new FileProblem("file_type");
  }
  // the sheet with the most rows holds the list
  const sheet = workbook.worksheets.filter((item) => item.state === "visible")
    .sort((a, b) => b.actualRowCount - a.actualRowCount)[0];
  if (sheet === undefined) throw new FileProblem("file_empty");
  const all: { line: number; values: Value[] }[] = [];
  let left_out = 0;
  sheet.eachRow({ includeEmpty: false }, (row, line) => {
    if (all.length >= MAX_ROWS + 15) {
      left_out += 1;
      return;
    }
    const values = Array.from({ length: Math.min(sheet.columnCount, MAX_COLUMNS) }, (_, index) => plain(row.getCell(index + 1).value));
    if (values.some((value) => value !== null)) all.push({ line, values });
  });
  const at = headerAt(all);
  const header = all[at];
  const found = all.slice(at + 1);
  if (header === undefined || found.length === 0) throw new FileProblem("file_empty");
  const used = header.values.map((_, index) => index)
    .filter((index) => header.values[index] !== null || found.some((row) => row.values[index] !== null));
  const seen = new Map<string, number>();
  const columns = used.map((index) => {
    const name = String(header.values[index] ?? `Column ${index + 1}`).slice(0, 60);
    const count = (seen.get(name.toLowerCase()) ?? 0) + 1;
    seen.set(name.toLowerCase(), count);
    return count === 1 ? name : `${name} (${count})`;
  });
  return {
    name: clean(sheet.name),
    columns,
    rows: found.slice(0, MAX_ROWS).map((row) => ({ line: row.line, values: used.map((index) => row.values[index] ?? null) })),
    left_out: left_out + Math.max(0, found.length - MAX_ROWS),
  };
}

// ------------------------------------------------------- which column is what

const PLAIN = ["name", "category", "unit", "qty", "cost", "retail", "wholesale"] as const;
/** size and colour only for a shop that uses them */
const FIELDS = [...PLAIN, "size", "colour"] as const;
export type Field = (typeof FIELDS)[number];
/** Field to the heading of its column in the file. */
export type Columns = { name: string; size?: string | null; colour?: string | null } & Record<Exclude<(typeof PLAIN)[number], "name">, string | null>;

const WORDS: Record<Field, RegExp[]> = {
  name: [/^(product|item)( name| title)?s?$/, /^name$/, /product|item|article|description|title/, /\bname\b/],
  category: [/categor|group|department|\btype\b/],
  unit: [/^(base )?(unit|uom|units)$/, /\buom\b|unit of|packing/],
  qty: [/^(qty|quantity|stock)$/, /in stock|on hand|opening|quantity|\bqty\b|\bstock\b|balance|closing/],
  cost: [/cost|buy|purchase|\btp\b|kharid/],
  wholesale: [/whole ?sale|thok|dealer/],
  retail: [/retail|sale|sell|\bmrp\b|\brp\b/, /price|rate/],
  size: [/^sizes?$/, /\bsize\b/],
  colour: [/^(colou?r|rang)s?$/, /colou?r|\bshade\b/],
};

/** A first guess for the screen; the person can change it. */
export function guessColumns(columns: readonly string[], sizes = false): Partial<Record<Field, string | null>> {
  const guess = Object.fromEntries((sizes ? FIELDS : PLAIN).map((field) => [field, null])) as Partial<Record<Field, string | null>>;
  const taken = new Set<string>();
  for (const field of [...(sizes ? ["size", "colour"] as const : []), "wholesale", "cost", "qty", "unit", "category", "name", "retail"] as const) {
    for (const word of WORDS[field]) {
      const column = columns.find((name) => !taken.has(name) && word.test(name.toLowerCase().trim()));
      if (column === undefined) continue;
      guess[field] = column;
      taken.add(column);
      break;
    }
  }
  return guess;
}

// -------------------------------------------------------------- rows to goods

export type ImportRow = {
  line: number; name: string; category: string | null; unit: string;
  qty: number | null; cost: number | null; retail: number | null; wholesale: number | null;
  /** as they are written in the file */
  size: string | null; colour: string | null;
  /** the file names no unit for it */
  no_unit: boolean;
};
export type RowProblem = { line: number; name: string | null; say: string };

/** "Rs 1,250.50" is 1250.5. Text that is no plain number is null, never zero. */
export function readNumber(value: Value): number | null | "unreadable" {
  if (value === null) return null;
  if (typeof value === "number") return value;
  const text = value.toLowerCase().replace(/^(?:rs\.?|pkr|₨|aed|sar|inr|bdt|usd|eur|gbp|[$€£₹])\s*/u, "").replace(/\s*(?:\/-|pkr|rs\.?)$/u, "").replace(/\s/g, "");
  if (text === "" || text === "-" || text === "—" || text === "n/a") return null;
  if (!/^\d+(?:\.\d+)?$/.test(text) && !/^\d{1,3}(?:,\d{2,3})+(?:\.\d+)?$/.test(text)) return "unreadable";
  return Number(text.replaceAll(",", ""));
}

export function readRows(sheet: Sheet, columns: Columns): { rows: ImportRow[]; problems: RowProblem[] } {
  const at = Object.fromEntries(FIELDS.map((field) => [field, columns[field] === null || columns[field] === undefined ? -1 : sheet.columns.indexOf(columns[field])])) as Record<Field, number>;
  const rows: ImportRow[] = [];
  const problems: RowProblem[] = [];
  const names = new Map<string, number>();
  for (const { line, values } of sheet.rows) {
    const cell = (field: Field): Value => (at[field] < 0 ? null : (values[at[field]] ?? null));
    const text = (field: Field, max: number) => (cell(field) === null ? null : String(cell(field)).trim().slice(0, max) || null);
    const name = text("name", 120);
    const fail = (say: string) => problems.push({ line, name, say });
    if (name === null) {
      fail("no name");
      continue;
    }
    if (/^(?:grand |sub )?total\b/i.test(name)) {
      fail("a total, not a product");
      continue;
    }
    const [size, colour] = [text("size", 40), text("colour", 40)];
    // XL and XXL are two rows of one product
    const key = JSON.stringify([name, tidySize(size ?? ""), tidyColour(colour ?? "")]).toLowerCase();
    const first = names.get(key);
    if (first !== undefined) {
      fail(size === null && colour === null ? `same name as row ${first}` : `same product, size and colour as row ${first}`);
      continue;
    }
    const numbers: Partial<Record<Field, number | null>> = {};
    let wrong: string | null = null;
    for (const [field, max, label] of [["qty", MAX_QTY, "quantity"], ["cost", MAX_MONEY, "purchase rate"], ["retail", MAX_MONEY, "retail rate"], ["wholesale", MAX_MONEY, "wholesale rate"]] as const) {
      const value = readNumber(cell(field));
      if (value === "unreadable") wrong ??= `${label} is not a number`;
      else if (value !== null && (value < 0 || value > max)) wrong ??= `${label} is ${value < 0 ? "below zero" : "too large"}`;
      else numbers[field] = value;
    }
    if (wrong !== null) {
      fail(wrong);
      continue;
    }
    names.set(key, line);
    const rounded = (value: number | null | undefined, write: (value: number) => number) => (value === null || value === undefined ? null : write(value));
    rows.push({
      line, name, category: text("category", 60), unit: text("unit", 30) ?? "piece",
      qty: rounded(numbers.qty, roundQty), cost: rounded(numbers.cost, roundCost),
      retail: rounded(numbers.retail, roundMoney), wholesale: rounded(numbers.wholesale, roundMoney),
      size, colour, no_unit: text("unit", 30) === null,
    });
  }
  return { rows, problems };
}
