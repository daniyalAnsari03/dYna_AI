import type { Card } from "./cards.js";
import { ENGLISH, URDU } from "./rules/speech.js";
import type { ShopDoor } from "./store.js";

/**
 * Nothing that the person named may get lost on the way to the card. In a test one of two
 * customers was dropped, and the card looked right to anybody who read it quickly. A message can
 * hold several jobs, and each card is one of them, so no card is stopped for what is not on it.
 * At the end of the answer the names of the message that this shop knows, and its amounts, are
 * looked for on all cards, tables and in the text; what is open goes back to the model once.
 */

type Named = { name: string; words: string[]; close: string[] };
type Look = Pick<ShopDoor, "findPeople" | "findProducts">;

/** Words that are in the names of many shops, or that say what is done, not to whom. */
export const COMMON = new Set(("store stores trader traders shop cloth house garment garments textile textiles general company brothers sons sahib saab bhai baji customer supplier new old order bill invoice sale sell "
  + "price rate retail wholesale holsale holsell special discount limit credit cash bank easypaisa jazzcash cheque payment advance salary attendance stock product item goods piece pieces pcs pis box carton cartons dozen darjan peti thaan than gaz metre meter yard kilo "
  + "size colour color rang small medium large black blue white red green pink yellow brown grey kala neela safed laal hara "
  + "paid half full total each number phone name naam address delivery quotation return exchange cancel save card allow today tomorrow monday tuesday wednesday thursday friday saturday sunday "
  + "january february march april june july august september october november december hazar lakh sau darj saman cheez cheezen aadhe aadha dono sab wapis baki remaining").split(" "));

const fold = (word: string) => {
  const plain = word.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/(.)\1+/g, "$1");
  return plain.length > 4 ? plain.replace(/(?:[aeiouy]+|s)$/, "") : plain;
};
const split = (text: string) => (text.match(/[\p{L}\p{N}]+/gu) ?? []).map(fold).filter((word) => word !== "");
/** One letter more, less or different. */
function near(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let at = 0;
  while (at < a.length && a[at] === b[at]) at += 1;
  return a.slice(at + 1) === b.slice(at + 1) || a.slice(at) === b.slice(at + 1) || a.slice(at + 1) === b.slice(at);
}

