import { imageUrls } from "../connectors/imageUrl.js";
import type { JsonValue } from "../db/repository.js";
import { namedTables } from "../memory/taskKind.js";
import type { CreatePdfInput } from "../tools/createPdf.js";
import type { CreateXlsxInput } from "../tools/createXlsx.js";

/** Puts rows of the database into a PDF, a workbook or a Markdown text. */

export type DataColumn = {
  name: string;
  type: string;
  key: boolean;
  /** an id that was changed into the name it stands for */
  named: boolean;
};
export type DataTable = {
  name: string;
  columns: DataColumn[];
  rows: Record<string, JsonValue>[];
  /** the database has more rows than these */
  more: boolean;
  /** columns that could not be read */
  unread?: string[];
  /** the user asked for the data itself */
  allData: boolean;
  /** belongs to another table, like the items of an order */
  part: boolean;
};
export type FileData = { tables: DataTable[]; missing: string[]; hold: string | null };

const MAX_PDF_COLUMNS = 8;
const LONG = 120;
/** Fields nobody misses on a page. */
const TRIVIAL = /^(?:id|slug|sort_order|created_at|updated_at)$/u;
const MAX_BODY = 8_000;
/** Long texts of more rows than this would bury the rows; an Excel file holds them. */
const MAX_TEXT_ROWS = 12;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu;
/** Columns people look for first. */
const FIRST = [
  /(?:^|_)(?:name|title)$/u, /number$|^sku$|^code$/u, /role|status/u, /price|total|amount|fee|discount/u,
  /stock|quantity|qty/u, /category/u, /email|phone/u, /address|city|country/u,
];

const label = (name: string): string => {
  const text = name.replace(/^.*\./u, "").replace(/(.)_id$/u, "$1").replace(/_/gu, " ").trim();
  return /^(?:id|sku|url)$/iu.test(text) ? text.toUpperCase() : text.charAt(0).toUpperCase() + text.slice(1);
};

function show(value: JsonValue | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.map(show).filter(Boolean).join(", ");
  if (typeof value === "object") return Object.entries(value).map(([key, entry]) => `${label(key)}: ${show(entry as JsonValue)}`).join("; ");
  const text = String(value);
  if (/^\s*[[{]/u.test(text)) {
    try {
      return show(JSON.parse(text) as JsonValue);
    } catch {
      return text;
    }
  }
  return /^\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-][\d:]+)$/u.test(text) ? text.slice(0, 10) : text;
}

const filled = (table: DataTable, column: DataColumn): boolean => table.rows.some((row) => show(row[column.name]) !== "");

