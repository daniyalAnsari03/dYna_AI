import { dataNote, xlsxWithData } from "../files/dataTables.js";
import { tool } from "@openai/agents";
import { z } from "zod";
import { askedForStyle, chooseDesign, designName, designSources, pickXlsx, xlsxKind } from "../files/design.js";
import { COLOR_NAMES } from "../files/palettes.js";
import { drawXlsx } from "../files/xlsx/draw.js";
import { COLUMN_TYPES, readSheet, XLSX_KINDS, XLSX_LAYOUTS, type XlsxDesign } from "../files/xlsx/model.js";
import type { XlsxDataRows } from "../review/validators.js";
import { pairParameters } from "./createPdf.js";
import { dataFor,
  XLSX_MIME,
  XLSX_TOOL_NAME,
  publishFile,
  type FileToolOptions,
} from "./fileSupport.js";

/**
 * `create_xlsx` function tool (E0.6a).
 *
 * Draws the workbook in one of the designs in `files/xlsx`. A value from the
 * input is never written as a formula, so "=SUM(A1:A2)" stays plain text; the
 * only formulas are the sums that the code writes itself.
 */

export const MAX_SHEETS = 5;
export const MAX_COLUMNS = 30;
export const MAX_ROWS_PER_SHEET = 2000;
export const MAX_CELL_CHARS = 2000;
export const MAX_XLSX_PREVIEW_CHARS = 6000;
export const MAX_XLSX_PREVIEW_ROWS = 30;
export const MAX_XLSX_FULL_TEXT_CHARS = 60_000;

const cellValue = z
  .union([z.string().max(MAX_CELL_CHARS), z.number(), z.boolean(), z.null()])
  .describe("One cell: text (max 2000 characters), number, true/false or null.");

/** Plan A6.3 description: what it does, when to use, when NOT to use, what it returns. */
export const CREATE_XLSX_DESCRIPTION =
  "Creates an Excel workbook from sheets of columns and rows and attaches it " +
  "to this task. Use it only when the user asked for a spreadsheet, Excel " +
  "file or downloadable table. Do not use it for short tables that fit in the " +
  "chat answer, or for documents (use create_pdf). Returns the file name, " +
  "size and number of data rows, or 'Error: …'.";

export const xlsxSheetParameters = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(31)
      .describe("Sheet name. Characters [ ] : * ? / \\ are replaced."),
    columns: z
      .array(z.string().trim().min(1).max(100).describe("One column header."))
      .min(1)
      .max(MAX_COLUMNS)
      .describe("Column headers, with units, e.g. 'Revenue (PKR)'."),
    rows: z
      .array(z.array(cellValue).max(MAX_COLUMNS).describe("One data row."))
      .max(MAX_ROWS_PER_SHEET)
      .describe(
        "Data rows. Each row has at most as many cells as there are columns. Plain values only, never formulas.",
      ),
    title: z.string().trim().max(120).nullable().optional().describe("Title above the table."),
    types: z.array(z.enum(COLUMN_TYPES)).max(MAX_COLUMNS).nullable().optional()
      .describe("One type per column. Dates as YYYY-MM-DD, percent as 23 for 23%, 'change' for plus and minus amounts."),
    totals: z.array(z.string().trim().max(100)).max(MAX_COLUMNS).nullable().optional()
      .describe("Names of columns to sum in a total row. Then do not add a total row to rows."),
    bars: z.array(z.string().trim().max(100)).max(4).nullable().optional().describe("Names of number columns to show with bars."),
    highlight_column: z.string().trim().max(100).nullable().optional().describe("Name of the best column in a comparison."),
    group_by: z.string().trim().max(100).nullable().optional().describe("Name of the column whose values become group headings with sums."),
  })
  .strict();

