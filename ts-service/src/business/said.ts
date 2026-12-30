import { wasCounted } from "./mentions.js";
import { problem, type Problem } from "./problems.js";
import { roundQty } from "./rules/money.js";
import { ENGLISH, URDU } from "./rules/speech.js";
import { isThaan } from "./thaanWork.js";
import type { Run } from "./registry.js";
import type { StockChoice } from "./thaanWork.js";

/**
 * What the person really said. The model fills fields that nobody told it: wholesale for a shop, the new stock.
 * These decide about money, so the app looks into the messages itself and asks when nothing is there.
 */

const WHOLESALE = /(?<!\p{L})(?:(?:wh?|h)oo?l\p{L}{0,3}[\s-]?s[aei]{1,2}l+e?r?|thoke?)(?!\p{L})|ہول ?سیل|تھوک|होल ?से?ल|थोक/iu;
const RETAIL = /(?<!\p{L})(?:r[eiy]{1,2}t[aei]{1,2}l+e?r?|parch?oon|khud?ra|walk[- ]?in)(?!\p{L})|ریٹ[یے]?ل|پرچون|रि?ी?टेल|खुदरा/iu;
const PURCHASE = /(?<!\p{L})(?:purchase|purchas|buy(?:ing)?|cost|bought|k[hk]?a?r(?:ee?|ii?)d\p{L}*|lagat)(?!\p{L})|خرید|खरीद/iu;
const BOTH = /(?<!\p{L})(?:both|don+on?|dono)(?!\p{L})|دونوں|दोनों/iu;
const NEW = /(?<!\p{L})(?:new|latest|taza|na[iy][aeiy]{0,2}|nae|nya|nye)(?!\p{L})|نی[اے]|نئ[ےی]|न[यए]|नई/iu;
const OLD = /(?<!\p{L})(?:old|puran\p{L}{0,2}|pe?hl\p{L}{1,2}\s+wa?l\p{L}*|pichl\p{L}{1,2})(?!\p{L})|پران|پہل[اےی] وال|पुरान|पहले वाल/iu;
/** numbers that are written as words cannot be compared, so they pass */
const NUMBER_WORDS = /(?<!\p{L})(?:ek|aik|do|teen|chaa?r|paa?nch|chh?e|saat|aath|nau|das|gya?rah|ba[a]?rah|terah|chaudah|pandrah?|solah|satrah|athaa?rah|unnees|bee?s|ikk?ees|baees|tees|pach+ee?s|chalee?s|pachaa?s|saath|sattar|assi|nabbe|adha|aadha|dedh|dhai|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty)(?!\p{L})/iu;

export type PriceKind = "retail" | "wholesale";

/** How many letters are wrong, missing, too many or changed with their neighbour; anything above the limit counts as far. */
export function apart(a: string, b: string): number {
  const rows = [Array.from({ length: b.length + 1 }, (_, at) => at)];
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      row.push(Math.min(rows[i - 1]![j]! + 1, row[j - 1]! + 1, rows[i - 1]![j - 1]! + same,
        i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? rows[i - 2]![j - 2]! + 1 : Infinity));
    }
    rows.push(row);
  }
  return rows[a.length]![b.length]!;
}
/** The word as it is typed in a hurry: "holeale", "hol sale", "reatil". Names of people and goods are further away. */
export function kindsIn(text: string): { wholesale: boolean; retail: boolean } {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  // "hol sale", but not "who sale" and "woh sale"
  const pairs = words.slice(1).flatMap((word, at) => (URDU.has(words[at]!) || ENGLISH.has(words[at]!) ? [] : [`${words[at]}${word}`]));
  const wholesale = WHOLESALE.test(text) || [...words, ...pairs].some((word) => /^[who]/.test(word) && word.length >= 6
    && (apart(word, "wholesale") <= 2 || apart(word, "holesale") <= 1 || apart(word, "holsale") <= 1));
  const retail = RETAIL.test(text) || words.some((word) => word.startsWith("r") && word !== "retain" && word.length >= 5 && apart(word, "retail") <= 1);
  return { wholesale, retail };
}
type Heard = Pick<Run, "job"> & Partial<Pick<Run, "asked">>;
/** The app asked for the stock or the thaan: then the newest message is the answer, in whatever words. */
const STOCK_ASKED = /(?<!\p{L})(?:stock|thaa?ns?|old|new|purana|puran[ei]|nay[ae]|naye|purchase rate)(?!\p{L})/iu;
const stockAnswered = ({ asked = "" }: Heard) => /[?؟]/.test(asked) && STOCK_ASKED.test(asked);

