import { dataNote, pdfWithData } from "../files/dataTables.js";
import { tool } from "@openai/agents";
import { z } from "zod";
import { askedForStyle, chooseDesign, designName, designSources, pdfKind, pickPdf } from "../files/design.js";
import { COLOR_NAMES } from "../files/palettes.js";
import { drawPdf } from "../files/pdf/draw.js";
import { PDF_KINDS, PDF_LAYOUTS, readDocument, type PdfDesign } from "../files/pdf/model.js";
import { dataFor,
  PDF_MIME,
  PDF_TOOL_NAME,
  publishFile,
  type FileToolOptions,
} from "./fileSupport.js";

/**
 * `create_pdf` function tool (E0.6a).
 *
 * Draws the document in one of the designs in `files/pdf` and hands the bytes
 * to the shared publish path. The model only ever sees a short
 * `name (bytes)` line or an `Error: ...` line.
 */

export const MAX_PDF_TEXT_CHARS = 60_000;
export const MAX_PDF_PREVIEW_CHARS = 6000;
export const MAX_PDF_PREVIEW_SECTIONS = 8;

/** Plan A6.2 description: what it does, when to use, when NOT to use, what it returns. */
export const CREATE_PDF_DESCRIPTION =
  "Creates a PDF document from a title and sections and attaches it to this " +
  "task. Use it only when the user asked for a PDF, a document or a " +
  "downloadable report. Do not use it for a normal chat answer, for " +
  "spreadsheets (use create_xlsx), or to store notes. Returns the file name " +
  "and size, or 'Error: …'.";

const shortText = (max: number) => z.string().trim().max(max);
export const pairParameters = z
  .object({ label: shortText(80).describe("What it is."), value: shortText(200).describe("The value, with its unit.") })
  .strict();

const tableParameters = z
  .object({
    columns: z.array(shortText(100)).max(12).describe("Column headers with units; [] for a table without headers."),
    rows: z.array(z.array(z.union([shortText(600), z.number()])).max(12)).min(1).max(400).describe("Table rows."),
    total_row: z.boolean().nullable().optional().describe("true when the last row is the total."),
  })
  .strict();
const chartParameters = z
  .object({
    labels: z.array(shortText(60)).min(1).max(24).describe("One label per bar."),
    values: z.array(z.number()).min(1).max(24).describe("One number per bar, in the same order."),
    unit: shortText(12).nullable().optional().describe("Unit of the values, e.g. '%' or 'Rs'."),
  })
  .strict();
const highlightParameters = z
  .object({
    number: shortText(24).nullable().optional().describe("One strong number, e.g. '3 in 5'."),
    text: shortText(400).describe("The important sentence or quote."),
  })
  .strict();

export const pdfSectionParameters = z
  .object({
    heading: z.string().trim().min(1).max(200).describe("Section heading."),
    body: z
      .string()
      .max(8000)
      .describe("Section text with line breaks. May be '' when a list, table, chart or highlight says it all."),
    items: z.array(shortText(1000)).max(60).nullable().optional().describe("List shown below the text."),
    numbered: z.boolean().nullable().optional().describe("true for steps in an order."),
    table: tableParameters.nullable().optional().describe("Table below the text."),
    chart: chartParameters.nullable().optional().describe("Bar chart of known numbers."),
    highlight: highlightParameters.nullable().optional().describe("One number or sentence to stand out; at most one or two per document."),
  })
  .strict();

export const createPdfParameters = z
  .object({
    filename: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .describe(
        "File name without folders, e.g. 'ev-market-report'. '.pdf' is added if missing.",
      ),
    title: z.string().trim().min(1).max(200).describe("Title on the first page."),
    sections: z
      .array(pdfSectionParameters)
      .min(1)
      .max(30)
      .describe("The document body in reading order."),
    kind: z.enum(PDF_KINDS).nullable().optional().describe("Kind of document; the design follows it."),
    subtitle: shortText(200).nullable().optional().describe("Short line under the title. Only what is known."),
    date: shortText(60).nullable().optional().describe("Date or period of the document, if known."),
    business: shortText(80).nullable().optional().describe("Name of the user's business, only if the user gave it."),
    business_info: shortText(300).nullable().optional().describe("Address or contact of the business, only if given."),
    details: z.array(pairParameters).max(9).nullable().optional().describe("Facts such as customer, invoice date and due date."),
    key_numbers: z.array(pairParameters).max(8).nullable().optional().describe("2 to 4 key numbers that were given or calculated."),
    totals: z.array(pairParameters).max(8).nullable().optional().describe("Subtotal, discount, tax and total of an invoice; the last one is the total."),
    color: z.enum(COLOR_NAMES).nullable().optional().describe("Only when the user asked for a color."),
    style: z.enum(PDF_LAYOUTS).nullable().optional().describe("Only when the user asked for a style."),
  })
  .strict();

export type CreatePdfInput = z.infer<typeof createPdfParameters>;

type PdfSection = CreatePdfInput["sections"][number];