/** Money and counts of the message, as numbers; no phone numbers, bill numbers, years, or an amount that is taken back. */
export const amountsOf = (text: string): number[] => readingsOf(text).map(([value]) => value!);
/** Each amount with everything it can mean: "345 k" is 345,000 or "345 ke", 345 each. */
function readingsOf(text: string): number[][] {
  const found = new Map<number, number[]>();
  for (const hit of text.matchAll(/(?<![\d.,/+-])(\d[\d,]*(?:\.\d+)?)\s*(k|hazar|hazaar|thousand|lakh|lac)?\b(?![-/]\d)/gi)) {
    const [whole, digits, times] = hit as unknown as [string, string, string | undefined];
    const [before, after] = [text.slice(0, hit.index), text.slice(hit.index + whole.length)];
    if (/^0/.test(digits) || /^\d{7,}$/.test(digits)) continue;
    if (/(?:\bnot|\binstead of|\bbill|\binvoice|\border|\bsale|\bpurchase|\bquotation|\bno\.?|#|january|february|march|april|may|june|july|august|september|october|november|december)\s*$/i.test(before)) continue;
    if (/^\s*(?:ki jagah|ke bajaye|(?:rs|rupay|rupees|wala|wali)?\s*(?:nahi|nahin|nai|nhi|not)\b)/i.test(after)) continue;
    const value = Number(digits.replaceAll(",", "")) * (times === undefined ? 1 : /^la/i.test(times) ? 100_000 : 1000);
    const plain = Number(digits.replaceAll(",", ""));
    if (value >= 50) found.set(value, times?.toLowerCase() === "k" ? [value, plain] : [value]);
  }
  return [...found.values()];
}

const EMPTY = /(?<![\d.,])0(?![\d.,]*\d)|[۰٠]|\b(?:zero|zeero|sifar|sifr|khaa?li|empty|nothing|nil|none|kuch? (?:bhi )?na?h[iy]n?|khatam)\b|صفر|خالی|ختم|کچھ (?:بھی )?نہیں/i;
const IN_WORDS = /[۱-۹١-٩]|\b(?:hazaa?r|sau|lakh|lac|thousand|hundred)\b|ہزار|لاکھ/i;
/**
 * Was this count really said? "Close the day" alone once became a card with a count of 0, as if somebody
 * had counted. A number in digits must be there; one in words cannot be compared, so it passes. Zero needs its own word.
 */
export function wasCounted(messages: readonly string[], value: number): boolean {
  return messages.slice(-3).some((text) => {
    if (value === 0) return EMPTY.test(text);
    return IN_WORDS.test(text) || /\d\s*k\b/i.test(text) || numbersIn(text).has(value);
  });
}

const textOf = (card: Card) => JSON.stringify([card.name, card.lines, card.table?.rows ?? [], card.total, card.warnings]);
const numbersIn = (text: string) => new Set((text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((part) => Number(part.replaceAll(",", ""))));

export class Mentions {
  private readonly shown: string[] = [];
  private readonly asked = new Set<string>();
  private readonly found = new Map<string, Promise<Named[]>>();
  private readonly words: string[];

  constructor(private readonly said: string, private readonly shop: Look, private readonly seesSuppliers: boolean, private readonly staff: readonly string[]) {
    this.words = [...new Set((said.toLowerCase().match(/[a-z][a-z']{2,}/g) ?? []).filter((word) => !URDU.has(word) && !ENGLISH.has(word) && !COMMON.has(word)))].slice(0, 12);
  }

  /** A card of this answer that is on the screen. */
  add(card: Card): void {
    this.shown.push(textOf(card));
  }

  /** true the first time: a check that stops only once */
  once(what: string): boolean {
    const key = `once ${what}`;
    if (this.asked.has(key)) return false;
    this.asked.add(key);
    return true;
  }

  /** Names and amounts of the message that are on no card or table of the answer, nor in its text. `more` is what else the person sees. */
  async open(more: string): Promise<string[]> {
    const seen = `${this.shown.join(" ")} ${more}`;
    const there = numbersIn(seen);
    return [...(await this.missing(seen)).map((name) => JSON.stringify(name)), ...readingsOf(this.said).filter((all) => !all.some((value) => there.has(value))).map(([value]) => value!.toLocaleString("en-US"))];
  }

  private async missing(text: string): Promise<string[]> {
    const there = new Set(split(text));
    const open = this.words.filter((word) => !there.has(fold(word)));
    const lists = await Promise.all(open.map((word) => this.known(word)));
    const out: string[] = [];
    for (const rows of lists) {
      // the word can also mean something that is there under its other name
      if (rows.length === 0 || rows.some((row) => row.words.every((word) => there.has(word)))) continue;
      const [first] = rows;
      if (!out.includes(first!.name)) out.push(first!.name);
    }
    return out;
  }

  /** What this shop has under exactly this word; with one letter different only when nothing has it exactly. */
  private known(word: string): Promise<Named[]> {
    let rows = this.found.get(word);
    if (rows === undefined) this.found.set(word, (rows = this.search(word).catch(() => [])));
    return rows;
  }

  private async search(word: string): Promise<Named[]> {
    const [customers, suppliers, products] = await Promise.all([
      this.shop.findPeople("customer", word, 4), this.seesSuppliers ? this.shop.findPeople("supplier", word, 4) : { rows: [] }, this.shop.findProducts(word, 4),
    ]);
    const named = (name: string, others: readonly string[] = []): Named => {
      const words = split(name);
      const own = words.filter((part) => !COMMON.has(part) && !COMMON.has(`${part}s`));
      return { name, words: own.length === 0 ? words : own, close: others.flatMap(split) };
    };
    const rows = [
      ...this.staff.map((name) => named(name)), ...customers.rows.map((row) => named(row.name)), ...suppliers.rows.map((row) => named(row.name)),
      ...products.rows.map((row) => named(row.style ?? row.name, row.nicknames)),
    ];
    const wanted = fold(word);
    const same = rows.filter((row) => [...row.words, ...row.close].includes(wanted));
    return same.length > 0 ? same : rows.filter((row) => [...row.words, ...row.close].some((part) => near(part, wanted)));
  }
}
