import { cleanText, mostlyUrdu } from "./text.js";
import type { ColorName } from "../palettes.js";

/** What the six PDF layouts draw. Nothing here is made up by code. */
export type Pair = { label: string; value: string };
export type TableBlock = { kind: "table"; columns: string[]; rows: string[][]; total: boolean; /** one row shown as name and value lines */ record?: true };
export type Block =
  | { kind: "text"; text: string }
  | { kind: "list"; items: string[]; numbered: boolean }
  | TableBlock
  | { kind: "chart"; labels: string[]; values: number[]; unit: string }
  | { kind: "highlight"; number: string; text: string };
export type Section = { heading: string; blocks: Block[] };
export type PdfDoc = {
  title: string;
  subtitle: string;
  date: string;
  business: string;
  businessInfo: string;
  details: Pair[];
  numbers: Pair[];
  totals: Pair[];
  sections: Section[];
  /** an Urdu document reads from the right */
  rtl: boolean;
};

export const PDF_KINDS = ["report", "research", "plan", "proposal", "invoice", "policy", "letter", "other"] as const;
export type PdfKind = (typeof PDF_KINDS)[number];
export const PDF_LAYOUTS = ["navy_report", "editorial", "bold_cover", "minimal", "clean_invoice", "handbook"] as const;
export type PdfLayout = (typeof PDF_LAYOUTS)[number];
export type PdfDesign = { layout: PdfLayout; color: ColorName };

export type PdfSectionInput = {
  heading: string;
  body: string;
  items?: string[] | null | undefined;
  numbered?: boolean | null | undefined;
  table?: { columns: string[]; rows: (string | number)[][]; total_row?: boolean | null | undefined } | null | undefined;
  chart?: { labels: string[]; values: number[]; unit?: string | null | undefined } | null | undefined;
  highlight?: { number?: string | null | undefined; text: string } | null | undefined;
};
export type PdfInput = {
  title: string;
  sections: PdfSectionInput[];
  subtitle?: string | null | undefined;
  date?: string | null | undefined;
  business?: string | null | undefined;
  business_info?: string | null | undefined;
  details?: Pair[] | null | undefined;
  key_numbers?: Pair[] | null | undefined;
  totals?: Pair[] | null | undefined;
};

const tidy = (text: string | null | undefined): string => cleanText(text ?? "").trim();
const oneLine = (text: string | null | undefined): string => tidy(text).replace(/\s+/gu, " ");
/** Marks of Markdown that would only stand around in a document. */
const plain = (text: string): string =>
  text
    .replace(/\*\*(.+?)\*\*/gsu, "$1")
    .replace(/__(\S(?:.*?\S)?)__/gsu, "$1")
    .replace(/`([^`\n]+)`/gu, "$1")
    .replace(/^#{1,6}\s+/gmu, "")
    .trim();
const cellsOf = (line: string): string[] =>
  line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => oneLine(plain(cell)));

const isTotal = (cell: string | undefined): boolean => /^(?:grand |sub ?)?total\b/i.test(cell ?? "") || /^کل\b/u.test(cell ?? "");

function table(columns: string[], rows: string[][], total: boolean): TableBlock | null {
  const count = Math.max(columns.length, ...rows.map((row) => row.length));
  if (count === 0 || rows.length === 0) return null;
  const fill = (row: string[]) => Array.from({ length: count }, (_, index) => row[index] ?? "");
  return { kind: "table", columns: columns.some((name) => name !== "") ? fill(columns) : [], rows: rows.map(fill), total };
}

/** Plain text with lists and tables written the way people type them. */
export function readBody(body: string): Block[] {
  const blocks: Block[] = [];
  let text: string[] = [];
  const flush = () => {
    const joined = plain(text.join("\n"));
    if (joined !== "") blocks.push({ kind: "text", text: joined });
    text = [];
  };
  const lines = tidy(body).split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (/^\s*\|.*\|\s*$/u.test(line) && /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/u.test(lines[i + 1] ?? "")) {
      const rows: string[][] = [];
      let at = i + 2;
      while (at < lines.length && /^\s*\|.*\|\s*$/u.test(lines[at]!)) rows.push(cellsOf(lines[at++]!));
      const found = table(cellsOf(line), rows, isTotal(rows.at(-1)?.[0]));
      if (found !== null) {
        flush();
        blocks.push(found);
        i = at - 1;
        continue;
      }
    }
    const bullet = /^\s*(?:[-*\u2022\u25cf\u25aa]|(\d{1,3})[.)])\s+(\S.*)$/u.exec(line);
    if (bullet !== null) {
      const numbered = bullet[1] !== undefined;
      const item = plain(bullet[2]!);
      const last = text.length === 0 ? blocks.at(-1) : undefined;
      if (last?.kind === "list" && last.numbered === numbered) last.items.push(item);
      else if (!numbered || bullet[1] === "1") {
        flush();
        blocks.push({ kind: "list", items: [item], numbered });
      } else text.push(line);
      continue;
    }
    if (line.trim() === "") flush();
    else text.push(line.trim());
  }
  flush();
  return blocks;
}

function section(input: PdfSectionInput): Section {
  const blocks = readBody(input.body);
  const items = (input.items ?? []).map((item) => plain(tidy(item)).replace(/^(?:[-*\u2022]|\d{1,3}[.)])\s+/u, "")).filter((item) => item !== "");
  if (items.length > 0) blocks.push({ kind: "list", items, numbered: input.numbered === true });
  if (input.table) {
    const rows = input.table.rows.map((row) => row.map((cell) => plain(tidy(String(cell)))));
    const found = table(input.table.columns.map(oneLine), rows, input.table.total_row === true || isTotal(rows.at(-1)?.[0]));
    if (found !== null) blocks.push(found);
  }
  if (input.chart) {
    const count = Math.min(input.chart.labels.length, input.chart.values.length);
    if (count > 0) {
      blocks.push({
        kind: "chart", unit: oneLine(input.chart.unit),
        labels: input.chart.labels.slice(0, count).map(oneLine), values: input.chart.values.slice(0, count),
      });
    }
  }
  if (input.highlight && (tidy(input.highlight.text) !== "" || oneLine(input.highlight.number) !== "")) {
    blocks.push({ kind: "highlight", number: oneLine(input.highlight.number), text: plain(tidy(input.highlight.text)) });
  }
  return { heading: oneLine(plain(input.heading)), blocks };
}

const pairs = (list: Pair[] | null | undefined): Pair[] =>
  (list ?? []).map((pair) => ({ label: oneLine(pair.label), value: tidy(pair.value) })).filter((pair) => pair.label !== "" || pair.value !== "");

function* textsOf(doc: Omit<PdfDoc, "rtl">): Iterable<string> {
  yield doc.title;
  for (const part of doc.sections) {
    yield part.heading;
    for (const block of part.blocks) {
      if (block.kind === "text" || block.kind === "highlight") yield block.text;
      else if (block.kind === "list") yield* block.items;
      else if (block.kind === "table") for (const row of block.rows) yield* row;
    }
  }
}

export function readDocument(input: PdfInput): PdfDoc {
  const doc = {
    title: oneLine(plain(input.title)),
    subtitle: oneLine(input.subtitle),
    date: oneLine(input.date),
    business: oneLine(input.business),
    businessInfo: tidy(input.business_info),
    details: pairs(input.details),
    numbers: pairs(input.key_numbers),
    totals: pairs(input.totals),
    sections: input.sections.map(section),
  };
  return { ...doc, rtl: mostlyUrdu(textsOf(doc)) };
}
