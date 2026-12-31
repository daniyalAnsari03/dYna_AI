import { sameBones } from "./rules/shortWords.js";
import { problem, type Problem } from "./problems.js";
import { COMMON } from "./mentions.js";
import { oneRateOf } from "./oneRate.js";
import type { Run } from "./registry.js";
import { ENGLISH, URDU } from "./rules/speech.js";
import { daysIn } from "./rules/sayDays.js";
import { requestOf } from "./request.js";
import { apart, kindsIn } from "./said.js";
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
export const ORDER = { test: (text: string) => ORDER_WORD.test(text) || (WANTS.test(text) && !FOR_ME.test(text)) };
export const SALE = /(?<!\p{L})(?:be?a?ch\p{L}*|bik\p{L}{0,2}|sold|sell|sale kar\p{L}*)(?!\p{L})|بیچ|बेच/iu;
/** "the same", "of this one": then an earlier product is meant. */
const SAME = /(?<!\p{L})(?:same|this|that|these|it|ye?hi|yahi|wo?hi|isi|usi|iska|iske|iski|isko|is k[aei]|is ko|iss? (?:mein|mai|me|m|se|say)|in ka|dobara|again)(?!\p{L})/iu;
export const NO_DAY = /(?<!\p{L})(?:no day|no date|any ?time|koi (?:bhi )?(?:din|day|date|tareekh|jaldi)|jab (?:bhi|ready|tayy?ar|ho)|baad mein|later|(?:din|day|date|tareekh) (?:(?:koi|bhi|ki?) )*(?:nahi+n?|nhi|nai|koi|zaroori nahi)|bina (?:din|tareekh))(?!\p{L})/iu;
/** The question for the day, in what the app wrote last. */
const ASKED_DAY = /(?<!\p{L})(?:din|day|date|tareekh|tarikh|kab|when|chahiye kab)(?!\p{L})|کب|تاریخ|دن|कब|दिन/iu;
export const LOOKS = /(?<!\p{L})(?:dikh\p{L}*|bata\p{L}*|bta\p{L}*|details?|detail|list|show|kitn\p{L}*|kaun\p{L}*|kon\p{L}*|kya|kia hai|which|what|how|see|tell)(?!\p{L})|\?|؟|دکھ|بتا|کتن|کون|کیا|दिखा|बता|कितन|कौन|क्या/iu;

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
const close = (a: string, b: string) => a === b || sameBones(a, b) || (Math.min(a.length, b.length) >= 4 && apart(a, b) <= (Math.min(a.length, b.length) >= 7 ? 2 : 1));
/** Was one of these goods named, by any word of its name, its other names or its category? */
function isNamed(product: Product, texts: readonly string[]): boolean {
  const said = texts.flatMap(wordsOf).map(plain);
  const own = [product.style ?? product.name, ...product.nicknames, product.category ?? ""].flatMap(wordsOf).filter((word) => word.length >= 3).map(plain);
  return own.length === 0 || own.some((word) => said.some((one) => close(one, word)));
}

/** Goods of a card that were named for an earlier subject of the chat, and not in this request. */
export async function strangeGoods(run: Run, ids: readonly (string | null | undefined)[], words: string | null, texts: readonly string[]): Promise<string[]> {
  const wanted = [...new Set(ids.filter((id): id is string => typeof id === "string"))];
  // Urdu and Hindi script cannot be compared with names in Latin letters
  if (wanted.length === 0 || texts.some((text) => SAME.test(text) || /[\u0600-\u06FF\u0900-\u097F]{2}/.test(text))) return [];
  const goods = await run.shop.products(wanted);
  const earlier = run.heard.filter((text) => !texts.includes(text));
  // another word for the goods, such as a short name: it has to stand in this request and to be more than a number and a unit
  const other = words !== null && wordsOf(words).some((word) => word.length >= 3 && !/\d/.test(word) && !URDU.has(word) && !ENGLISH.has(word) && !COMMON.has(word) && texts.some((text) => wordsOf(text).some((one) => close(plain(one), plain(word)))));
  return other ? [] : [...new Set(goods.filter((product) => !isNamed(product, [...texts, run.asked]) && isNamed(product, earlier)).map((product) => product.style ?? product.name))];
}
/** None of these goods stands in the messages, by any word of its name, and none is what the talk is about. */
export async function noneNamed(run: Run, ids: readonly string[], texts: readonly string[], about: ReadonlySet<string>): Promise<boolean> {
  if (ids.length === 0 || texts.some((text) => /[\u0600-\u06FF\u0900-\u097F]{2}/.test(text))) return false;
  const goods = await run.shop.products([...new Set(ids)]);
  return goods.length > 0 && goods.every((product) => !about.has(product.style_id ?? product.id) && !isNamed(product, texts));
}
const missingOf = (texts: readonly string[], product: boolean, day: boolean, oneRate: boolean) => {
  const { retail, wholesale } = kindsIn(texts.join("\n"));
  return [...(product ? ["which product, and which colour when it has colours"] : []), ...(retail || wholesale || oneRate ? [] : ["wholesale or retail"]), ...(day ? ["for which day; no day is a fine answer"] : [])];
};