export const createXlsxParameters = z
  .object({
    filename: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .describe("File name without folders. '.xlsx' is added if missing."),
    sheets: z
      .array(xlsxSheetParameters)
      .min(1)
      .max(MAX_SHEETS)
      .describe("Workbook sheets in order."),
    kind: z.enum(XLSX_KINDS).nullable().optional()
      .describe("Kind of workbook; the design follows it. For a schedule name week columns 'January / Week 1' and mark cells with true."),
    title: z.string().trim().max(120).nullable().optional().describe("Title above the first table."),
    subtitle: z.string().trim().max(160).nullable().optional().describe("Period or date, if known."),
    key_numbers: z.array(pairParameters).max(8).nullable().optional().describe("2 to 4 key numbers above the first table."),
    color: z.enum(COLOR_NAMES).nullable().optional().describe("Only when the user asked for a color."),
    style: z.enum(XLSX_LAYOUTS).nullable().optional().describe("Only when the user asked for a style."),
  })
  .strict();

export type CreateXlsxInput = z.infer<typeof createXlsxParameters>;

/** Excel sheet names cannot contain []:*?/\ and are capped at 31 chars. */
export function sanitizeSheetName(name: string): string {
  // a ' breaks the print area in the file, "History" is a name Excel keeps
  const cleaned = name.replace(/[\[\]:*?/\\\u0000-\u001f]/g, "_").replaceAll("'", "\u2019").trim();
  if (/^history$/iu.test(cleaned)) return `${cleaned}_`;
  return cleaned.length > 0 ? cleaned.slice(0, 31) : "Sheet";
}

