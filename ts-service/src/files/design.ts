import type { TaskRepository } from "../db/repository.js";
import type { ColorName } from "./palettes.js";
import { PDF_LAYOUTS, type PdfDesign, type PdfKind, type PdfLayout } from "./pdf/model.js";
import { XLSX_LAYOUTS, type XlsxDesign, type XlsxKind, type XlsxLayout } from "./xlsx/model.js";

/** Picks a layout and colors that suit a file and differ from the last one. */

const PDF_FITS: Record<PdfKind, readonly PdfLayout[]> = {
  report: ["navy_report", "editorial", "bold_cover", "minimal"],
  research: ["editorial", "navy_report", "minimal"],
  plan: ["bold_cover", "navy_report", "handbook"],
  proposal: ["minimal", "bold_cover", "editorial", "navy_report"],
  invoice: ["clean_invoice"],
  policy: ["handbook", "minimal", "editorial"],
  letter: ["minimal", "editorial"],
  other: ["navy_report", "editorial", "bold_cover", "minimal", "handbook"],
};
const XLSX_FITS: Record<XlsxKind, readonly XlsxLayout[]> = {
  sales: ["navy_report", "green_stock", "minimal_list"],
  stock: ["green_stock", "navy_report", "minimal_list"],
  budget: ["warm_budget", "navy_report", "green_stock"],
  list: ["minimal_list", "green_stock", "navy_report"],
  comparison: ["teal_compare", "minimal_list"],
  schedule: ["plum_planner", "minimal_list"],
  other: ["navy_report", "minimal_list", "green_stock", "warm_budget"],
};
const PDF_COLORS: readonly ColorName[] = ["navy", "blue", "green", "teal", "purple", "orange", "red", "pink", "gold", "black"];

/** The kind of a document when the agent did not say it. */
function kindFrom<Kind extends string>(text: string, words: readonly (readonly [Kind, RegExp])[], other: Kind): Kind {
  return words.find(([, pattern]) => pattern.test(text))?.[0] ?? other;
}
const PDF_WORDS = [
  ["invoice", /\b(?:invoice|bill|receipt|quotation)\b|رسید|بل نمبر/iu],
  ["proposal", /\b(?:proposal|offer)\b|تجویز/iu],
  ["policy", /\b(?:policy|terms|handbook|guide|manual|rules|sop)\b|پالیسی/iu],
  ["plan", /\b(?:plan|roadmap|strategy)\b|منصوبہ/iu],
  ["research", /\b(?:research|market|analysis|study)\b|تحقیق/iu],
  ["letter", /\b(?:letter|application)\b|درخواست|خط بنام/iu],
  ["report", /\b(?:report|summary|review)\b|رپورٹ/iu],
] as const;
const XLSX_WORDS = [
  ["budget", /\b(?:budget|expenses?|spending|costs?)\b|بجٹ/iu],
  ["stock", /\b(?:stock|inventory)\b|اسٹاک/iu],
  ["comparison", /\b(?:compar\w+|versus|vs)\b|موازنہ/iu],
  ["schedule", /\b(?:schedule|timetable|planner|timeline|calendar)\b|شیڈول/iu],
  ["sales", /\b(?:sales|orders?|revenue)\b|فروخت|آرڈر/iu],
  ["list", /\b(?:list|contacts?|tasks?|leads?|directory)\b|فہرست/iu],
] as const;

export const pdfKind = (kind: PdfKind | null | undefined, text: string): PdfKind =>
  kind ?? kindFrom<PdfKind>(text, PDF_WORDS, "other");
export const xlsxKind = (kind: XlsxKind | null | undefined, text: string): XlsxKind =>
  kind ?? kindFrom<XlsxKind>(text, XLSX_WORDS, "other");

const STYLE_WORDS = /\b(?:styles?|designs?|layouts?|looks?|themes?|templates?|minimal|simple|saada|sada|editorial|magazine|handbook|navy report|bold|cover)\b|ڈیزائن|سادہ|اسٹائل/iu;

/** The agent likes to fill in a style by itself; it counts only when the user spoke about the look. */
export const askedForStyle = (words: string | undefined): boolean => words === undefined || STYLE_WORDS.test(words);

type Wish<Layout> = { style?: Layout | null | undefined; color?: ColorName | null | undefined };