/** The day was asked for already in this request: an answer without one means that there is none. */
export const dayAsked = (run: Pick<Run, "asked" | "hints">, { start }: { start: string }): boolean => (/[?؟]/.test(run.asked) && ASKED_DAY.test(run.asked)) || run.hints.asksBefore(`order day ${start}`);

/** What a new order still needs, beside the answer of a search, so that it becomes one question and not four. */
export async function orderNeeds(run: Run, buyers: readonly { id: string }[]): Promise<Record<string, unknown>> {
  const request = await requestOf(run, { about: "customer", ask: [], leave: [], usual: {} }, "order");
  const talk = tradeTalk({ work: request.texts });
  if (talk === null || !talk.order || LOOKS.test(run.said) || !run.mine.shop.sections.includes("orders")) return {};
  if (talk.texts.some((text) => /[\u0600-\u06FF\u0900-\u097F]{2}/.test(text))) return {};
  const goods = await goodsIn(run, [...talk.texts, run.asked]);
  const noGoods = !talk.texts.some((text) => SAME.test(text)) && goods.length === 0;
  const open = missingOf(talk.texts, noGoods,
    !talk.texts.some((text) => daysIn(text, run.today).length > 0 || NO_DAY.test(text)) && !dayAsked(run, request), oneRateOf(goods) !== null);
  // "X ka order chala gaya": no goods and no quantity, so it can be an order of before. The records decide.
  if (noGoods && buyers.length === 1 && run.mine.me.role !== "accounts" && !/\d/.test(talk.texts.join(" "))) {
    const { rows } = await run.shop.orders({ kind: "order", state: "open", person: buyers[0]!.id, today: run.today, limit: 5, offset: 0 });
    if (rows.length > 0) return {
      open_orders: rows.map((row) => ({ order_no: row.no, taken_on: row.day, wanted_on: row.for_day, goods: row.items.map((item) => `${item.qty} ${item.unit} ${item.name}`) })),
      about_these: "No goods were named, so the message is about one of these orders: it went out, it changes, or it is asked about. Its goods and its rate are known; ask for neither. Only when the words clearly say that a NEW order is taken, ask for the goods.",
    };
  }
  return open.length === 0 ? {} : {
    this_order_still_needs: open.join("; "),
    how_to_ask: "Ask for all of it in ONE short question, with nothing that was said already. Take no product from an earlier subject of the chat.",
  };
}

/** Goods whose name has one of the words of these texts, letter by letter. */
export async function goodsIn(run: Pick<Run, "shop">, texts: readonly string[]): Promise<Product[]> {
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

/**
 * A card without goods: "1 poora thaan naye wala" speaks of the cloth of the message before. The app names what was
 * talked about last; whether the words point back to it, the AI judges. Without such a talk the goods are asked for.
 */
export function goodsBefore(run: Run, input: { items?: readonly unknown[]; sets?: readonly unknown[] | null; from_quotation?: number | null }): Problem | null {
  if ((input.items ?? []).length + (input.sets ?? []).length > 0 || (input.from_quotation ?? null) !== null) return null;
  const last = [...run.named].reverse().filter(([, name]) => !/\((?:customer|supplier|staff)\)$/.test(name)).slice(0, 3);
  return last.length === 0 ? null : problem("no_goods", "No goods are on it yet.",
    `The goods that were talked about last in this chat, newest first: ${last.map(([id, name]) => `${JSON.stringify(name)} ${id}`).join("; ")}. When the message points back to them ("it", "this one", "the same", "the old one", "the new one", or a quantity without a name right after them), it is the newest: call this tool again with it. When the message starts something new, ask what goods.`);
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