function uniqueSheetName(name: string, used: Set<string>): string {
  let candidate = name;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    const tag = ` (${suffix})`;
    candidate = `${name.slice(0, 31 - tag.length)}${tag}`;
    suffix += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function cellToPreviewText(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "string") {
    return value.replace(/\s+/g, " ").trim();
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return String(value);
}

function truncatePreview(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  const marker = "\n...[truncated]";
  const limit = Math.max(0, maxChars - marker.length);
  return `${text.slice(0, limit)}${marker}`;
}

function headLines(input: CreateXlsxInput): string[] {
  const lines = [input.title, input.subtitle].filter(Boolean).map(String);
  if (input.key_numbers && input.key_numbers.length > 0) lines.push(input.key_numbers.map((pair) => `${pair.label}: ${pair.value}`).join("; "));
  return lines;
}

/** Complete produced text for validators and the Reviewer, never shown to the model. */
export function buildXlsxFullText(input: CreateXlsxInput): string {
  const lines: string[] = headLines(input);
  for (const [sheetIndex, sheet] of input.sheets.entries()) {
    lines.push(
      `Sheet ${sheetIndex + 1}: ${sanitizeSheetName(sheet.name)}`,
      `Columns: ${sheet.columns.join(" | ")}`,
    );
    for (const [rowIndex, row] of sheet.rows.entries()) {
      const cells = sheet.columns.map((_, columnIndex) =>
        cellToPreviewText(row[columnIndex] ?? null),
      );
      lines.push(`Row ${rowIndex + 1}: ${cells.join(" | ")}`);
    }
  }
  const text = lines.join("\n");
  if (text.length <= MAX_XLSX_FULL_TEXT_CHARS) {
    return text;
  }
  const marker = "\n...[truncated]";
  return `${text.slice(0, MAX_XLSX_FULL_TEXT_CHARS - marker.length)}${marker}`;
}

/** Compact text preview for Reviewer: sheet names, headers, up to 30 rows, capped. */
export function buildXlsxPreview(input: CreateXlsxInput): string {
  const lines: string[] = ["XLSX preview:", ...headLines(input)];
  for (const [sheetIndex, sheet] of input.sheets.entries()) {
    const sheetName = sanitizeSheetName(sheet.name);
    lines.push(`Sheet ${sheetIndex + 1}: ${sheetName}`);
    lines.push(`Columns: ${sheet.columns.join(" | ")}`);
    const rows = sheet.rows.slice(0, MAX_XLSX_PREVIEW_ROWS);
    for (const [rowIndex, row] of rows.entries()) {
      const cells = sheet.columns.map((_, colIndex) =>
        cellToPreviewText(row[colIndex] ?? null),
      );
      lines.push(`Row ${rowIndex + 1}: ${cells.join(" | ")}`);
    }
    if (sheet.rows.length > MAX_XLSX_PREVIEW_ROWS) {
      lines.push(
        `...[${sheet.rows.length - MAX_XLSX_PREVIEW_ROWS} more rows truncated]`,
      );
    }
  }
  return truncatePreview(lines.join("\n"), MAX_XLSX_PREVIEW_CHARS);
}

/** Data rows per sheet and in total; the header row is never counted. */
export function countXlsxDataRows(input: CreateXlsxInput): XlsxDataRows {
  const per_sheet = input.sheets.map((sheet) => ({
    name: sanitizeSheetName(sheet.name),
    rows: sheet.rows.length,
  }));
  return {
    per_sheet,
    total: per_sheet.reduce((sum, sheet) => sum + sheet.rows, 0),
  };
}

export function formatXlsxDataRows(rows: XlsxDataRows): string {
  const perSheet = rows.per_sheet
    .map((sheet) => `${sheet.name}: ${sheet.rows}`)
    .join("; ");
  return `${perSheet || "no sheets"}; total: ${rows.total}`;
}

const readSheets = (input: CreateXlsxInput) => {
  const used = new Set<string>();
  return input.sheets.map((sheet, index) => ({
    name: uniqueSheetName(sanitizeSheetName(sheet.name), used),
    sheet: readSheet(sheet, input, index),
  }));
};

/** Renders the workbook to a Buffer. */
export function renderXlsx(input: CreateXlsxInput, design: XlsxDesign = { layout: "navy_report", color: "navy" }): Promise<Buffer> {
  return drawXlsx(readSheets(input), design);
}

/** A time line and a highlighted column are only at home in one design. */
function neededStyle(input: CreateXlsxInput): XlsxDesign["layout"] | null {
  if (input.sheets.some((sheet) => sheet.highlight_column && sheet.columns.includes(sheet.highlight_column))) return "teal_compare";
  if (readSheets(input).some(({ sheet }) => sheet.columns.some((column) => column.mark))) return "plum_planner";
  return null;
}

/**
 * Builds the `create_xlsx` tool bound to the run's owner/task/repository.
 * Gating is the registry's job; this factory is only called when `Files` is on.
 */
export function createXlsxTool(options: FileToolOptions = {}) {
  return tool({
    name: XLSX_TOOL_NAME,
    description: CREATE_XLSX_DESCRIPTION,
    parameters: createXlsxParameters,
    execute: async (written: CreateXlsxInput): Promise<string> => {
      for (const sheet of written.sheets) {
        if (sheet.rows.some((row) => row.length > sheet.columns.length)) {
          return "Error: a row has more cells than the sheet has columns.";
        }
      }
      try {
        const data = await dataFor(options, buildXlsxFullText(written), written.sheets.map((sheet) => sheet.name));
        if (data?.hold) return data.hold;
        const input = data === null ? written : xlsxWithData(written, data);
        const looks = designSources(options, XLSX_MIME);
        const words = [input.title, input.filename.replace(/[_-]/gu, " "), ...input.sheets.map((sheet) => sheet.name)].join(" ");
        const design = await chooseDesign(
          options.userId, XLSX_MIME, looks.saved,
          (last, chatLast) => pickXlsx(xlsxKind(input.kind, words), { color: input.color, style: (askedForStyle(options.userWords) ? input.style : null) ?? neededStyle(input) }, last, undefined, chatLast),
          looks.chat,
        );
        const bytes = await renderXlsx(input, design);
        const dataRows = countXlsxDataRows(input);
        const preview =
          `Data rows: ${formatXlsxDataRows(dataRows)}\n\n` +
          buildXlsxPreview(input);
        const result = await publishFile(
          { ...options, ...(data === null ? {} : { missingRows: undefined }), dataRows, fullText: buildXlsxFullText(input), design: designName(design) },
          XLSX_TOOL_NAME,
          bytes,
          input.filename,
          ".xlsx",
          XLSX_MIME,
          preview,
        );
        return data !== null && result.startsWith("Created file") ? result + dataNote(data, false) : result;
      } catch {
        return "Error: could not build the spreadsheet.";
      }
    },
    errorFunction: () => "Error: could not build the spreadsheet.",
  });
}