/** What a reader of a page needs: no ids, links and technical fields. */
function pageColumns(table: DataTable): { short: DataColumn[]; long: DataColumn[]; left: DataColumn[] } {
  const short: DataColumn[] = [];
  const long: DataColumn[] = [];
  const left: DataColumn[] = [];
  for (const column of table.columns) {
    if (!filled(table, column)) continue;
    const values = table.rows.map((row) => row[column.name] ?? null).filter((value) => value !== null);
    const technical =
      /^(?:slug|sort_order|updated_at|low_stock_threshold)$/u.test(column.name) || /image/u.test(column.name) ||
      (table.rows.length > 3 && values.length === table.rows.length && values.every((value) => typeof value === "boolean" && value === values[0])) ||
      (!column.named && values.every((value) => UUID.test(String(value)))) ||
      values.some((value) => imageUrls(value, column.name) !== null || /^https?:\/\//u.test(String(value)));
    if (technical) left.push(column);
    else if (values.some((value) => show(value).length > LONG)) long.push(column);
    else short.push(column);
  }
  const rank = (column: DataColumn) => {
    const at = FIRST.findIndex((pattern) => pattern.test(column.name));
    return at === -1 ? FIRST.length : at;
  };
  const best = short.map((column, at) => ({ column, at })).sort((a, b) => rank(a.column) - rank(b.column) || a.at - b.at).map(({ column }) => column);
  // one to three rows are shown as lines of name and value, so all of them fit
  const max = table.rows.length <= 3 ? best.length : MAX_PDF_COLUMNS;
  return { short: best.slice(0, max), long, left: [...left, ...best.slice(max)] };
}

const nameOf = (table: DataTable, row: Record<string, JsonValue>, at: number): string => {
  const column = table.columns.find((entry) => /^(?:name|title|full_name)$/u.test(entry.name)) ??
    table.columns.find((entry) => /number$|^sku$/u.test(entry.name));
  return (column === undefined ? "" : show(row[column.name])) || `${label(table.name)} ${at + 1}`;
};

const fold = (text: string): string => text.toLowerCase().replace(/[*_`]/gu, "").replace(/\s+/gu, " ").trim();

/** True when the text already has every row with its values. */
function holdsAll(text: string, table: DataTable): boolean {
  if (table.rows.length === 0 || table.more) return false;
  const words = fold(text);
  const { short, long } = pageColumns(table);
  const checked = [...short, ...long];
  return table.rows.every((row, at) => {
    if (!words.includes(fold(nameOf(table, row, at)))) return false;
    const values = checked.map((column) => fold(show(row[column.name]))).filter((value) => value !== "");
    return values.filter((value) => words.includes(value.slice(0, 200))).length >= values.length * 0.8;
  });
}

/** Sentences that point to a screen, or say that something was not read. */
const POINTS_AWAY =
  /result card|card above|(?:not|n't) (?:be )?(?:fetched|retrieved|included|read)\b|(?:display|output|column|character) limit|limitation|truncat|incomplete|text cut/iu;
const keepSentences = (text: string): string =>
  text.split("\n")
    .map((line) => {
      if (!POINTS_AWAY.test(line)) return line;
      let gone = false;
      return line.split(/(?<=[.!?])\s+/u).filter((part) => {
        // "This PDF therefore ..." goes together with the sentence before it
        gone = POINTS_AWAY.test(part) || (gone && /^(?:this|these|they|it|therefore|so|is liye|isliye)\b/iu.test(part));
        return !gone;
      }).join(" ");
    })
    .join("\n").trim();

const ABSENT = new Set("not cannot couldnt wasnt werent isnt arent nahi nahin nhi nh unavailable missing excluded omitted".split(" "));
/** Words of a sentence that only says that a table is not there. */
const AROUND = new Set((
  "available included fetched retrieved read returned found loaded shown provided accessible be been is are was were has have had could can the a an of for from in on at to and also but " +
  "data records record rows row table tables section details information info list this run time file pdf excel sheet report export document database db currently yet note " +
  "ka ki ke k ko se mein me m main aur bhi yeh ye mojood shamil mil mila mile mili hasil ho hua hue hui huay hai hain tha thay thi saka sake saki sakay gaya gaye gayi ja kiya kiye ki"
).split(" "));

/**
 * True for a text that says nothing but "these tables are not available",
 * while their rows are in the file. Any other word, or a table that really is
 * missing, and the text stays.
 */
function saysMissing(text: string, there: readonly string[]): boolean {
  const parted = text.split(SENTENCE).filter((part) => part.trim() !== "");
  return parted.length > 0 && parted.every((part) => partSaysMissing(part, there));
}
const SENTENCE = /(?<=[.!?;])\s+|\n/u;
function partSaysMissing(text: string, there: readonly string[]): boolean {
  const words = text.toLowerCase().replace(/['’`]/gu, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!words.some((word) => ABSENT.has(word))) return false;
  const names = namedTables(text, there);
  const parts = new Set(names.flatMap((name) => name.replace(/^.*\./u, "").split("_")).flatMap((word) => {
    const one = word.replace(/ies$/u, "y").replace(/s$/u, "");
    return [word, one, one.endsWith("y") ? `${one.slice(0, -1)}ies` : `${one}s`];
  }));
  return names.length > 0 && words.every((word) => ABSENT.has(word) || AROUND.has(word) || parts.has(word));
}
/** The tables whose rows are all in the file. */
const complete = (data: FileData): string[] =>
  data.tables.filter((table) => table.rows.length > 0 && !table.more && table.unread === undefined).map((table) => table.name);

function withoutFalse(text: string, there: readonly string[]): string {
  const lines = text.split("\n").flatMap((line) => {
    const parts = line.split(SENTENCE);
    const kept = parts.filter((part) => !partSaysMissing(part, there));
    if (kept.length === 0 && line.trim() !== "") return [];
    return [kept.length === parts.length ? line : kept.join(" ").replace(/;\s*$/u, "")];
  });
  return lines.join("\n");
}

type Pair = { label: string; value: string };
const truePairs = <T extends Pair>(pairs: T[], there: readonly string[]): T[] =>
  pairs.flatMap((pair) => {
    const value = withoutFalse(pair.value, there);
    return value.trim() === "" || saysMissing(`${pair.label} ${pair.value}`, there) ? [] : [{ ...pair, value }];
  });

