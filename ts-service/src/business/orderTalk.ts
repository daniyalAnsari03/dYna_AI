import { COMMON } from "./mentions.js";
import { problem, type Problem } from "./problems.js";
import type { Run } from "./registry.js";
import { ENGLISH, URDU } from "./rules/speech.js";
import { apart, DAY, kindsIn } from "./said.js";
import type { Product } from "./store.js";
import { isThaan, thaanUnit } from "./thaanWork.js";

/**
 * What belongs to the order or the sale that is talked about now. In a test "Abdullah ka 5 thaan ka order hai" got the
 * product of an earlier talk about prices, and the questions for it came one by one.
 */

const ORDER_WORD = /(?<!\p{L})(?:orders?|aa?rdar)(?!\p{L})|آرڈر|ऑर्डर/iu;
const WANTS = /(?<!\p{L})(?:chahiye|chaiye|chahye|chahiyen)(?!\p{L})|چاہی|चाहिए/iu;
/** "mujhe rates chahiye" wants to know something and orders nothing. */
const FOR_ME = /(?<!\p{L})(?:mu?jh?\p{L}*|hame?in|hume?i?n?|ham[ae]?|rates?)(?!\p{L})|مجھے|ہمیں|मुझे|हमें/iu;
const ORDER = { test: (text: string) => ORDER_WORD.test(text) || (WANTS.test(text) && !FOR_ME.test(text)) };
const SALE = /(?<!\p{L})(?:be?a?ch\p{L}*|bik\p{L}{0,2}|sold|sell|sale kar\p{L}*)(?!\p{L})|بیچ|बेच/iu;
/** "the same", "of this one": then an earlier product is meant. */
const SAME = /(?<!\p{L})(?:same|this|that|these|it|ye?hi|yahi|wo?hi|isi|usi|iska|iske|iski|isko|is k[aei]|is ko|in ka|dobara|again)(?!\p{L})/iu;
const NO_DAY = /(?<!\p{L})(?:no day|no date|any ?time|koi (?:bhi )?(?:din|day|date|tareekh|jaldi)|jab (?:bhi|ready|tayy?ar|ho)|baad mein|later|din nahi|bina (?:din|tareekh))(?!\p{L})/iu;
/** The question for the day, in what the app wrote last. */
const ASKED_DAY = /(?<!\p{L})(?:din|day|date|tareekh|tarikh|kab|when|chahiye kab)(?!\p{L})|کب|تاریخ|دن|कब|दिन/iu;
const LOOKS = /(?<!\p{L})(?:dikh\p{L}*|bata\p{L}*|bta\p{L}*|details?|detail|list|show|kitn\p{L}*|kaun\p{L}*|kon\p{L}*|kya|kia hai|which|what|how|see|tell)(?!\p{L})|\?|؟|دکھ|بتا|کتن|کون|کیا|दिखा|बता|कितन|कौन|क्या/iu;

type Talk = Pick<Run, "work" | "asked" | "said" | "corrects">;
/** The messages of the order or sale that is not on a card yet; null when nothing of the kind is talked about. */
export function tradeTalk({ work }: Pick<Run, "work">): { texts: readonly string[]; order: boolean } | null {
  const at = work.map((text) => ORDER.test(text) || SALE.test(text)).lastIndexOf(true);
  if (at < 0) return null;
  // "5 thaan ka order hai", then "20 gaz ka order rakho": one order, so it begins with the first of them
  let from = at;
  for (let one = at - 1; one >= 0 && at - one <= 6 && !LOOKS.test(work[one]!); one -= 1) if (ORDER.test(work[one]!) || SALE.test(work[one]!)) from = one;
  const texts = work.slice(from);
  return { texts, order: texts.some((text) => ORDER.test(text)) };
}
/** Goods that were only looked up to go on with an order: nobody asked to see them. */
export const readForTrade = (run: Pick<Run, "work" | "said">): boolean => tradeTalk(run) !== null && !LOOKS.test(run.said);