function pick<Layout extends string>(
  fits: readonly Layout[], all: readonly Layout[], wish: Wish<Layout>, last: string | null, random: () => number, chatLast: string | null,
): { layout: Layout; color: ColorName } {
  const [lastLayout, lastColor] = (last ?? "").split(":");
  const [chatLayout, chatColor] = (chatLast ?? "").split(":");
  const one = <Item>(items: readonly Item[]): Item => items[Math.min(items.length - 1, Math.floor(random() * items.length))]!;
  const without = <Item>(items: readonly Item[], item: unknown): readonly Item[] => {
    const rest = items.filter((candidate) => candidate !== item);
    return rest.length > 0 ? rest : items;
  };
  const layout = wish.style && all.includes(wish.style) ? wish.style : one(without(without(fits, chatLayout), lastLayout));
  const color = wish.color && PDF_COLORS.includes(wish.color) ? wish.color : one(without(without(PDF_COLORS, chatColor), lastColor));
  return { layout, color };
}

export const pickPdf = (kind: PdfKind, wish: Wish<PdfLayout>, last: string | null, random = Math.random, chatLast: string | null = null): PdfDesign => {
  // the one invoice design does not come twice in a row in the same chat
  const again = kind === "invoice" && chatLast?.startsWith("clean_invoice:") === true;
  return pick(again ? ["minimal", "editorial"] : PDF_FITS[kind], PDF_LAYOUTS, wish, last, random, chatLast);
};
export const pickXlsx = (kind: XlsxKind, wish: Wish<XlsxLayout>, last: string | null, random = Math.random, chatLast: string | null = null): XlsxDesign =>
  pick(XLSX_FITS[kind], XLSX_LAYOUTS, wish, last, random, chatLast);

export const designName = (design: PdfDesign | XlsxDesign): string => `${design.layout}:${design.color}`;

/** Two files made at the same time do not see each other in the database. */
const recent = new Map<string, string>();
const MOST_USERS = 5000;

type Saved = (() => Promise<string | null>) | undefined;

async function lastOf(key: string, saved: Saved): Promise<string | null> {
  if (!recent.has(key) && saved !== undefined) {
    try {
      const found = await saved();
      return recent.get(key) ?? found;
    } catch {
      // the look of the last file is not worth an error
    }
  }
  return recent.get(key) ?? null;
}

function remember(key: string, name: string): void {
  recent.delete(key);
  if (recent.size >= MOST_USERS) recent.delete(recent.keys().next().value!);
  recent.set(key, name);
}

/** `last` is the look of the user's newest file, `chatLast` the one of the newest file in this chat. */
export async function chooseDesign<Design extends PdfDesign | XlsxDesign>(
  user: string | undefined,
  mimeType: string,
  saved: Saved,
  choose: (last: string | null, chatLast: string | null) => Design,
  chat?: { id: string; saved: Saved },
): Promise<Design> {
  const key = `${user ?? ""}|${mimeType}`;
  const chatKey = chat === undefined ? undefined : `${key}|${chat.id}`;
  const [last, chatLast] = await Promise.all([lastOf(key, saved), chatKey === undefined ? null : lastOf(chatKey, chat!.saved)]);
  // nothing waits from here on, so two files made at once see each other
  const design = choose(recent.get(key) ?? last, chatKey === undefined ? null : (recent.get(chatKey) ?? chatLast));
  remember(key, designName(design));
  if (chatKey !== undefined) remember(chatKey, designName(design));
  return design;
}

/** Where the looks of earlier files are found: all files of the user, and those of this chat. */
export function designSources(options: { repo?: TaskRepository; userId?: string; taskId?: string; chatTaskIds?: readonly string[] }, mimeType: string) {
  const { repo, userId, taskId, chatTaskIds = [] } = options;
  if (repo === undefined || userId === undefined) return { saved: undefined, chat: undefined };
  const id = chatTaskIds[0] ?? taskId;
  return {
    saved: () => repo.lastFileDesign(userId, mimeType),
    chat: id === undefined ? undefined : {
      id, saved: chatTaskIds.length === 0 ? undefined : () => repo.lastFileDesign(userId, mimeType, chatTaskIds),
    },
  };
}