/** The document without statements that its own rows prove wrong. */
function truePdf(input: CreatePdfInput, there: readonly string[]): CreatePdfInput {
  if (there.length === 0) return input;
  return {
    ...input,
    ...(input.subtitle ? { subtitle: withoutFalse(input.subtitle, there) } : {}),
    ...(input.details ? { details: truePairs(input.details, there) } : {}),
    ...(input.key_numbers ? { key_numbers: truePairs(input.key_numbers, there) } : {}),
    sections: input.sections.flatMap((section) => {
      const wrong = (text: string) => saysMissing(`${section.heading} ${text}`, there);
      const body = wrong(section.body) ? "" : withoutFalse(section.body, there);
      const items = section.items?.map((item) => (wrong(item) ? "" : withoutFalse(item, there))).filter((item) => item.trim() !== "");
      const rows = section.table?.rows.filter((row) => !saysMissing(row.join(" "), there));
      const changed = body !== section.body || items?.length !== section.items?.length || rows?.length !== section.table?.rows.length;
      const empty = body.trim() === "" && !items?.length && !rows?.length && !section.chart && !section.highlight;
      if (changed && empty && namedTables(section.heading, there).length === 0) return [];
      return [{
        ...section, body,
        ...(items === undefined ? {} : { items }),
        ...(section.table && rows ? { table: rows.length > 0 ? { ...section.table, rows } : undefined } : {}),
      }];
    }),
  };
}

type Section = CreatePdfInput["sections"][number];
type Plan = { table: DataTable; sections: Section[]; size: number };

function pdfSections(table: DataTable, heading: string, texts: boolean, max: number): Section[] {
  const { short, long, left } = pageColumns(table);
  const rows = table.rows.slice(0, max);
  const notes: string[] = [];
  if (table.rows.length === 0) notes.push("This table has no rows.");
  if (rows.length < table.rows.length) notes.push(`Only the first ${rows.length} of ${table.rows.length} rows fit here. An Excel file can hold all of them.`);
  if (table.more) notes.push("The database has more rows than could be read.");
  if (table.unread !== undefined) notes.push(`Could not be read: ${table.unread.map(label).join(", ")}.`);
  const missing = [...left, ...(texts ? [] : long)].filter((column) => !TRIVIAL.test(column.name));
  if (missing.length > 0) notes.push(`Not shown here: ${missing.map((column) => label(column.name)).join(", ")}. An Excel file holds these too.`);
  const sections: Section[] = [];
  const tabular = rows.length > 0 && short.length > 0 && (short.length > 1 || long.length === 0);
  if (tabular || notes.length > 0) {
    sections.push({
      heading, body: notes.join(" "),
      ...(tabular ? { table: { columns: short.map((column) => label(column.name)), rows: rows.map((row) => short.map((column) => show(row[column.name]))) } } : {}),
    });
  }
  if (!texts) return sections;
  for (const column of long) {
    const said = rows.map((row, at) => ({ name: nameOf(table, row, at), text: show(row[column.name]) })).filter((entry) => entry.text !== "");
    // a policy is a part of its own, a short bio is a line under a name
    const whole = said.reduce((sum, entry) => sum + entry.text.length, 0) / Math.max(1, said.length) > 600;
    if (!whole) {
      sections.push({ heading: `${heading}: ${label(column.name).toLowerCase()}`, body: "", items: said.map((entry) => `${entry.name}: ${entry.text.replace(/\s+/gu, " ")}`) });
      continue;
    }
    for (const { name, text } of said) {
      for (let at = 0; at < text.length; at += MAX_BODY) sections.push({ heading: `${heading}: ${name}${at === 0 ? "" : " (continued)"}`, body: text.slice(at, at + MAX_BODY) });
    }
  }
  return sections;
}

const sectionText = (section: Section): string =>
  [section.heading, section.body, ...(section.items ?? []), ...(section.table ? [section.table.columns.join(" | ")] : []),
    ...(section.table?.rows ?? []).map((row) => row.join(" | "))].join("\n");
const sizeOf = (sections: Section[]): number => sections.reduce((sum, section) => sum + sectionText(section).length, 0);