const plain = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").replace(/(.)\1+/gu, "$1");
const wordsOf = (text: string) => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
const close = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && apart(a, b) <= (Math.min(a.length, b.length) >= 7 ? 2 : 1));
/** Was one of these goods named, by any word of its name, its other names or its category? */
function isNamed(product: Product, texts: readonly string[]): boolean {
  const said = texts.flatMap(wordsOf).map(plain);
  const own = [product.style ?? product.name, ...product.nicknames, product.category ?? ""].flatMap(wordsOf).filter((word) => word.length >= 3).map(plain);
  return own.length === 0 || own.some((word) => said.some((one) => close(one, word)));
}

/** The goods of this card were never named for this order: they come from an earlier subject of the chat. It stops once; the second try passes. */
export async function productNotNamed(run: Run, ids: readonly (string | null | undefined)[], dayOpen: boolean): Promise<Problem | null> {
  const talk = run.corrects ? null : tradeTalk(run);
  const wanted = [...new Set(ids.filter((id): id is string => typeof id === "string"))];
  // Urdu and Hindi script cannot be compared with names in Latin letters
  if (talk === null || wanted.length === 0 || talk.texts.some((text) => SAME.test(text) || /[\u0600-\u06FF\u0900-\u097F]{2}/.test(text))) return null;
  const goods = await run.shop.products(wanted);
  // goods that nobody named at all come from a photo or a file; only an earlier subject is taken by mistake
  const earlier = run.heard.slice(0, run.heard.length - talk.texts.length);
  const strange = goods.filter((product) => !isNamed(product, [...talk.texts, run.asked]) && isNamed(product, earlier));
  if (strange.length === 0 || !run.mentions.once("goods not named")) return null;
  const names = [...new Set(strange.map((product) => product.style ?? product.name))].join(", ");
  return problem("product_not_named", `Since this order or sale began, nobody named ${names}. No card was made.`,
    `Do not take a product from an earlier subject of the chat. Ask in ONE short question for everything that is missing: ${missingOf(run, talk.texts, true, dayOpen).join(", ")}. Only when the person did name it, in another spelling, call the tool again exactly as before.`);
}
const missingOf = (run: Talk, texts: readonly string[], product: boolean, day: boolean) => {
  const { retail, wholesale } = kindsIn(texts.join("\n"));
  return [...(product ? ["which product, and which colour when it has colours"] : []), ...(retail || wholesale ? [] : ["wholesale or retail"]), ...(day ? ["for which day (no day is a fine answer)"] : [])];
};

/** An order without a day: asked once, together with what else is missing. "No day" is an answer. */
export function dayOpen(run: Run, day: string | null): boolean {
  if (day !== null || run.corrects) return false;
  const talk = tradeTalk(run);
  return talk !== null && !talk.texts.some((text) => NO_DAY.test(text)) && !ASKED_DAY.test(run.asked) && !run.hints.asksBefore(dayKey(run));
}
export const dayKey = (run: Pick<Run, "heard" | "work">) => `order day ${run.heard.length - run.work.length}`;
export const DAY_TOO = "Ask in the same question for which day the order is wanted. When a day was said already, send it in deliver_on instead. When the person wants no day, or gives none, deliver_on stays null.";

/** What a new order still needs, beside the answer of a search, so that it becomes one question and not four. */
export async function orderNeeds(run: Run): Promise<{ this_order_still_needs?: string; how_to_ask?: string }> {
  const talk = tradeTalk(run);
  if (talk === null || !talk.order || LOOKS.test(run.said) || !run.mine.shop.sections.includes("orders")) return {};
  if (talk.texts.some((text) => /[\u0600-\u06FF\u0900-\u097F]{2}/.test(text))) return {};
  const open = missingOf(run, talk.texts, !talk.texts.some((text) => SAME.test(text)) && (await goodsIn(run, [...talk.texts, run.asked])).length === 0,
    !talk.texts.some((text) => DAY.test(text) || NO_DAY.test(text)) && !ASKED_DAY.test(run.asked) && !run.hints.asksBefore(dayKey(run)));
  return open.length === 0 ? {} : {
    this_order_still_needs: open.join("; "),
    how_to_ask: "Ask for all of it in ONE short question, with nothing that was said already. Take no product from an earlier subject of the chat.",
  };
}

