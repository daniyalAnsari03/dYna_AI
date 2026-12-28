import type { Inputs } from "./inputs.js";
import { wasCounted } from "./mentions.js";
import { isProblem, problem, type Problem } from "./problems.js";
import type { Run } from "./registry.js";
import type { StockChoice } from "./thaanWork.js";

/**
 * What the person really said. The model fills fields that nobody told it: wholesale for a shop, the new stock.
 * These decide about money, so the app looks into the messages itself and asks when nothing is there.
 */

const WHOLESALE = /(?<!\p{L})(?:(?:wh?|h)oo?l\p{L}{0,3}[\s-]?s[aei]{1,2}l+e?r?|thoke?)(?!\p{L})|ہول ?سیل|تھوک|होल ?से?ल|थोक/iu;
const RETAIL = /(?<!\p{L})(?:r[eiy]{1,2}t[aei]{1,2}l+e?r?|parch?oon|khud?ra|walk[- ]?in)(?!\p{L})|ریٹ[یے]?ل|پرچون|रि?ी?टेल|खुदरा/iu;
const PURCHASE = /(?<!\p{L})(?:purchase|purchas|buy(?:ing)?|cost|k[hk]?a?ree?d\p{L}*|lagat)(?!\p{L})|خرید|खरीद/iu;
const BOTH = /(?<!\p{L})(?:both|don+on?|dono)(?!\p{L})|دونوں|दोनों/iu;
const NEW = /(?<!\p{L})(?:new|latest|taza|na[iy][aeiy]{0,2}|nae|nya|nye)(?!\p{L})|نی[اے]|نئ[ےی]|न[यए]|नई/iu;
const OLD = /(?<!\p{L})(?:old|puran\p{L}{0,2}|pe?hl\p{L}{1,2}\s+wa?l\p{L}*|pichl\p{L}{1,2})(?!\p{L})|پران|پہل[اےی] وال|पुरान|पहले वाल/iu;
/** numbers that are written as words cannot be compared, so they pass */
const NUMBER_WORDS = /(?<!\p{L})(?:ek|aik|do|teen|chaa?r|paa?nch|chh?e|saat|aath|nau|das|gya?rah|ba[a]?rah|terah|chaudah|pandrah?|solah|satrah|athaa?rah|unnees|bee?s|ikk?ees|baees|tees|pach+ee?s|chalee?s|pachaa?s|saath|sattar|assi|nabbe|adha|aadha|dedh|dhai|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty)(?!\p{L})/iu;

export type PriceKind = "retail" | "wholesale";
type Heard = Pick<Run, "job" | "heard">;

/** The newest word about it wins; both in one message leaves it to the model. null: nobody said it. */
export function priceKind({ job }: Pick<Run, "job">, sent: PriceKind): PriceKind | null {
  for (const text of [...job].reverse()) {
    const [wholesale, retail] = [WHOLESALE.test(text), RETAIL.test(text)];
    if (wholesale && retail) return sent;
    if (wholesale || retail) return wholesale ? "wholesale" : "retail";
  }
  return null;
}
const recent = ({ job }: Pick<Run, "job">) => job.slice(-4);
const saidNumber = (run: Heard, value: number) => wasCounted(run.heard, value) || recent(run).some((text) => NUMBER_WORDS.test(text));

/** The stock and thaan the person chose; what was not said is left out, and the card asks when it makes a difference. */
export function choiceOf(run: Heard, sent: { which: "old" | "new" | null; rate: number | null; thaan_gaz: number | null } | null | undefined): StockChoice | null {
  if (sent === null || sent === undefined) return null;
  const word = (pattern: RegExp) => recent(run).some((text) => pattern.test(text));
  const which = sent.which !== null && word(sent.which === "new" ? NEW : OLD) ? sent.which : null;
  const rate = sent.rate !== null && saidNumber(run, sent.rate) ? sent.rate : null;
  const thaan_gaz = sent.thaan_gaz !== null && (sent.thaan_gaz === 0 ? word(/khul|loose|divid|bagh?air|without|tukr|کھل|खुल/iu) : saidNumber(run, sent.thaan_gaz)) ? sent.thaan_gaz : null;
  return which === null && rate === null && thaan_gaz === null ? null : { which, rate, thaan_gaz };
}

const ASKS = ["which_stock", "which_thaan", "too_little_here", "too_little", "no_price", "missing_price", "missing_customer"];
/**
 * Wholesale or retail is asked before every sale, order and offer, unless it was said. What else the card
 * would ask is found out at the same time, so that the person gets one question and not two.
 */
export async function withPriceKind<K extends "sale" | "order" | "quotation" | "given_sold">(run: Run, kind: K, input: Inputs[K]): Promise<Inputs[K] | Problem> {
  const said = priceKind(run, input.price_kind);
  if (said !== null) return { ...input, price_kind: said };
  const more = await run.cards.try(kind, input);
  return problem("price_kind_not_said", "Is it wholesale or retail?",
    `Nobody said it, so there is no card yet and you must not choose. Ask it in one short question: wholesale or retail?${isProblem(more) && ASKS.includes(more.problem)
      ? ` The card also needs this, so ask it in the same message: ${more.say} ${more.next}` : ""} Ask in the same message for anything else that is still missing, and for nothing that was said already.`);
}

/** "Price 300" alone can be three rates. */
export function rateNotSaid(run: Pick<Run, "job">, sent: { retail: boolean; wholesale: boolean }): Problem | null {
  const all = recent(run);
  const said = { retail: all.some((text) => RETAIL.test(text)), wholesale: all.some((text) => WHOLESALE.test(text)) };
  if (all.some((text) => BOTH.test(text))) return null;
  if (!said.retail && !said.wholesale) {
    return all.some((text) => PURCHASE.test(text))
      ? problem("wrong_tool", "This is the purchase rate, not a selling rate.", "Call prepare_buy_price for it.")
      : problem("rate_not_said", "Is this the retail rate or the wholesale rate?", "Nobody said it, so there is no card yet and you must not choose. Ask in one short question: retail, wholesale or both?");
  }
  if (sent.retail && !said.retail) return problem("rate_not_said", "Only the wholesale rate was said.", "Send this price as wholesale and leave retail null.");
  if (sent.wholesale && !said.wholesale) return problem("rate_not_said", "Only the retail rate was said.", "Send this price as retail and leave wholesale null.");
  return null;
}
export const amountSaid = saidNumber;