/** Shortens the largest tables until everything fits; a cut is always written in the file. */
function fit(tables: { table: DataTable; heading: string }[], room: number): Plan[] {
  const states = tables.map(({ table, heading }) => ({ table, heading, texts: table.rows.length <= MAX_TEXT_ROWS, max: table.rows.length }));
  const build = (): Plan[] => states.map(({ table, heading, texts, max }) => {
    const sections = pdfSections(table, heading, texts, max);
    return { table, sections, size: sizeOf(sections) };
  });
  let plans = build();
  for (let round = 0; round < 80 && plans.reduce((sum, plan) => sum + plan.size, 0) > room; round += 1) {
    const order = plans.map((plan, at) => ({ state: states[at]!, size: plan.size })).sort((a, b) => b.size - a.size).map((entry) => entry.state);
    order[0]!.max = Math.max(1, Math.floor(order[0]!.max * 0.8));
    plans = build();
  }
  return plans;
}

export function pdfWithData(written: CreatePdfInput, data: FileData, limit: number): CreatePdfInput {
  const input = truePdf(written, complete(data));
  const text = input.sections.map(sectionText).join("\n");
  const add = data.tables.filter((table) => !holdsAll(text, table));
  if (add.length === 0) return input;
  const names = add.map((table) => table.name);
  const places = new Map<string, number>();
  const headings = new Map<string, string>();
  const kept: Section[] = [];
  for (const section of input.sections) {
    const about = namedTables(section.heading, names);
    if (about.length === 1 || about.length === 2) {
      // the section of this table is written again with its rows
      for (const name of about) {
        if (places.has(name)) continue;
        places.set(name, kept.length);
        if (about.length === 1 && !saysMissing(section.heading, [name])) headings.set(name, section.heading);
      }
      continue;
    }
    if ((POINTS_AWAY.test(section.heading) || (/\bnotes?\b/iu.test(section.heading) && POINTS_AWAY.test(section.body))) && !section.table) continue;
    const body = keepSentences(section.body);
    const items = section.items?.filter((item) => !POINTS_AWAY.test(item));
    if (body === "" && !items?.length && !section.table && !section.chart && !section.highlight) continue;
    kept.push({ ...section, body, ...(items === undefined ? {} : { items }) });
  }
  const end = kept.length;
  if (data.missing.length > 0) {
    kept.push({ heading: "Not in this file", body: `The rows of these tables could not be read: ${data.missing.map(label).join(", ")}.` });
  }
  const plans = fit(add.map((table) => ({ table, heading: headings.get(table.name) ?? label(table.name) })), Math.max(4_000, limit - sizeOf(kept) - 2_000));
  const at = new Map<number, Section[]>();
  // the items of an order come right after the orders
  const order = [...places.keys()];
  const rankOf = (plan: Plan) => (places.has(plan.table.name) ? order.indexOf(plan.table.name) : order.length);
  const ordered = plans.filter((plan) => !plan.table.part).sort((a, b) => rankOf(a) - rankOf(b)).flatMap((plan) => [plan, ...plans.filter((part) => part.table.part && belongs(part.table.name, plan.table.name))]);
  let last = end;
  for (const { table, sections } of ordered) {
    const place = places.get(table.name) ?? (table.part ? last : end);
    last = place;
    at.set(place, [...(at.get(place) ?? []), ...sections]);
  }
  const sections: Section[] = [];
  for (let index = 0; index <= kept.length; index += 1) {
    sections.push(...(at.get(index) ?? []));
    const own = kept[index];
    if (own !== undefined) sections.push(own);
  }
  return { ...input, sections };
}

const belongs = (part: string, parent: string): boolean => part.startsWith(`${parent.replace(/ies$/u, "y").replace(/s$/u, "")}_`);

/** Tells the agent what the file holds, so its answer does not say that something is missing. */
export function dataNote(data: FileData, pdf: boolean): string {
  if (data.tables.length === 0) return "";
  const list = data.tables.map((table) => `${label(table.name)} (${table.rows.length} rows${table.more ? ", the database has more" : ""}${table.unread === undefined ? "" : `, without ${table.unread.map(label).join(", ")}, which could not be read`})`).join(", ");
  return `\n\nThe app put these tables of the database into the file itself: ${list}. Their texts were read again in full for the file; do not say that they are cut.` +
    (pdf ? " A PDF leaves out ids, image links and long texts of long lists, and says so in the file." : "") +
    (data.tables.some((table) => table.unread !== undefined) ? " Tell the user which fields could not be read." : "") +
    (data.missing.length > 0 ? ` Not in the file, because they could not be read: ${data.missing.map(label).join(", ")}. Tell the user this.` : "");
}

/** The sheet of a workbook that only has the tables of the database. */
export const DATA_SHEET = "(data)";

type Sheet = CreateXlsxInput["sheets"][number];