/**
 * A list of words that does not know a spelling must not stop a right card: the model looks once more, and the same call
 * after that counts. null: nothing is wrong, or it was looked at already.
 */
export const lookAgain = (run: Pick<Run, "mentions">, key: string, found: Problem | null): Problem | null =>
  (found === null || !run.mentions.once(key) ? null : { ...found, next: `${found.next} When the person did say it, in words that the app did not understand, call the tool again exactly as before.` });

/**
 * The newest word about it wins; both in one message leaves it to the model. null: nobody said it.
 * A word of an older message never turns round what the model read in the newest one: then it is asked.
 */
export function priceKind({ work }: Pick<Run, "work">, sent: PriceKind): PriceKind | null {
  for (const [back, text] of [...work].reverse().entries()) {
    const { wholesale, retail } = kindsIn(text);
    if (wholesale && retail) return sent;
    if (!wholesale && !retail) continue;
    const said = wholesale ? "wholesale" : "retail";
    return back === 0 || said === sent ? said : null;
  }
  return null;
}
const recent = ({ job }: Pick<Run, "job">) => job.slice(-4);
const saidNumber = (run: Heard, value: number) => wasCounted(run.job, value) || recent(run).some((text) => NUMBER_WORDS.test(text));

/** The stock and thaan the person chose; what was not said is left out, and the card asks when it makes a difference. */
export function choiceOf(run: Heard, sent: { which: "old" | "new" | null; rate: number | null; thaan_gaz: number | null } | null | undefined): StockChoice | null {
  if (sent === null || sent === undefined) return null;
  const word = (pattern: RegExp) => recent(run).some((text) => pattern.test(text));
  const answered = stockAnswered(run);
  const newest = run.job.at(-1) ?? "";
  const other = (which: "old" | "new") => (which === "new" ? OLD : NEW).test(newest) && !(which === "new" ? NEW : OLD).test(newest);
  const which = sent.which !== null && (word(sent.which === "new" ? NEW : OLD) || (answered && !other(sent.which))) ? sent.which : null;
  const rate = sent.rate !== null && (answered || saidNumber(run, sent.rate)) ? sent.rate : null;
  const thaan_gaz = sent.thaan_gaz !== null && (answered || (sent.thaan_gaz === 0 ? word(/khul|loose|divid|bagh?air|without|tukr|کھل|खुल/iu) : saidNumber(run, sent.thaan_gaz))) ? sent.thaan_gaz : null;
  return which === null && rate === null && thaan_gaz === null ? null : { which, rate, thaan_gaz };
}

