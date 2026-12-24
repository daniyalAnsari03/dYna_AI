import { drawPdf } from "../files/pdf/draw.js";
import type { Block, PdfDoc } from "../files/pdf/model.js";
import { cleanText, mostlyUrdu } from "../files/pdf/text.js";
import { drawXlsx } from "../files/xlsx/draw.js";
import { readSheet, type SheetInput } from "../files/xlsx/model.js";
import { cellsOf, type Report } from "./reports.js";
import type { Shop } from "./store.js";

/** The Excel and the PDF file of a report. Every figure is one of the report; nothing is worked out here. */

export const REPORT_FORMATS = ["excel", "pdf"] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];
type Business = Pick<Shop, "name" | "city" | "currency">;

const tidy = (text: string) => cleanText(text).replace(/\s+/gu, " ").trim();
/** Rows that did not fit are said in the file as well. */
const cut = (report: Report) => (report.total > report.rows.length ? [`${report.rows.length} of ${report.total} rows are in this file.`] : []);

export async function reportXlsx(shop: Business, report: Report, title: string): Promise<Buffer> {
  // totals only where they can be added: a share or a profit line of a list with a sum row cannot
  const sums = report.rows.length > 1 && report.total === report.rows.length && report.columns[0]?.label !== "Part"
    ? report.columns.filter((column) => column.type === "money").map((column) => column.label) : [];
  const input: SheetInput = {
    name: "Report", title, columns: report.columns.map((column) => column.label), types: report.columns.map((column) => column.type), rows: report.rows, totals: sums,
  };
  const book = {
    filename: "report", sheets: [input], title, subtitle: [shop.name, `Amounts in ${shop.currency}`, ...report.remarks, ...cut(report)].join(". ").replaceAll("..", "."),
    key_numbers: report.tiles.map(({ label, value }) => ({ label, value })),
  };
  return drawXlsx([{ name: "Report", sheet: readSheet(input, book, 0) }], { layout: "minimal_list", color: "navy" });
}

export function reportDoc(shop: Business, report: Report, title: string): PdfDoc {
  const { columns, rows } = cellsOf(report, shop.currency, false);
  const { chart } = report;
  // a chart of many small steps cannot be read on paper
  const drawn: Block[] = chart !== null && chart.points.length <= 14 && chart.points.every((point) => point.value >= 0)
    ? [{ kind: "chart", labels: chart.points.map((point) => tidy(point.label)), values: chart.points.map((point) => point.value), unit: "" }] : [];
  const notes = [...report.remarks, ...cut(report)];
  return {
    // the days stand under the title already
    title: tidy(title.replace(`, ${report.note}`, "")), subtitle: "", date: report.note, business: tidy(shop.name), businessInfo: shop.city ?? "",
    details: [], numbers: report.tiles.map(({ label, value }) => ({ label, value: tidy(value) })), totals: [],
    rtl: mostlyUrdu([title, shop.name, ...rows.map((row) => row[0] ?? "")]),
    sections: [
      ...(drawn.length === 0 ? [] : [{ heading: chart!.label, blocks: drawn }]),
      { heading: tidy(report.title), blocks: rows.length === 0 ? [{ kind: "text", text: "Nothing was recorded here." }]
        : [{ kind: "table", total: report.columns[0]?.label === "Part", columns: columns.map((column) => column.label), rows: rows.map((row) => row.map(tidy)) }] },
      ...(notes.length === 0 ? [] : [{ heading: "Please note", blocks: [{ kind: "list" as const, items: notes.map(tidy), numbered: false }] }]),
    ],
  };
}

export const reportFile = (shop: Business, report: Report, title: string, format: ReportFormat): Promise<Buffer> =>
  (format === "excel" ? reportXlsx(shop, report, title) : drawPdf(reportDoc(shop, report, title), { layout: "navy_report", color: "navy" }));
