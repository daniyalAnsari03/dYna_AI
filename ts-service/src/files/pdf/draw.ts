import PDFDocument from "pdfkit";
import { PALETTES } from "../palettes.js";
import type { FontDoc } from "./fonts.js";
import { boldCover, editorial, navyReport } from "./layoutsA.js";
import { cleanInvoice, handbook, minimal } from "./layoutsB.js";
import type { PdfDesign, PdfDoc, PdfLayout } from "./model.js";
import type { Context } from "./page.js";
import { TextEngine } from "./text.js";

const LAYOUTS: Record<PdfLayout, (context: Context) => void> = {
  navy_report: navyReport, editorial, bold_cover: boldCover, minimal, clean_invoice: cleanInvoice, handbook,
};

/** Draws the document in one of the designs. */
export function drawPdf(data: PdfDoc, design: PdfDesign): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      autoFirstPage: false, bufferPages: true, lang: data.rtl ? "ur" : "en",
      info: { Title: data.title, ...(data.business === "" ? {} : { Author: data.business }) },
    }) as unknown as FontDoc;
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    try {
      const text = new TextEngine(doc);
      LAYOUTS[design.layout]({ doc, pen: { doc, text, rtl: data.rtl }, text, data, colors: PALETTES[design.color] });
      doc.end();
    } catch (error) {
      reject(error instanceof Error ? error : new Error("could not draw the PDF"));
    }
  });
}