function sheetOf(table: DataTable, name: string): Sheet {
  const some = table.columns.filter((column) => filled(table, column));
  const list = some.length > 0 ? some : table.columns;
  const numeric = (column: DataColumn) => !column.named && !column.key && /^(?:numeric|decimal|int|bigint|smallint|real|double|money|float)/iu.test(column.type);
  return {
    name: name.slice(0, 31),
    columns: list.map((column) => label(column.name)),
    rows: table.rows.map((row) => list.map((column) => {
      const value = row[column.name] ?? null;
      if (value === null || typeof value === "number") return value;
      return numeric(column) && Number.isFinite(Number(value)) ? Number(value) : show(value);
    })),
    ...(table.more || table.unread !== undefined
      ? { title: [table.more ? "The database has more rows than could be read" : "", table.unread === undefined ? "" : `Could not be read: ${table.unread.map(label).join(", ")}`].filter(Boolean).join(". ").slice(0, 120) }
      : {}),
  };
}

export function xlsxWithData(written: CreateXlsxInput, data: FileData): CreateXlsxInput {
  const there = complete(data);
  const input: CreateXlsxInput = there.length === 0 ? written : {
    ...written,
    ...(written.title ? { title: withoutFalse(written.title, there) } : {}),
    ...(written.subtitle ? { subtitle: withoutFalse(written.subtitle, there) } : {}),
    ...(written.key_numbers ? { key_numbers: truePairs(written.key_numbers, there) } : {}),
    sheets: written.sheets.map((sheet) => ({
      ...sheet,
      ...(sheet.title ? { title: withoutFalse(sheet.title, there) } : {}),
      rows: sheet.rows.filter((row) => !saysMissing(row.map((cell) => show(cell)).join(" "), there)),
    })),
  };
  const text = input.sheets.map((sheet) => [sheet.name, ...sheet.rows.map((row) => row.map((cell) => show(cell)).join(" | "))].join("\n")).join("\n");
  const add = data.tables.filter((table) => !holdsAll(text, table));
  if (add.length === 0) return input;
  const names = add.map((table) => table.name);
  const done = new Set<string>();
  const sheets = input.sheets.filter((sheet) => sheet.name !== DATA_SHEET).flatMap((sheet): Sheet[] => {
    const about = namedTables(sheet.name, names);
    if (about.length !== 1) return [sheet];
    if (done.has(about[0]!)) return [];
    done.add(about[0]!);
    return [sheetOf(add.find((table) => table.name === about[0])!, saysMissing(sheet.name, about) ? label(about[0]!) : sheet.name)];
  });
  sheets.push(...add.filter((table) => !done.has(table.name)).map((table) => sheetOf(table, label(table.name))));
  if (data.missing.length > 0) sheets.push({ name: "Not in this file", columns: ["Table that could not be read"], rows: data.missing.map((name) => [label(name)]) });
  return { ...input, sheets };
}

const cellMd = (text: string): string => text.replace(/\|/gu, "\\|").replace(/\s*\n\s*/gu, " ");

export function markdownWithData(written: string, data: FileData, limit: number): string {
  const there = complete(data);
  // headings stay here: the part below one is replaced as a whole
  const content = written.split("\n").map((line) => (/^#/u.test(line) ? line : withoutFalse(line, there))).join("\n");
  const names = data.tables.filter((table) => !holdsAll(content, table)).map((table) => table.name);
  if (names.length === 0) return content;
  // a part of the text is a heading with the lines below it
  const input: CreatePdfInput = {
    filename: "data", title: "data",
    sections: content.split(/^(?=#{1,6}\s)/mu).map((part, index) => {
      const heading = part.split("\n", 1)[0]!.replace(/^#+\s*/u, "");
      return /^##/u.test(part) && namedTables(heading, names).length === 1
        ? { heading, body: part }
        : { heading: `\u0000${index}`, body: keepSentences(part) };
    }),
  };
  return pdfWithData(input, data, limit).sections.map((section) => {
    if (section.heading.startsWith("\u0000")) return section.body.trim();
    const table = section.table;
    return [
      `## ${section.heading}`, section.body,
      ...(section.items ? [section.items.map((item) => `- ${item}`).join("\n")] : []),
      ...(table
        ? [[`| ${table.columns.map(cellMd).join(" | ")} |`, `|${table.columns.map(() => " --- |").join("")}`,
          ...table.rows.map((row) => `| ${row.map((cell) => cellMd(String(cell))).join(" | ")} |`)].join("\n")]
        : []),
    ].filter((part) => part.trim() !== "").join("\n\n");
  }).filter((part) => part !== "").join("\n\n");
}
