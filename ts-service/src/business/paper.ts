import type { Run } from "./registry.js";
import { NO_DAY, ORDER } from "./orderTalk.js";
import { problem, type Problem } from "./problems.js";
import { daysIn, plusDays } from "./rules/sayDays.js";
import { qty, roundQty } from "./rules/money.js";
import { findUnit } from "./rules/units.js";
import { freeOf, heldText } from "./thaanWork.js";

/**
 * "70 fans for Rashid, wholesale": are they sold, or is it an order? The same goods and the same person make different
 * records, and the tool that the model picked is no proof that the person said it. Tools that share such a sentence stand
 * in one group here, with the words that settle it. When none was said, the kind of paper is missing like a day or a rate,
 * and it takes the place of the question that hangs on it: paid or for which day. So it never costs a turn of its own.
 */

/** What the words were tested for elsewhere already. */
export type Heard = { paid: (text: string) => boolean };
type Paper = {
  tools: readonly string[];
  /** false when this shop has only one of these papers */
  open?: (run: Run) => boolean;
  said: (text: string, run: Run, heard: Heard) => boolean;
  /** questions that belong to only one of the papers: they are asked inside this one */
  holds: readonly string[];
  ask: string;
  /** the words say that nothing may be written yet */
  early?: { said: RegExp; stop: Problem };
};

/** "Card" and "full" speak of the paper or the goods as often as of money. */
const money = (text: string, heard: Heard) => heard.paid(text.replace(/(?<!\p{L})(?:cards?|check|full|poor[aei]|jama)(?!\p{L})/giu, " ")) || /(?<!\p{L})(?:adv\p{L}*|bill|bil|invoice|parchi|rasee?d|receipt)(?!\p{L})|بل(?!\p{L})|ایڈوانس/iu.test(text);
/** The goods went, or go now. "Ke liye" is "for", "ne ... liye" is "took". */
const WENT = /(?<!\p{L})(?:(?<!whole\s*)sales?|be?ch\p{L}*|bik\p{L}*|sold|sells?|ga?y[aei]+|gai|l[ae]?gy?[aei]+|bh[ae]?j(?!n)\p{L}*|suppl\p{L}*|(?<!(?:k|ke|kay|kai|ky)\s+)(?:l[iy]+[aey]|lie|liy[ae]?n?|li)|d[iy]+[ae]+|diy[aei]n?|dya|dye|di|de ?do|de ?den?|gave|given?|gives?|took|takes?|taken|bought|buys?|uth[ae]\p{L}*|utha|kh[ae]?r[ie]*d\p{L}*|nik[ae]?l\p{L}*|picked)(?!\p{L})|بیچ|بک گ|گیا|گئ|دیا|دیے|دیئے|دی(?!\p{L})|(?<!کے )لیے|बेच|गया|गये|गए|दिया|दिए/iu;
/** The goods are for later: ordered, wanted, still to be given. */
const LATER = /(?<!\p{L})(?:o?rdrs?|ordars?|oders?|aa?rdar|book(?:ing|ed)\p{L}*|book kar\p{L}*|ch[ae]*h?[iy]+e+n?|mang(?!al|o)\p{L}+|maang\p{L}*|needs?|wants?|(?:den|bhejn|p[ao]h?o?nchan)[aei](?!\p{L}))(?!\p{L})|چاہی|चाहिए|منگ/iu;
const OFFER = /(?<!\p{L})(?:quot\p{L}*|estimate|offer|rates? (?:\p{L}+ )?(?:likh|ban|de|di|list|chah)\p{L}*|bhaa?w|kot?ation)(?!\p{L})|ریٹ|रेट/iu;
/** Goods of a supplier are here. */
const CAME = /(?<!\p{L})(?:a{1,2}(?:y+[aei]*n?|[ei]+)|aa ?g\p{L}*|utr\p{L}*|utar\p{L}*|mil(?:[aei]\p{L}{0,2})?|p[aou]*h?[aou]*n?ch\p{L}*|kh[ae]?r[ie]*d\p{L}*|receiv\p{L}*|recd|arriv\p{L}*|came|come|got|bought|deliver\p{L}*|purchase\p{L}*|l[iy]+[ae]|liy[ae]|(?<!(?:k|ke|kay|kai|ky)\s+)li|de ?g\p{L}*|d[iy]\p{L}{0,2}|bh[ae]?j(?!n)\p{L}*|ch[h]?or\p{L}*)(?!\p{L})|آئ|آیا|مل|आए|आया|मिल/iu;
const BACK = /(?<!\p{L})(?:[wv]a?p[ai]?s\p{L}*|return\p{L}*|back|laut\p{L}*|refund\p{L}*|bad[a]?l\p{L}*|exchang\p{L}*|chang\p{L}*|swap\p{L}*|jag[ae]?h|instead|replac\p{L}*|tabdeel)(?!\p{L})|واپس|بدل|वापस|बदल/iu;