/** Goods whose name has one of the words of these texts, letter by letter. */
async function goodsIn(run: Run, texts: readonly string[]): Promise<Product[]> {
  const words = [...new Set(texts.flatMap(wordsOf).filter((word) => word.length >= 4 && !/^\d/.test(word) && !URDU.has(word) && !ENGLISH.has(word) && !COMMON.has(word) && !/^(?:thaa?n|gaz+|meter|order)s?$/.test(word)))].slice(-6);
  const found = await Promise.all(words.map(async (word) => (await run.shop.findProducts(word, 5)).rows
    .filter((row) => [row.style ?? row.name, ...row.nicknames].flatMap(wordsOf).some((part) => plain(part) === plain(word)))));
  return found.flat();
}
/** "tehra mehrun" while the talk is about Dohra Satan: another product of the shop has that name, and that colour. */
export async function otherGoods(run: Run, rows: readonly Product[]): Promise<{ the_message_names?: string[]; not_part_of_this_order?: string; what_to_do?: string }> {
  const seen = new Set(rows.map((row) => row.style_id ?? row.id));
  // a word that is already explained by the goods that were found: their name or their colour
  const mine = new Set(rows.flatMap((row) => wordsOf(`${row.style ?? row.name} ${row.colour ?? ""}`)).map(plain));
  const others = (await goodsIn(run, [run.said])).filter((row) => !seen.has(row.style_id ?? row.id) && !wordsOf(row.style ?? row.name).some((word) => mine.has(plain(word))));
  const names = [...new Set(others.map((row) => row.style ?? row.name))].slice(0, 3);
  if (names.length === 0) return {};
  // the app proposed these goods for the order, the person did not: the answer puts others in their place
  const talk = tradeTalk(run);
  const mistaken = talk === null ? [] : [...new Set(rows.filter((row) => !isNamed({ ...row, category: null }, talk.texts)).map((row) => row.style ?? row.name))].slice(0, 3);
  return {
    the_message_names: names,
    ...(mistaken.length === 0 ? {} : { not_part_of_this_order: `The person never named ${mistaken.join(", ")} for this order, so it does not belong to it: ${names.join(", ")} takes its place, and the quantity of the newest message is the whole order. Never add both up.` }),
    what_to_do: "The newest message names this product of the shop. Look it up with find_product and see whether the colour of the message is one of its colours; when it fits, that product is meant. Never say that a colour does not exist before you looked there.",
  };
}

/** "1 thaan of 20 gaz" of goods that have no thaan size: an offer to keep it, once. Only for a role that may change products. */
export async function thaanOffer(run: Run, items: readonly { product_id?: string }[], note: string | null): Promise<Record<string, unknown>> {
  const { role } = run.mine.me;
  const length = /thaa?n\s*(?:of|x|=)?\s*(\d+(?:\.\d+)?)/i.exec(note ?? "")?.[1];
  const [id] = [...new Set(items.map((item) => item.product_id))];
  if (length === undefined || id === undefined || (role !== "owner" && role !== "manager")) return {};
  const [product] = await run.shop.products([id]);
  if (product === undefined || thaanUnit(product) !== null || product.units.some((unit) => isThaan(unit.name)) || run.hints.wasAsked(`thaan ${product.style_id ?? id}`)) return {};
  return { offer_too: `${product.style ?? product.name} has no thaan size yet. After the sentence about the card, offer in one short question to keep "1 thaan = ${length} ${product.base_unit}" for it, so that orders and sales can be written in thaan. It is a card of its own and changes no stock. Do it only after a yes.` };
}