/** Everything a section says, as plain lines. */
function sectionLines(section: PdfSection): string[] {
  const lines = section.body.trim() === "" ? [] : [section.body];
  const { items, table, chart, highlight } = section;
  if (items) lines.push(...items.map((item, index) => `${section.numbered ? `${index + 1}.` : "-"} ${item}`));
  if (table) {
    if (table.columns.length > 0) lines.push(table.columns.join(" | "));
    lines.push(...table.rows.map((row) => row.join(" | ")));
  }
  if (chart) lines.push(`Chart: ${chart.labels.map((label, index) => `${label} ${chart.values[index] ?? ""}${chart.unit ? ` ${chart.unit}` : ""}`).join("; ")}`);
  if (highlight) lines.push(`Highlight: ${[highlight.number, highlight.text].filter(Boolean).join(" ")}`);
  return lines;
}

function headLines(input: CreatePdfInput): string[] {
  const pairs = (name: string, list: { label: string; value: string }[] | null | undefined) =>
    list && list.length > 0 ? [`${name}: ${list.map((pair) => `${pair.label}: ${pair.value}`).join("; ")}`] : [];
  const line = (name: string, value: string | null | undefined) => (value ? [`${name}: ${value}`] : []);
  return [
    `Title: ${input.title}`, ...line("Subtitle", input.subtitle), ...line("Date", input.date),
    ...line("Business", [input.business, input.business_info].filter(Boolean).join(", ")),
    ...pairs("Details", input.details), ...pairs("Key numbers", input.key_numbers),
  ];
}
const totalLines = (input: CreatePdfInput): string[] =>
  input.totals && input.totals.length > 0 ? [`Totals: ${input.totals.map((pair) => `${pair.label}: ${pair.value}`).join("; ")}`] : [];

/** Total visible text of a document. */
export function pdfTextLength(input: CreatePdfInput): number {
  const extra = [...headLines(input).slice(1), ...totalLines(input)].reduce((sum, line) => sum + line.length, 0);
  return input.sections.reduce(
    (total, section) => total + section.heading.length + sectionLines(section).reduce((sum, line) => sum + line.length, 0),
    input.title.length + extra,
  );
}

function truncatePreview(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  const marker = "\n...[truncated]";
  const limit = Math.max(0, maxChars - marker.length);
  return `${text.slice(0, limit)}${marker}`;
}

/** Complete produced text for validators and the Reviewer, never shown to the model. */
export function buildPdfFullText(input: CreatePdfInput): string {
  const lines: string[] = headLines(input);
  for (const section of input.sections) {
    lines.push(`Section: ${section.heading}`, ...sectionLines(section));
  }
  lines.push(...totalLines(input));
  return truncatePreview(lines.join("\n"), MAX_PDF_TEXT_CHARS);
}

/** Compact text preview for Reviewer; capped to avoid large tool outputs. */
export function buildPdfPreview(input: CreatePdfInput): string {
  const lines: string[] = ["PDF preview:", ...headLines(input)];
  const sections = input.sections.slice(0, MAX_PDF_PREVIEW_SECTIONS);
  for (const section of sections) {
    lines.push(`Section: ${section.heading}`);
    const body = sectionLines(section).join("\n").replace(/\s+/g, " ").trim();
    lines.push(body.length > 500 ? `${body.slice(0, 500)}...` : body);
  }
  if (input.sections.length > sections.length) {
    lines.push(
      `...[${input.sections.length - sections.length} more sections truncated]`,
    );
  }
  lines.push(...totalLines(input));
  return truncatePreview(lines.join("\n"), MAX_PDF_PREVIEW_CHARS);
}

export function renderPdf(input: CreatePdfInput, design: PdfDesign = { layout: "navy_report", color: "navy" }): Promise<Buffer> {
  return drawPdf(readDocument(input), design);
}

/**
 * Builds the `create_pdf` tool bound to the run's owner/task/repository.
 * Gating is the registry's job; this factory is only called when `Files` is on.
 */
export function createPdfTool(options: FileToolOptions = {}) {
  return tool({
    name: PDF_TOOL_NAME,
    description: CREATE_PDF_DESCRIPTION,
    parameters: createPdfParameters,
    execute: async (written: CreatePdfInput): Promise<string> => {
      const data = await dataFor(options, buildPdfFullText(written), written.sections.map((section) => section.heading));
      if (data?.hold) return data.hold;
      const input = data === null ? written : pdfWithData(written, data, MAX_PDF_TEXT_CHARS);
      if (pdfTextLength(input) > MAX_PDF_TEXT_CHARS) {
        return "Error: PDF content is too large.";
      }
      try {
        const looks = designSources(options, PDF_MIME);
        const design = await chooseDesign(
          options.userId, PDF_MIME, looks.saved,
          (last, chatLast) => pickPdf(pdfKind(input.kind, `${input.title} ${input.filename.replace(/[_-]/gu, " ")}`), { color: input.color, style: askedForStyle(options.userWords) ? input.style : null }, last, undefined, chatLast),
          looks.chat,
        );
        const bytes = await renderPdf(input, design);
        const preview = buildPdfPreview(input);
        const result = await publishFile(
          { ...options, ...(data === null ? {} : { missingRows: undefined }), fullText: buildPdfFullText(input), design: designName(design) },
          PDF_TOOL_NAME,
          bytes,
          input.filename,
          ".pdf",
          PDF_MIME,
          preview,
        );
        return data !== null && result.startsWith("Created file") ? result + dataNote(data, true) : result;
      } catch {
        return "Error: could not build the PDF.";
      }
    },
    errorFunction: () => "Error: could not build the PDF.",
  });
}