const later = (text: string, run: Run) => daysIn(text, run.today).some((fits) => Array.from({ length: 14 }, (_, at) => plusDays(run.today, at + 1)).some(fits) && (!fits(run.today) || /(?<!\p{L})(?:a?gl[aeiy]+|next|baa?d|coming)(?!\p{L})/iu.test(text)));

const PAPERS: readonly Paper[] = [
  {
    tools: ["prepare_sale", "prepare_order", "prepare_quotation"], open: (run) => run.mine.shop.sections.includes("orders"),
    said: (text, run, heard) => WENT.test(text) || LATER.test(text) || ORDER.test(text) || OFFER.test(text) || NO_DAY.test(text) || money(text, heard) || later(text, run),
    holds: ["payment", "day"], ask: "is it sold now, and then paid or on credit, or is it an order, and then for which day (no day is a fine answer)",
  },
  {
    tools: ["prepare_sale_return", "prepare_exchange"], said: (text, _run, heard) => BACK.test(text) || CAME.test(text) || money(text, heard),
    holds: ["refund", "settle"], ask: "do the goods only come back, and then is the money given in cash, by bank or off the balance, or are they exchanged, and then for what",
  },
  {
    tools: ["prepare_purchase"], said: (text, _run, heard) => CAME.test(text) || money(text, heard),
    holds: ["payment"], ask: "are the goods here already, and then paid or on credit, or are they only to be ordered",
    early: { said: LATER, stop: problem("not_here_yet", "These goods are still to come, so there is no supplier bill yet. No card was made.",
      "Say in one short sentence that the bill is written when the goods are here, and offer to write the message to the supplier. Ask nothing about payment.") },
  },
];

/** Which kind of paper it is, when nobody said it: the question, and the questions that it holds; or a stop when it is too early. */
export function paperOf(tool: string, run: Run, texts: readonly string[], missing: readonly string[], heard: Heard): { ask: string; holds: readonly string[] } | Problem | null {
  const paper = PAPERS.find(({ tools }) => tools.includes(tool));
  if (paper === undefined || paper.open?.(run) === false || texts.some((text) => paper.said(text, run, heard))) return null;
  if (paper.early !== undefined && texts.some((text) => paper.early!.said.test(text))) return paper.early.stop;
  // a price offer has no question of its own; it only joins one that is asked anyway
  return missing.some((key) => paper.holds.includes(key)) || (tool === "prepare_quotation" && missing.length > 0) ? { ask: paper.ask, holds: paper.holds } : null;
}

/** Goods that will not be enough: known before the card, so it is said together with the question. Once for these goods and this quantity. */
export async function shortNow(run: Run, input: Record<string, unknown>): Promise<string | null> {
  const lines = (Array.isArray(input.items) ? input.items : []) as { product_id?: string | null; qty?: number; unit?: string }[];
  const ids = [...new Set(lines.map((line) => line.product_id).filter((id): id is string => typeof id === "string"))];
  if (ids.length === 0) return null;
  const [goods, parts] = await Promise.all([run.shop.products(ids), run.shop.parts(ids)]);
  const facts = goods.flatMap((product) => {
    const wanted = roundQty(lines.filter((line) => line.product_id === product.id).reduce((all, line) => all + (line.qty ?? 0) * (findUnit(product, line.unit ?? "")?.contains ?? 0), 0));
    const part = parts[product.id];
    const free = Math.max(freeOf(product, part), 0);
    if (wanted <= free || !run.hints.once(`stock ${product.id} ${wanted}`)) return [];
    const [unit, held] = [product.base_unit, part?.held ?? 0];
    return [`${product.name}: ${qty(wanted)} ${unit} wanted, ${qty(Math.max(product.stock, 0))} ${unit} in stock${held === 0 && !product.with_others ? "" : `, ${qty(free)} ${unit} free`}${held === 0 ? "" : ` (${heldText(part!, unit)})`}`];
  });
  return facts.length === 0 ? null : `${facts.slice(0, 3).join("; ")}.`;
}