/** "Price 300" alone can be three rates. */
export function rateNotSaid(run: Pick<Run, "job">, sent: { retail: boolean; wholesale: boolean }): Problem | null {
  const all = recent(run);
  const said = { retail: all.some((text) => kindsIn(text).retail), wholesale: all.some((text) => kindsIn(text).wholesale) };
  if (all.some((text) => BOTH.test(text))) return null;
  if (!said.retail && !said.wholesale) {
    return all.some((text) => PURCHASE.test(text))
      ? problem("wrong_tool", "This is the purchase rate, not a selling rate.", "Call prepare_purchase_rate for it.")
      : problem("rate_not_said", "Is this the purchase rate, the retail rate or the wholesale rate?", "Nobody said it, so there is no card yet and you must not choose. Ask in one short question and name all three: purchase, retail or wholesale? Keep the price that was said; when the answer names a rate for it, it belongs to that rate, also when the answer gives another price for another rate.");
  }
  if (sent.retail && !said.retail) return problem("rate_not_said", "Only the wholesale rate was said.", "Send this price as wholesale and leave retail null.");
  if (sent.wholesale && !said.wholesale) return problem("rate_not_said", "Only the retail rate was said.", "Send this price as retail and leave wholesale null.");
  return null;
}
const FINE = /^\W*(?:(?:price|rate|ka|ki|ke|wala|wali|is|to|bhi|already)\W+){0,4}(?:sahi|sahee|theek|thee?k|thik|ok|okay|right|correct|fine)(?!\p{L})/iu;
/** "Buy price hai, or retail 600 kar do": two rates in one message need two cards. The rate that has none, or null. */
export function rateLeft(text: string, made: readonly string[]): "purchase" | "selling" | null {
  const buys = PURCHASE.exec(text);
  const { retail, wholesale } = kindsIn(text);
  if (buys === null || (!retail && !wholesale)) return null;
  if (made.includes("prices") && !made.includes("buy_price")) return FINE.test(text.slice(buys.index + buys[0].length)) ? null : "purchase";
  // one number only: the other rate was just mentioned
  return made.includes("buy_price") && !made.includes("prices") && new Set(text.match(/\d[\d,.]*/g) ?? []).size > 1 ? "selling" : null;
}
export const amountSaid = saidNumber;

type Line = { qty: number; unit: string };
const SAID_THAAN = /(?:(\d+(?:\.\d+)?)|\b(ek|aik|one|do|two|teen|three|chaa?r|four|paa?nch|five|das|ten))\s*(?:thaa?n|roll)s?\b|\b(?:thaa?n|roll)s?\s+(\d+)(?!\s*(?:gaz|meter|yard|\d))/gi;
const COUNTS: Record<string, number> = { ek: 1, aik: 1, one: 1, do: 2, two: 2, teen: 3, three: 3, char: 4, chaar: 4, four: 4, panch: 5, paanch: 5, five: 5, das: 10, ten: 10 };
/** "5 thaan ka order", then six colours: the card has six, and the person hears it. Also thaans that became plain gaz on the card. */
export function thaansSaid({ work }: Pick<Run, "work">, lines: readonly Line[], note: string | null): { lost: boolean; other_count: { said: number; on_the_card: number } | null } {
  const texts = work.slice(-4);
  const spoken = texts.some((text) => /\b(?:thaa?n|roll)s?\b/i.test(text));
  if (!spoken || lines.length === 0) return { lost: false, other_count: null };
  const whole = lines.filter((line) => isThaan(line.unit));
  // one line in gaz for each colour is one piece of cloth each
  const count = whole.length > 0 ? roundQty(whole.reduce((sum, line) => sum + line.qty, 0)) : lines.length;
  const numbers = texts.flatMap((text) => [...text.matchAll(SAID_THAAN)].map((hit) => (hit[2] === undefined ? Number(hit[1] ?? hit[3]) : COUNTS[hit[2].toLowerCase()]!)));
  const said = roundQty(numbers.reduce((sum, one) => sum + one, 0));
  // "3 nahi, 2": the newest message has the number of the card, so it is the right one
  const corrected = new RegExp(`(?<![\\d.,])${String(count).replace(".", "\\.")}(?![\\d.,]*\\d)`).test(texts.at(-1) ?? "");
  const fits = corrected || numbers.length === 0 || numbers.includes(count) || said === count;
  return { lost: whole.length === 0 && !/thaa?n|roll/i.test(note ?? ""), other_count: fits ? null : { said: numbers.at(-1)!, on_the_card: count } };
}
