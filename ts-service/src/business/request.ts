import { inFull, sameBones } from "./rules/shortWords.js";
import { z } from "zod";
import { COMMON, wasCounted } from "./mentions.js";
import { dayAsked, goodsIn, NO_DAY, noneNamed, ORDER, SALE, strangeGoods } from "./orderTalk.js";
import { onlyRate } from "./oneRate.js";
import { paperOf } from "./paper.js";
import { isProblem, problem, type Problem } from "./problems.js";
import type { Run } from "./registry.js";
import { datesOf, daysIn } from "./rules/sayDays.js";
import { shortDay } from "./rules/dates.js";
import { costPerBase } from "./rules/per.js";
import { findUnit, unitKey } from "./rules/units.js";
import { isCloth, isThaan, thaanUnit } from "./thaanWork.js";
import { ENGLISH, URDU } from "./rules/speech.js";
import { apart, kindsIn, priceKind } from "./said.js";
import type { DraftKind } from "./store.js";
import { usualOf } from "./usual.js";
import { nameSaid } from "./whose.js";

/**
 * One rule for every tool that saves: a value that only the person can decide counts when the person said it in
 * THIS request. In the owner's test the day of one customer's order came onto the card of the next customer, and
 * before that the rate and the product did. Each had got a check of its own; here is the one for all.
 *
 * A request is what was said about one customer (supplier, product) since the last card of that kind for them.
 * What the records of the shop settle (saved price, length of a thaan, the only colour) is never asked.
 */

/** A message of the person, with the cards that its answer made. */
export type Turn = { id: string; text: string; file: boolean; /** what the app answered */ reply: string; cards: readonly { kind: DraftKind; state: string; name: string | null }[] };

const TRADE: readonly DraftKind[] = ["sale", "order", "quotation", "given_sold", "given_out"];
const FAMILIES: readonly (readonly DraftKind[])[] = [TRADE, ["expense", "expenses"], ["prices", "buy_price"]];
const familyOf = (kind: DraftKind): readonly DraftKind[] => FAMILIES.find((family) => family.includes(kind)) ?? [kind];

type Key = "quantity" | "thaans" | "cost" | "customer" | "supplier" | "person" | "staff" | "goods" | "price_kind" | "day" | "payment" | "method" | "refund" | "settle" | "reason" | "amount" | "limit";
type Leave = { field: string; is: "day" | "number"; /** what stands there when nothing was said */ usual: "null" | "today" };
/** What the form of a tool says about its values. */
export type Rule = {
  about: "customer" | "supplier" | "person" | "staff" | "goods" | null; ask: readonly Key[]; leave: readonly Leave[];
  /** what the custom of the shop settles when nobody said it */
  usual: Readonly<Record<string, string>>;
};

type Field = { type?: string; pattern?: string; enum?: unknown[]; anyOf?: Field[]; properties?: Record<string, Field>; items?: Field };
const kindsOf = (field: Field): Field[] => field.anyOf ?? [field];
const empty = (field: Field) => kindsOf(field).some((one) => one.type === "null");
const isDayField = (field: Field) => kindsOf(field).some((one) => one.type === "string" && one.pattern?.includes("\\d{4}") === true);
const isNumber = (field: Field) => kindsOf(field).some((one) => one.type === "number");
/**
 * The same for every tool, read from its form: a field with the choice "not_said" is asked for, a person, goods and an
 * amount must be of this request, and what may be empty stays empty when nobody said it. A new tool gets it by itself.
 */
export function ruleOf(agents: readonly string[], input: z.ZodRawShape): Rule {
  const agent = agents[0]!;
  const who = agents.includes("sales") && agents.includes("purchase") ? "person" : agent === "purchase" ? "supplier" : "customer";
  const { properties: fields = {} } = z.toJSONSchema(z.object(input), { io: "input" }) as Field;
  const has = (name: string) => name in fields;
  const choice = (name: string) => kindsOf(fields[name] ?? {}).some((one) => one.enum?.includes("not_said"));
  const lines = kindsOf(fields.items ?? {}).find((one) => one.items !== undefined)?.items?.properties ?? {};
  const ask: Key[] = [
    ...(has("person_id") || has("person_ids") ? [who as Key] : []),
    ...(has("employee_id") ? ["staff" as const] : []),
    ...((agent === "sales" || agent === "purchase") && "product_id" in lines && !has("sale_no") && !has("purchase_no") ? ["goods" as const] : []),
    ...(agent === "purchase" && "product_id" in lines && "cost" in lines ? ["cost" as const] : []),
    ...(["price_kind", "payment", "method", "refund", "settle"] as const).filter((name) => choice(name) && usualOf(input[name]) === null),
    ...(choice("wanted") || (has("date") && empty(fields.date!)) ? ["day" as const] : []),
    ...(has("reason") && fields.reason!.enum === undefined ? ["reason" as const] : []),
    ...(has("amount") && !empty(fields.amount!) ? ["amount" as const] : []), ...(has("limit") && has("do") ? ["limit" as const] : []),
  ];
  const leave = Object.entries(fields).flatMap(([field, form]): Leave[] => {
    if (field === "date") return empty(form) ? [] : [{ field, is: "day", usual: "today" }];
    if (!empty(form) || choice("wanted") || ["paid", "paid_percent", "limit"].includes(field)) return [];
    return isDayField(form) ? [{ field, is: "day", usual: "null" }] : isNumber(form) ? [{ field, is: "number", usual: "null" }] : [];
  });
  return {
    about: has("employee_id") ? "staff" : agent === "sales" || agent === "purchase" ? who : agent === "stock" ? "goods" : null, ask, leave,
    usual: Object.fromEntries(Object.entries(input).flatMap(([name, field]) => { const value = usualOf(field); return value === null ? [] : [[name, value]]; })),
  };
}

/** The same rule, with values that the custom of the shop settles for the simple case of a tool. */
export function withUsual(rule: Rule, usual: Readonly<Record<string, string>>): Rule {
  const { date, ...rest } = usual;
  return {
    ...rule, usual: { ...rule.usual, ...rest },
    ask: rule.ask.filter((key) => !(key in rest) && !(key === "day" && date !== undefined)),
    leave: date === undefined ? rule.leave : [...rule.leave.filter(({ field }) => field !== "date"), { field: "date", is: "day", usual: "today" }],
  };
}

const WHAT: Record<Key, { words: string; ask: string }> = {
  customer: { words: "who it is for", ask: "which customer" },
  supplier: { words: "which supplier", ask: "which supplier" },
  staff: { words: "which person of the staff", ask: "which person of the staff" },
  person: { words: "which customer or supplier", ask: "which customer or supplier" },
  goods: { words: "which goods, with their colour and size", ask: "which product, and which colour when it has colours" },
  quantity: { words: "how much or how many", ask: "how much or how many" },
  thaans: { words: "how many thaans, and how long each one is", ask: "how many thaans there are and how many gaz (or metre) each one has; they may differ, and 'not in thaans' or 'not known' is a fine answer" },
  cost: { words: "the purchase rate, or that it is the same as before", ask: "at which purchase rate" },
  price_kind: { words: "wholesale or retail", ask: "wholesale or retail" },
  day: { words: "the day, or that no day is needed", ask: "for which day; no day, or today, is a fine answer" },
  payment: { words: "paid, a part, or on credit", ask: "paid, or on credit" },
  method: { words: "cash, bank or another way", ask: "in cash, or by bank or another way" },
  refund: { words: "how the value goes back", ask: "money back in cash, by bank, or off the balance" },
  settle: { words: "how the difference is settled", ask: "is the difference paid now, or does it go on the balance" },
  reason: { words: "why", ask: "why it is cancelled" },
  amount: { words: "how much money", ask: "how much" },
  limit: { words: "the limit, or that there is none", ask: "how many percent, or no limit at all" },
};
/** The field `said` of a tool; null for a tool without such values. */
export function saidField({ ask }: Rule): z.ZodType | null {
  return ask.length === 0 ? null : z.object(Object.fromEntries(ask.map((key) => [key, z.string().max(200).nullable().describe(`Their words for ${WHAT[key].words}; null when not said.`)])))
    .describe("The person's own words for the values above, copied from their messages of this request. null means not said; the app then tells you what to ask.");
}

export const saidSample = ({ ask }: Rule, words: Record<string, string>): Record<string, string | null> => Object.fromEntries(ask.map((key) => [key, words[key] ?? null]));

// ------------------------------------------------------------------ what belongs to this request

const plain = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").replace(/(.)\1+/gu, "$1");
const wordsOf = (text: string) => (text.match(/[\p{L}\p{N}]+/gu) ?? []);
const close = (a: string, b: string) => a === b || sameBones(a, b) || (Math.min(a.length, b.length) >= 5 && apart(a, b) <= (Math.min(a.length, b.length) >= 8 ? 2 : 1));
const isName = (word: string) => word.length >= 3 && !/^\d/.test(word) && !URDU.has(word) && !ENGLISH.has(word) && !COMMON.has(word);

/** "The same day", "wohi rate", "usi ka": then the earlier request is meant. */
const POINTS = /(?<!\p{L})(?:same|wo?hi|ya?hi|usi|isi|pehle (?:wal[aei]|jais[aei])|dobara|again|as before)(?!\p{L})|وہی|اسی|वही/iu;
/** "Same day jo rubina ka hai" compares; "rubina ko bhi wohi" is a job for her. */
const compares = (text: string) => POINTS.test(text) && !ORDER.test(text) && !/(?<!\p{L})(?:ko|k liye|ke liye|kay liye|for|to|bhi|also|too)(?!\p{L})/iu.test(text);
/** "us ko", "aur 5 black": still the same person. */
const SAME_PERSON = /(?<!\p{L})(?:us ?k[oaie]|is ?k[oaie]|un ?k[oaie]|in ?k[oaie]|usne|isne|him|her|his|them|same|wo?hi|usi|isi|dobara|again|aur|bhi|also)(?!\p{L})|اس ?ک|ان ?ک|उस|इस/iu;
/** "Nahi, zain ko": the name was wrong, the rest stays. */
const CORRECTS = /(?<!\p{L})(?:nahi+n?|nhi|nai|not|galat|ghalat|wrong|sorry)(?!\p{L})|نہیں|नहीं/iu;
const YES = /^\W*(?:ji+\W+)?(?:ha+n?|hn+|yes+|yep|ok(?:ay)?|theek|thee?k|thik|ji+|bilkul|sahi|kar ?d[oe]+|kr ?d[oe]+|likh d[oe]+)(?!\p{L})|^\W*(?:ہاں|جی|हाँ|हां|जी)/iu;

/** The app asked something, so the next message can be the answer to it. */
const ASKS = /[?؟]|(?<!\p{L})(?:bata(?:yen|iye|en|o| den| dein| do)|likh den|tell me|let me know)(?!\p{L})/iu;
/** The app asked for a name. */
const ASKS_WHO = /(?<!\p{L})(?:naam|name|kis ?(?:se|ne|ko|ka|ke|supplier|customer|party)|kaun|kon|who|whom|supplier|customer|party)(?!\p{L})|نام|کس|नाम|किस/iu;
/** "Us ko", "nahi, 6", "haan", "wohi": it goes on with what was before. */
const GOES_ON = /(?<!\p{L})(?:us ?k[oaie]|is ?k[oaie]|un ?k[oaie]|in ?k[oaie]|usne|isne|him|her|them)(?!\p{L})/iu;
/** Something is to be done here: a sentence that stands by itself, also right after a question of the app. */
const DOES = /(?<!\p{L})(?:nay[aie]|nayi|new|add|le ga\p{L}*|di(?:y[aei]|e)|de do|likh\p{L}*|kar ?d[oe]|kr ?d[oe]|kar(?:o|na)|jama|nikal\p{L}*|hata\p{L}*|cancel|wapas|aa?y[aei]|aa ga\p{L}*|gin\p{L}*|bana\p{L}*|paid|took|gave|bought|sold)(?!\p{L})/iu;
/**
 * Does this message go on with the one before it, when neither names whom or what it is about? It does when it answers the
 * question of the app or points back; a sentence that stands by itself begins a job of its own.
 */
function goesOn(text: string, before: Turn): boolean {
  if (YES.test(text) || CORRECTS.test(text) || POINTS.test(text) || GOES_ON.test(text)) return true;
  const { length } = wordsOf(text);
  return length <= 2 || (ASKS.test(before.reply) && (length <= 4 || !DOES.test(text)));
}

type Who = { ids: Set<string>; names: Set<string> };
const meets = (a: Who | null, b: Who | null) => a !== null && b !== null && ([...a.ids].some((id) => b.ids.has(id)) || [...a.names].some((name) => b.names.has(name)));

export type Request = {
  /** the messages that belong to it, the newest last */
  texts: readonly string[];
  /** one of them came with a photo or a file */
  file: boolean;
  who: Who | null;
  /** the id of its first message, to know what was asked in it */
  start: string;
};

/** Words before "ka" that are nobody. */
const THING = /^(?:thaa?n|than|gaz+|meter|metre|piece|carton|dozen|colou?r|rang|size|naap|rate|price|bill|order|cash|bank|udhaa?r|paisa|paise|maal|stock|retail|wholesale|half|total|sab|sale)s?$/i;
/** Whom or what one message names. */
async function namedIn(run: Run, text: string, about: Rule["about"]): Promise<Who | null> {
  if (about === null) return null;
  if (about === "goods") {
    const rows = await goodsIn(run, [text]);
    return rows.length === 0 ? null : { ids: new Set(rows.map((row) => row.style_id ?? row.id)), names: new Set(rows.map((row) => (row.style ?? row.name).toLowerCase())) };
  }
  const who: Who = { ids: new Set(), names: new Set() };
  if (about === "staff") {
    const said = wordsOf(text).map(plain);
    const { rows } = await run.shop.staff({ employee: null, from: run.today, to: run.today, today: run.today });
    for (const row of rows.filter(({ name }) => wordsOf(name).map(plain).some((part) => part.length >= 3 && said.some((word) => close(part, word))))) { who.ids.add(row.id); who.names.add(row.name.toLowerCase()); }
    return who.ids.size === 0 ? null : who;
  }
  const words = [...new Set(wordsOf(text.toLowerCase()).filter(isName))].slice(0, 12);
  await Promise.all(words.map(async (word) => {
    const rows = (await Promise.all((about === "person" ? ["customer", "supplier"] as const : [about]).map(async (kind) => (await run.shop.findPeople(kind, word, 6)).rows))).flat();
    const same = rows.filter((row) => wordsOf(row.name).some((part) => plain(part) === plain(word)));
    for (const row of same.length > 0 ? same : rows.filter((one) => wordsOf(one.name).some((part) => close(plain(part), plain(word))))) { who.ids.add(row.id); who.names.add(row.name.toLowerCase()); }
  }));
  if (who.ids.size > 0) return who;
  // a name that the shop does not know yet is somebody else all the same; the name of a product is nobody
  // it stands at the beginning: "Kashif ka ...", "aur Kashif ko ..."; later in the sentence it is a thing ("ek color ka")
  const fresh = nameSaid(wordsOf(text).slice(0, 4).join(" "));
  if (fresh === null || !isName(fresh) || THING.test(fresh) || daysIn(fresh, run.today).length > 0 || (await run.shop.findProducts(fresh, 3)).rows.some((row) => [row.style ?? row.name, ...row.nicknames].flatMap(wordsOf).some((part) => close(plain(part), plain(fresh))))) return null;
  return { ids: new Set(), names: new Set([fresh]) };
}

/** The messages about the same customer (supplier, product), back to the last card of this kind for them. */
export async function requestOf(run: Run, rule: Rule, kind: DraftKind, name: string | null = null): Promise<Request> {
  const turns = run.turns;
  // an open card is corrected: everything since the last saved card belongs to it
  if (run.corrects) return { texts: run.job, file: turns.slice(-run.job.length).some((turn) => turn.file), who: null, start: turns.at(-run.job.length)?.id ?? "" };
  const [last, first] = [turns.length - 1, Math.max(0, turns.length - 14)];
  const { about } = rule;
  const named = await Promise.all(turns.slice(first).map(({ text }) => namedIn(run, text, about)));
  const family = familyOf(kind);
  const owners: (Who | null)[] = [];
  for (const [at, who] of named.entries()) {
    const before = owners[at - 1] ?? null;
    // "the same day that Rubina has": she is only compared with, the job stays his
    if (who !== null && before !== null && !meets(who, before) && compares(turns[first + at]!.text)) { owners.push(before); named[at] = before; continue; }
    owners.push(who ?? before);
    // a corrected name takes what was said before with it, back to the last card
    if (who !== null && before !== null && !meets(who, before) && CORRECTS.test(turns[first + at]!.text)) {
      for (let one = at - 1; one >= 0 && meets(owners[one]!, before) && turns[first + one]!.cards.length === 0; one -= 1) owners[one] = who;
    }
  }
  // somebody or something new: what was said before this name came belongs to others
  const isNew = (text: string) => name !== null && wordsOf(name).some((word) => word.length >= 3 && wordsOf(text).some((said) => close(plain(said), plain(word))));
  const born = name === null ? -1 : turns.findIndex((turn, at) => at >= first && isNew(turn.text));
  if (born >= 0) {
    let from = born;
    // the name was the answer to the question "from whom?", with whatever else was missing: the job began before it
    const goesBack = (at: number) => wordsOf(turns[at]!.text).length <= 4 || (at === born ? ASKS_WHO.test(turns[at - 1]!.reply) || /(?<!\p{L})(?:naam|name)(?!\p{L})/iu.test(turns[at]!.text) : named[at - first] === null);
    while (from > first && goesBack(from) && ASKS.test(turns[from - 1]!.reply) && turns[from - 1]!.cards.length === 0) from -= 1;
    const own = turns.slice(from);
    return { texts: own.map(({ text }) => text), file: own.some(({ file }) => file), who: null, start: own[0]!.id };
  }
  const owner = owners.at(-1) ?? null;
  const mine = [last];
  let away = false;
  for (let at = last - 1; at >= first; at -= 1) {
    const turn = turns[at]!;
    const who = owners[at - first]!;
    const cards = turn.cards.filter((card) => family.includes(card.kind) && (owner === null || card.name === null || [...owner.names].some((name) => name === card.name!.toLowerCase())));
    if (cards.some((card) => card.state === "open" || card.state === "saved")) break;
    // after a No the same job goes on, until a new one is named
    if (cards.length > 0 && mine.some((one) => ORDER.test(turns[one]!.text) || SALE.test(turns[one]!.text))) break;
    if (owner === null ? who !== null : who === null ? away : !meets(who, owner)) { away = true; continue; }
    // nobody was named in either of them: only an answer, or a word that points back, holds them together
    if (named[at - first] === null && (owner === null || who === null) && !(at === mine[0]! - 1 && goesOn(turns[mine[0]!]!.text, turn))) { if (owner === null) break; away = true; continue; }
    // "Abdullah ka 5 thaan ka order hai" begins a job; what was said before it to nobody's name is another one.
    // "Abdullah ke liye" alone only answers for whom the job before it is
    if (who === null && owner !== null && (ORDER.test(turns[mine[0]!]!.text) || SALE.test(turns[mine[0]!]!.text))) break;
    mine.unshift(at);
  }
  return { texts: mine.map((at) => turns[at]!.text), file: mine.some((at) => turns[at]!.file), who: owner, start: turns[mine[0]!]!.id };
}

// ------------------------------------------------------------------ was it said?

/** The words of the model really stand in one of these messages; small differences in spelling are fine. */
export function spoken(words: string | null | undefined, texts: readonly string[]): boolean {
  if (typeof words !== "string") return false;
  const mine = wordsOf(words).map(plain).filter((word) => word !== "");
  return mine.length > 0 && texts.some((text) => {
    const there = wordsOf(text).map(plain);
    return mine.every((word) => there.some((one) => close(one, word)));
  });
}
const FULL = /(?<!\p{L})(?:cash|naqa?d|nagad|paid|pay|pais[ae]|full|poor[aei]|received|wasool|jama|bank|online|transfer|jazz ?cash|easy ?paisa|cheque|check|card)(?!\p{L})|نقد|کیش|پیسے|ادا|بینک|कैश|नकद|पैसे/iu;
/** "De diye" says it only as an answer; in "farhan ko 10 kg de diye" it is the goods that were given. */
const GAVE = /(?<!\p{L})(?:de di(?:ye|ya|e|a)|diye|mil ga\p{L}*)(?!\p{L})/iu;
const gavePaid = (text: string) => GAVE.test(text) && wordsOf(text).length <= 4;
const CREDIT = /(?<!\p{L})(?:udh?aa?r|udhar|credit|khat[ae]|baa?d (?:mein|me|mai|m)|later|unpaid|not paid|baqi|baaqi|baki|rest|dega|denge|degi|owes?)(?!\p{L})|ادھار|کھات|بعد میں|उधार|खात|बाद में/iu;
const SHARE = /\d|(?<!\p{L})(?:half|aadh\p{L}|adh\p{L}|percent|hazaa?r|sau|lakh|quarter)(?!\p{L})|آدھ|आध/iu;
const WAYS: Record<string, RegExp> = {
  cash: /(?<!\p{L})(?:cash|naqa?d|nagad|gall?[ae]y?|drawer|haath)(?!\p{L})|کیش|نقد|कैश|नकद/iu, bank: /(?<!\p{L})(?:bank|online|transfer|account|card)(?!\p{L})|بینک|बैंक/iu,
  easypaisa: /easy ?pais/iu, jazzcash: /jazz ?cash/iu, cheque: /(?<!\p{L})(?:cheque|check|chq)(?!\p{L})|چیک|चेक/iu, credit: CREDIT, money: FULL,
};
/** A mistake is reason enough, in whatever words it was said. */
const REASON = /(?<!\p{L})(?:gh?a?la?t\p{L}*|wrong\p{L}*|mistake\p{L}*|error|twice|double|duplicate|do ?ba+r|dobara|because|kyu?n ?k[eiy]|nahi (?:chahiye|liya|lia|aya|aaya)|no longer|changed)(?!\p{L})|غلط|गलत/iu;
/** "Take the day off": then no day is wanted. */
const NO_MORE = /(?<!\p{L})(?:hata\p{L}*|remove|khatam|clear|take (?:it |the \p{L}+ )?off|nikal\p{L}*)(?!\p{L})|ہٹا|हटा/iu;
/** "At the usual rate": then the rate of last time is meant. */
const AS_BEFORE = /(?<!\p{L})(?:usual|puran\p{L}{0,2}|pichl\p{L}{1,2}|pehl\p{L}{1,2}|last)\s+(?:wa?l\p{L}*\s+)?(?:rate|ret|price|bhao|bhaw)(?!\p{L})/iu;
/** What is done, not why. */
const COMMAND = /^(?:cancel\p{L}*|kans\p{L}*|hata\p{L}*|remove|delete|undo|krd[oe]|kard[oe]|ka?r|ka?ro|do|de|den|dena|dain|dijiye|please|plz|bill|sale|order|purchase|payment|number|no|wal[aei]|is|us|isk[oaei]|usk[oaei]|ye|yeh|wo|woh|ko|ka|ki|ke)$/iu;
/** Something is taken back or taken away. */
const UNDO = /(?<!\p{L})(?:cancel\p{L}*|c[ae]?nc[ei]?l\p{L}*|kans\p{L}*|hata\p{L}*|remove|delete|undo|void|rever[st]\p{L}*|nika*l(?:o|\s+(?:do|de|den|dain|dijiye))|chh?or+\p{L}*|rehne|rhne|laut\p{L}*|roll\s?back|take\s+back|galat|na\s+kr[on]|mita\p{L}*|khat[ae]?m|wapa?s|wps|return|gh?a?la?t\p{L}*|wrong\p{L}*|mistake|dobara|do\s+(?:dafa|baar|bar)|double|duplicate|nahi+n?|nhi)(?!\p{L})|کینسل|منسوخ|ہٹا|غلط|واپس|نکال|वापस|गलत|ग़लत|निकाल|कैंसल|कैंसिल|रद्द|हटा/iu;
const NO_LIMIT = /(?<!\p{L})(?:no|koi|bina|without|remove|hata\p{L}*|khatam|unlimited)(?!\p{L})/iu;
const count = (texts: readonly string[], value: number) => texts.some((text) => wasCounted([text], value)) || texts.some((text) => /[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F]|(?<!\p{L})(?:derh|dhai|sawa|paune|pone|hazaa?r|sau|lakh|half|aadh\p{L})(?!\p{L})/iu.test(text));

type Input = Record<string, unknown>;
/** The values as a tool gets them: "not said" was answered before, so it cannot arrive there. */
export type Known<T> = { [K in keyof T as K extends "payment" | "wanted" ? never : K]: K extends "date" ? NonNullable<T[K]> : Exclude<T[K], "not_said"> };
export type Settled = {
  input: Input;
  /** what the person has to be asked */
  missing: string[];
};

/**
 * Looks at the values of a tool against the words of this request. `run.work` is the request already.
 * A value without words is asked for, or it is sent back when it may simply stay empty.
 */
export async function settle(tool: string, rule: Rule, raw: Input, words: Record<string, string | null> | null, run: Run, request: Request): Promise<Settled | Problem> {
  const input = { ...raw };
  const missing: Key[] = [];
  const newest = inFull(run.said);
  // "haan" to "Aaj, cash se likh dun?" says both
  const agreed = YES.test(newest) && /[?؟]/.test(run.asked) ? [run.asked] : [];
  const texts = [...agreed, ...request.texts].map(inFull);
  const back = POINTS.test(newest);
  const all = back ? [...run.heard.map(inFull), ...texts] : texts;
  // a whole long message proves nothing about one value of it
  // an answer to the question of the app is proof enough, in whatever words
  const answers = (key: Key) => /[?؟]/.test(run.asked) && spoken(words?.[key], [newest]);
  const quoted = (key: Key) => answers(key) || (spoken(words?.[key], all) && (words![key]!.trim().split(/\s+/).length <= 8 || key === "reason" || key === "goods"));
  /** the quote holds a word of its own: more than numbers, small words, and the names that were quoted for other values */
  const tells = (key: Key) => answers(key) || (quoted(key) && wordsOf(words![key]!.toLowerCase()).some((word) => word.length >= 2 && !/^\d/.test(word) && !URDU.has(word) && !ENGLISH.has(word) && !COMMON.has(word) && !COMMAND.test(word)
    && !(["customer", "supplier", "person", "staff", "goods"] as const).some((other) => other !== key && typeof words![other] === "string" && wordsOf(words![other]!).some((one) => plain(one) === plain(word)))));
  /**
   * Words that do not fit a value the model chose itself: it looks once more, and the same value after that counts. A list
   * of words can miss a spelling, so it never changes a value and never stops the same card twice.
   */
  const doubt = (key: string, made: Problem): Problem | null => (run.mentions.once(`${tool} ${String(input.person_id ?? input.employee_id ?? input.sale_no ?? "")} ${key}`) ? made : null);
  const asks = (key: Key) => rule.ask.includes(key);
  const need = (key: Key) => { if (!missing.includes(key)) missing.push(key); };
  /** the figures of this request; a sum that is worked out from them, or stands in the records, was not taken from another job */
  const before = run.heard.map(inFull).filter((text) => !texts.includes(text));
  const borrowed = (value: number) => !count(all, value) && !run.read.has(value) && (before.some((text) => figures(text).has(value)) || !all.some((text) => /\p{N}/u.test(text) || count([text], value)));
  // the open card holds the value already
  if (run.corrects) {
    const left = Object.entries(input).filter(([, value]) => value === "not_said").map(([name]) => name).filter((name) => (name === "price_kind" ? run.kept === null : name === "wanted" ? run.dayOfCard !== null : true));
    if (left.length > 0 && run.openCard !== null) return problem("left_out", `The open card has ${left.join(", ")} already, so not_said would change it. No card was made.`, `Call the tool again with every value of the open card that the person did not change. The open card says: ${run.openCard}`);
  }
  // doubts about small values: when something is asked anyway, they can wait for the answer
  const later: (() => Problem | null)[] = [];
  for (const [name, value] of Object.entries(rule.usual)) {
    const sent = input[name];
    if (sent === null || sent === undefined || run.corrects) continue;
    if (sent === "not_said") input[name] = value;
    else if (sent !== value && !request.file && !all.some((text) => WAYS[String(sent)]?.test(text)) && !(name in WHAT && tells(name as Key))) {
      later.push(() => doubt(`${name} ${String(sent)}`, problem("nobody_said", `Nobody said ${name} ${String(sent)} for this job. No card was made.`,
        `Call the tool again with not_said there; the card then has ${value}, the custom of the shop. When the person did say it, in words that the app did not understand, call it again exactly as before.`)));
    }
  }

  // the day must be one that was named, not only a day
  const dayFits = (day: string, key: Key | null): true | "other" | "none" => {
    const named = all.flatMap((text) => daysIn(text, run.today));
    if (named.some((fits) => fits(day))) return true;
    if (named.length > 0) return "other";
    // "eid par": words that the app does not know, but the person said them
    return key !== null && quoted(key) && !kindsIn(words![key]!).wholesale && !kindsIn(words![key]!).retail && !NO_DAY.test(words![key]!) ? true : "none";
  };
  const wrongDay = (day: string) => problem("other_day", `The person named a day, but not ${shortDay(day)}. No card was made.`, `Work the day out again from their words; today is ${run.today}.${meant(all, run.today)} When their day belongs to something else, the day of this card was not said: leave it out.`);

  if (typeof input.price_kind === "string") {
    const sent = input.price_kind as "retail" | "wholesale" | "not_said";
    const now = kindsIn(newest);
    const only = agreed.map(kindsIn).find((one) => one.retail !== one.wholesale);
    const own = sent !== "not_said" && tells("price_kind");
    const read = sent === "not_said" ? now.wholesale ? "wholesale" : "retail" : sent;
    const said = run.kept !== null && !now.wholesale && !now.retail ? run.kept
      : priceKind({ work: request.texts }, read) ?? (only === undefined ? null : only.wholesale ? "wholesale" : "retail") ?? (back ? priceKind({ work: run.heard }, read) : null) ?? ((request.file && sent !== "not_said") || own ? sent : null);
    // both words in one message and no choice of the model: it is still open
    const open = said === null || (sent === "not_said" && now.wholesale && now.retail);
    // goods with one rate leave nothing to choose
    const only_one = open ? await onlyRate(run, input) : null;
    if (open && only_one === null) need("price_kind");
    else if (!open && sent !== "not_said" && sent !== said) {
      const stop = doubt(`rate ${sent}`, problem("other_rate", `The card would be ${sent}, and ${run.kept === said ? "the open card is" : "the newest words about it say"} ${said}. No card was made.`,
        `Read the messages again. Call the tool with ${said}, or with ${sent} again when the person really changed it.`));
      if (stop !== null) return stop;
    }
    input.price_kind = only_one ?? (sent === "not_said" ? said ?? "retail" : sent);
  }

  if (typeof input.payment === "string") {
    const { payment, ...rest } = input;
    const paid = rest.paid as number | null;
    const share = (rest.paid_percent ?? null) as number | null;
    const walkIn = tool === "prepare_sale" && rest.person_id === null && !newPerson(rest);
    // a cancelled order takes no money, and a bill that is only linked has its payment already
    const open = tool === "prepare_order_status" && (rest.status === "cancelled" || (rest.link_sale_no ?? null) !== null);
    const part = (paid !== null && paid > 0) || share !== null;
    const fits = payment === "part" || part ? all.some((text) => SHARE.test(text)) : payment === "on_credit" ? all.some((text) => CREDIT.test(text)) : all.some((text) => FULL.test(text) || gavePaid(text));
    const own = quoted("payment") && ![FULL, CREDIT, GAVE].some((known) => known.test(words!.payment!));
    Object.assign(input, rest);
    delete input.payment;
    if (open) Object.assign(input, { paid: 0, method: null });
    else if (payment === "part" && !part) return problem("missing_amount", "Only a part was paid, and the amount is not on the card.", "Send the amount in paid or the share in paid_percent. When the person did not say it, ask how much was paid.");
    else if (payment === "not_said" ? !walkIn : !walkIn && !run.corrects && !request.file && !fits && !own) need("payment");
    else if (payment === "on_credit" && !part) Object.assign(input, { paid: 0, method: null });
    else if (payment !== "on_credit" && !part) Object.assign(input, { paid: null, ...("method" in input ? { method: input.method ?? "cash" } : {}) });
    else if ("method" in input) input.method ??= "cash";
  }

  if (typeof input.wanted === "string") {
    // the one field of this form that holds a day
    const field = "deliver_on" in input ? "deliver_on" : "due_on";
    const { wanted } = input;
    const day = input[field] as string | null;
    delete input.wanted;
    if (wanted !== "day" || day === null) {
      if (run.corrects) {
        if (wanted !== "no_day" && run.dayOfCard !== null && run.mentions.once("day of the open card")) return problem("day_left_out", `The open card says ${run.dayOfCard}, and the new one has no day. No card was made.`, `Send that day in ${field}, or wanted no_day when the person wants no day any more.`);
      } else if (!request.file && !texts.some((text) => NO_DAY.test(text)) && !(wanted === "no_day" && texts.some((text) => NO_MORE.test(text))) && !(wanted === "no_day" && quoted("day")) && !dayAsked(run, request)) need("day");
      input[field] = null;
    } else if (!run.corrects && !request.file) {
      const fits = dayFits(day, "day");
      const stop = fits === "other" ? doubt(`day ${day}`, wrongDay(day)) : null;
      if (stop !== null) return stop;
      if (fits === "none" && !answers("day")) {
        if (!dayAsked(run, request)) { need("day"); input[field] = null; }
        else {
          const again = doubt(`day ${day}`, problem("not_said", `Nobody named ${shortDay(day)}. No card was made.`, "Call the tool again with wanted no_day. When the person did name this day, in words that the app did not understand, call it again exactly as before."));
          if (again !== null) return again;
        }
      }
    }
  } else if (asks("day") && !run.corrects) {
    const day = (input.date as string | null) ?? null;
    const fits = day === null ? dayFits(run.today, null) : dayFits(day, "day");
    const stop = day !== null && fits === "other" ? doubt(`day ${day}`, wrongDay(day)) : null;
    if (stop !== null) return stop;
    if (day === null ? fits !== true : fits === "none") need("day");
    input.date = day ?? run.today;
  } else if (asks("day")) input.date ??= run.today;

  for (const key of ["method", "refund", "settle"] as const) {
    if (!asks(key) || run.corrects) continue;
    const sent = String(input[key]);
    const known = sent !== "not_said" && (all.some((text) => WAYS[sent]?.test(text)) || (quoted(key) && !Object.values(WAYS).some((way) => way.test(words![key]!))));
    if (known || (key === "settle" && await nobodyOn(run, input))) { if (sent === "not_said") input[key] = "money"; continue; }
    need(key);
    if (sent === "not_said") input[key] = key === "settle" ? "money" : "cash";
  }

  // no day at all: the custom of the shop is today, unless a day was named
  for (const { field, usual } of rule.leave) {
    if (usual !== "today" || (input[field] ?? null) !== null) continue;
    const stop = !run.corrects && !request.file && dayFits(run.today, null) === "other"
      ? doubt("no day", problem("other_day", "The person named a day, and the card has none. No card was made.", `Work the day out from their words and send it in ${field}; today is ${run.today}.${meant(all, run.today)} When their day belongs to something else, send today.`)) : null;
    if (stop !== null) return stop;
    input[field] = run.today;
  }
  await arrived(run, request, input, all, need, answers("goods"));
  if (request.file && !run.corrects) for (const key of ["customer", "supplier"] as const) if (asks(key) && !newPerson(input) && unnamed(tool, input, all)) need(key);
  if (!run.corrects && !request.file) {
    const people = [input.person_id, input.employee_id, ...(Array.isArray(input.person_ids) ? input.person_ids : [])].filter((id): id is string => typeof id === "string");
    // another one was named: that is no question for the person, only the wrong id
    const other = request.who !== null && !back && people.length > 0 && rule.ask.some((key) => ["customer", "supplier", "person", "staff"].includes(key)) && people.every((id) => !personSaid(run, request, id, all, null));
    const stop = other ? doubt(`person ${people.join(" ")}`, problem("other_person", `This job is about ${[...request.who!.names].slice(0, 3).join(", ")}, and the card would be for somebody else. No card was made.`, "Look that name up and call the tool again with the id of that person. When the name fits nobody, say so and ask who is meant. When the person did mean this one, call it again exactly as before.")) : null;
    if (stop !== null) return stop;
    for (const key of ["customer", "supplier", "person", "staff"] as const) if (asks(key) && !other && (people.some((id) => !personSaid(run, request, id, all, quoted(key) ? words![key]! : null)) || unnamed(tool, input, all))) need(key);
    if (asks("goods") && Array.isArray(input.items) && (await strangeGoods(run, (input.items as { product_id?: string | null }[]).map((item) => item.product_id), words?.goods ?? null, request.texts)).length > 0 && !answers("goods")) need("goods");
    if (rule.about === "goods" && !back && request.who !== null) {
      // another product was named: only the wrong id, nothing to ask
      const ids = [input.product_id, ...(Array.isArray(input.items) ? (input.items as { product_id?: unknown }[]).map((item) => item.product_id) : [])];
      const goods = ids.filter((id): id is string => typeof id === "string");
      // "dettol ab nahi rakhenge" after a word about Panadol: the goods of the newest message count, when it names some
      const newestOnly = goods.length > 0 && (await goodsIn(run, [newest])).length > 0;
      const wrong = await noneNamed(run, goods, newestOnly ? [newest] : all, request.who.ids) ? doubt(`goods ${goods.join(" ")}`, problem("other_goods", `This job is about ${[...request.who.names].slice(0, 3).join(", ")}, and the card would change something else. No card was made.`, "Look that name up and call the tool again with its id. When the person means these goods by another word, call it again exactly as before.")) : null;
      if (wrong !== null) return wrong;
    }
    if (asks("amount") && typeof input.amount === "number" && borrowed(input.amount) && !answers("amount")) need("amount");
    // the rate that the records hold is the one of last time; what was paid now only the person knows
    if (asks("cost") && Array.isArray(input.items)) {
      type Line = { product_id?: string | null; cost?: number | null };
      const lines = input.items as Line[];
      const saved = await run.shop.products([...new Set(lines.flatMap((line) => line.product_id ?? []))]);
      const same = all.some((text) => POINTS.test(text) || AS_BEFORE.test(text)) || answers("cost");
      const open = (line: Line) => line.cost === null || line.cost === undefined || (!same && !count(all, line.cost) && saved.some((row) => row.id === line.product_id && row.cost === line.cost));
      if (lines.some(open)) need("cost");
      // only to see what else the card would need; no card is made without the rate
      input.items = lines.map((line) => ({ ...line, cost: line.cost ?? 1 }));
    }
    // "ghalat ho gaya" about another job is no reason for bill 3: what counts begins where this paper is named
    const paper = input.sale_no ?? input.order_no ?? input.purchase_no;
    const from = typeof paper !== "number" ? -1 : request.texts.findIndex((text) => new RegExp(`(?:bill|sale|order|purchase|invoice|quotation|number|no|#)\\W{0,3}${paper}(?!\\d)`, "iu").test(text));
    const why = from < 0 ? request.texts : request.texts.slice(from);
    // "cancel" says what is done, not why, also right after a question about something else
    const command = typeof words?.reason === "string" && wordsOf(words.reason).every((word) => COMMAND.test(word) || /^\d+$/.test(word));
    if (asks("reason") && (command || !tells("reason")) && ![...agreed, ...why].some((text) => REASON.test(text) || CORRECTS.test(text)) && why.join(" ").split(/\s+/).length <= 6 && !run.hints.wasAsked(`reason ${request.start}`)) need("reason");
    // "wo order aaj nikal diya" once brought a card that cancels the sale of somebody else
    if (/^prepare_\w+_cancel$/.test(tool) && !all.some((text) => UNDO.test(text))) {
      const stop = doubt("nobody cancels", problem("not_asked", "The message does not say that something is cancelled or wrong. No card was made.", "Read it once more and take the tool for what it does say: goods of an order that left are prepare_order_status. Only when the person really wants this record cancelled, call it again exactly as before."));
      if (stop !== null) return stop;
    }
    if (asks("limit") && input.do === "limit" && (input.limit === null ? !texts.some((text) => NO_LIMIT.test(text)) : !count(all, input.limit as number)) && !answers("limit")) need("limit");
    const nobody: { field: string; value: string }[] = [];
    for (const { field, is, usual } of rule.leave) {
      const value = input[field];
      if (value === null || value === undefined || value === 0 || (usual === "today" && value === run.today)) continue;
      const fits = is === "day" ? dayFits(value as string, null) : !borrowed(value as number);
      if (fits === true) continue;
      if (usual === "today") {
        later.push(() => doubt(`${field} ${String(value)}`, fits === "other" ? wrongDay(value as string) : problem("nobody_said", `Nobody named ${shortDay(value as string)} for this job. No card was made.`,
          `Call the tool again with today, ${run.today}. When the person did name this day, in words that the app did not understand, call it again exactly as before.`)));
        continue;
      }
      // something has to be asked anyway: then the value is only left out
      if (missing.length > 0) { input[field] = null; continue; }
      nobody.push({ field, value: is === "day" ? shortDay(value as string) : String(value) });
    }
    const extra = nobody.length > 0 ? doubt(`more ${nobody.map(({ field, value }) => `${field} ${value}`).join(" ")}`, problem("not_said", `Nobody said this in this request: ${nobody.map(({ field, value }) => `${field} ${value}`).join(", ")}. No card was made.`,
      "Call the tool again with null there, or with the value that the person did name. It is no reason to ask. When the person did say it, in words that the app did not understand, call it again exactly as before.")) : null;
    if (extra !== null) return extra;
  }
  // what stands only for the question never comes onto a card: no card is made while something is missing
  if (missing.length > 0 && "new_name" in input && unnamed(tool, input, all) && !newPerson(input)) input.new_name = NOBODY;
  if (run.corrects) {
    const lost = (Array.isArray(input.items) ? input.items as ArrivedLine[] : []).some((line) => "no_thaans" in line && !line.thaans?.length && line.no_thaans !== true && !isThaan(line.unit ?? ""));
    if (lost && run.openCard?.includes("Thaans of ") && run.mentions.once("thaans of the open card")) return problem("left_out", "The open card has thaans, and the new one has none. No card was made.", `Call the tool again with the thaans of the open card, or with no_thaans true when the person does not want them. The open card says: ${run.openCard}`);
  }
  if (!run.corrects) {
    const unit = await otherUnit(run, input);
    if (unit !== null) return unit;
  }
  if (missing.length === 0) for (const one of later) {
    const stop = one();
    if (stop !== null) return stop;
  }
  if (!run.corrects && !request.file && missing.length === 0) {
    // a figure of an earlier job, somewhere in the lines: it was said, but not for this one
    const strange = [...new Set(moneyIn(input))].filter((value) => value >= 10 && !run.read.has(value) && !count(all, value) && before.some((text) => figures(text).has(value)));
    const stop = strange.length > 0 ? doubt(`money ${strange.join(" ")}`, problem("not_said", `${strange.join(", ")} was said for an earlier job, not for this one. No card was made.`,
      "Leave it empty when the field may be empty, or take what the person said for this job. When it is needed and was not said, ask for it in one short question together with everything else that is missing. When it is said for this job as well, call it again exactly as before.")) : null;
    if (stop !== null) return stop;
  }
  // sold or ordered: the tool does not prove it. After the question the answer decides
  const paper = run.corrects || request.file || missing.length === 0 || run.hints.asksBefore(`paper ${request.start}`) || (tool === "prepare_sale" && input.person_id === null && !newPerson(input)) ? null
    : paperOf(tool, run, all, missing, { paid: (text) => FULL.test(text) || CREDIT.test(text) });
  if (isProblem(paper)) {
    const stop = doubt("early", paper);
    if (stop !== null) return stop;
  } else if (paper !== null) run.hints.wasAsked(`paper ${request.start}`);
  if (missing.includes("day") || (!isProblem(paper) && paper?.holds.includes("day") === true)) run.hints.wasAsked(dayAskedKey(request));
  const held = isProblem(paper) ? null : paper;
  // asked in the order in which people say it: who, what, which rate, for when, the money
  return { input, missing: (Object.keys(WHAT) as Key[]).filter((key) => missing.includes(key) && held?.holds.includes(key) !== true).map((key) => WHAT[key].ask).concat(held === null ? [] : [held.ask]) };
}
const MONEY = new Set(["price", "cost", "retail", "wholesale", "discount", "counted", "salary", "rate"]);
/** The prices and costs of a card, also those in its lines. */
function moneyIn(value: unknown, key = ""): number[] {
  if (typeof value === "number") return MONEY.has(key) ? [value] : [];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([name, part]) => moneyIn(part, Array.isArray(value) ? key : name));
}
export const figures = (text: string) => new Set((text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((part) => Number(part.replaceAll(",", ""))));
export const dayAskedKey = (request: Pick<Request, "start">) => `order day ${request.start}`;

const meant = (texts: readonly string[], today: string): string => {
  const days = datesOf(texts, today);
  return days.length === 0 ? "" : ` Their words mean ${days.map((day) => `${day} (${shortDay(day)})`).join(" or ")}.`;
};
/** Is this customer or supplier the one of the request? */
function personSaid(run: Run, { who, texts }: Request, id: string, all: readonly string[], words: string | null): boolean {
  if (who?.ids.has(id)) return true;
  const name = (run.named.get(id) ?? "").replace(/\s*\((?:customer|supplier)\)$/, "");
  const parts = wordsOf(name).map(plain).filter((part) => part.length >= 3);
  const near = (text: string) => wordsOf(text).map(plain).some((word) => parts.some((part) => close(part, word) || (Math.min(part.length, word.length) >= 4 && apart(part, word) <= 1)));
  if (all.some(near)) return true;
  // another name of the shop stands there
  if (who !== null && who.ids.size > 0) return false;
  if (texts.some((text) => SAME_PERSON.test(text)) || (words !== null && wordsOf(words).some((word) => !/^\d/.test(word) && !URDU.has(word.toLowerCase()) && !ENGLISH.has(word.toLowerCase()) && !COMMON.has(word.toLowerCase())))) return true;
  // a phone number names somebody too, and Urdu script cannot be compared with Latin letters
  return texts.some((text) => /\d{7,}|[\u0600-\u06FF\u0900-\u097F]{3}/.test(text));
}
/**
 * "6 cartons at 5250 each": each carton or each piece? The saved rate knows. When the amount is far from it for the unit
 * that was sent and close to it for another unit of the product, the model reads the message once more. A rate that is
 * really so different passes the second time, and the card shows it.
 */
async function otherUnit(run: Run, input: Input): Promise<Problem | null> {
  type Line = { product_id?: string | null; unit?: string | null; price?: number | null; price_per?: string | null; cost?: number | null; cost_per?: string | null };
  const lines = [input as Line, ...(Array.isArray(input.items) ? input.items as Line[] : [])].filter((line) => typeof line.product_id === "string" && typeof line.unit === "string" && (typeof line.price === "number" || typeof line.cost === "number"));
  if (lines.length === 0) return null;
  const goods = await run.shop.products([...new Set(lines.map((line) => line.product_id!))]);
  for (const line of lines) {
    const product = goods.find((row) => row.id === line.product_id);
    const holds = product === undefined ? undefined : findUnit(product, line.unit!)?.contains;
    if (product === undefined || holds === undefined) continue;
    const [field, amount, per, saved] = typeof line.cost === "number" ? ["cost_per", line.cost, line.cost_per ?? null, [product.cost]] as const : ["price_per", line.price!, line.price_per ?? null, [product.retail, product.wholesale]] as const;
    const known = ([...saved] as (number | null | undefined)[]).filter((rate): rate is number => typeof rate === "number" && rate > 0);
    const sent = per !== null && findUnit(product, per) === null ? null : costPerBase(amount, per, holds, holds, product);
    if (known.length === 0 || sent === null || amount <= 0 || known.some((rate) => sent >= rate * 0.5 && sent <= rate * 2)) continue;
    const fit = [{ name: product.base_unit, contains: 1 }, ...product.units].find((unit) => known.some((rate) => amount / unit.contains >= rate * 0.7 && amount / unit.contains <= rate * 1.4));
    if (fit === undefined || !run.hints.once(`unit ${line.product_id} ${amount}`)) continue;
    return problem("which_unit", `${product.name}: ${amount} for one ${per ?? line.unit} is far from the saved rate (${known.join(" or ")} for one ${product.base_unit}); ${amount} for one ${fit.name} is close to it. No card was made.`,
      `When the person did not name the unit of the price themselves, call the tool again with ${field} ${JSON.stringify(fit.name)}. When they named it, call it again exactly as before. It is no reason to ask.`);
  }
  return null;
}

/** Stands for a name, or for goods, that nobody said yet; only to see what else is missing. */
const NOBODY = "—";
const newPerson = (input: Input): boolean => typeof input.new_name === "string" && input.new_name.trim() !== "" && input.new_name !== NOBODY;
/** Nobody is on the card: neither somebody of the shop nor a new name that the person really said. A sale and an offer may be without a name. */
function unnamed(tool: string, input: Input, all: readonly string[]): boolean {
  if (tool === "prepare_goods_given" || !("new_name" in input) || (input.person_id ?? null) !== null) return false;
  if (!newPerson(input)) return tool !== "prepare_sale" && tool !== "prepare_quotation";
  const parts = wordsOf(input.new_name as string).map(plain).filter((part) => part.length >= 2);
  return !all.some((text) => /[\u0600-\u06FF\u0900-\u097F]{2}/.test(text) || wordsOf(text).map(plain).some((word) => parts.some((part) => close(part, word))));
}

type ArrivedLine = {
  product_id?: string | null; new_product?: { name: string } | null; qty?: number | null; unit?: string;
  thaans?: { count: number | null; length: number | null }[] | null; no_thaans?: boolean | null;
};
/** "Khula hai", "no thaans", "pata nahi": the goods lie in no thaan, or nobody knows it. */
const NO_THAANS = /(?<!\p{L})(?:khul[aei]\p{L}*|loose|(?:no|without|bina|not in|bagh?air)\s+(?:\p{L}+\s+)?(?:tha+n\p{L}*|than|rolls?)|(?:tha+n\p{L}*|than|rolls?)\s+(?:\p{L}+\s+)?(?:nahi+n?|nhi|nai|not|unknown|chh?or\p{L}*|rehne)|(?:nahi+n?|nhi)\s+(?:pata|pta|ma?a?lu+m)|(?:pata|pta|ma?a?lu+m)\s+(?:nahi+n?|nhi|nai)|don'?t know|not known|no idea)(?!\p{L})|تھان نہیں|معلوم نہیں|पता नहीं/iu;
const ABOUT_THAANS = /(?<!\p{L})(?:tha+n\p{L}*|than|rolls?)(?!\p{L})|تھان|थान/iu;
/**
 * Goods that come in: which ones, how much, and for cloth how it lies in thaans. Only the tools that bring goods in have
 * these fields, so every other tool stays as it is. What follows from the rest is worked out and never asked.
 */
async function arrived(run: Run, request: Request, input: Input, all: readonly string[], need: (key: Key) => void, answered: boolean): Promise<void> {
  const lines = (Array.isArray(input.items) ? input.items : []) as ArrivedLine[];
  if (!lines.some((line) => "no_thaans" in line)) return;
  const saved = await run.shop.products([...new Set(lines.flatMap((line) => line.product_id ?? []))]);
  // on a paper, and on a card that is only corrected, nothing has to be said in words
  const free = request.file || run.corrects;
  const numbers = free || all.some((text) => /\p{N}/u.test(text));
  input.items = lines.map((sent) => {
    const line = { ...sent }, unit = line.unit ?? "";
    if ((line.product_id ?? null) === null && (line.new_product ?? null) === null) {
      if (!answered) need("goods");
      line.new_product = { category: null, retail: null, wholesale: null, name: NOBODY } as ArrivedLine["new_product"];
    }
    let rolls = line.thaans?.length ? line.thaans : null;
    // a length or a number that nobody said is a guess
    if (!free && rolls !== null && !rolls.every(({ count: many, length }) => [many, length].some((value) => value !== null && count(all, value)))) rolls = null;
    if ((line.qty ?? null) === null && rolls !== null && rolls.every((one) => one.count !== null && (isThaan(unit) || one.length !== null))) {
      line.qty = rolls.reduce((sum, one) => sum + one.count! * (isThaan(unit) ? 1 : one.length!), 0);
    }
    const unknown = (line.qty ?? null) === null || (!numbers && !count(all, line.qty!));
    if (unknown) need("quantity");
    const product = saved.find((row) => row.id === line.product_id);
    const kept = product ?? { base_unit: unitKey(unit), units: [] };
    // "4 thaan" of goods whose thaan has a known length says it already
    const settled = isThaan(unit) && thaanUnit(kept) !== null;
    const none = line.no_thaans === true && (NO_THAANS.test(all.join(" \n ")) || ABOUT_THAANS.test(run.asked) || run.hints.asksBefore(`thaans ${request.start}`));
    if (!run.corrects && isCloth(kept) && rolls === null && !settled && !none) { need("thaans"); run.hints.wasAsked(`thaans ${request.start}`); }
    // without the quantity nothing can be compared yet
    return { ...line, qty: line.qty ?? 1, thaans: unknown ? null : rolls, no_thaans: none || (run.corrects && line.no_thaans === true) || (rolls !== null && line.no_thaans === true) };
  });
}

/** What is settled for this job already, so that nobody asks for it again. */
export async function clearIn(run: Run, input: Input): Promise<Clear> {
  const person = typeof input.person_id === "string" ? run.named.get(input.person_id) ?? null : newPerson(input) ? input.new_name as string : null;
  const lines = (Array.isArray(input.items) ? input.items : Array.isArray(input.back) ? input.back : []) as { product_id?: string | null; new_product?: { name: string } | null; qty?: number; unit?: string }[];
  const ids = [...new Set(lines.map((line) => line.product_id).filter((id): id is string => typeof id === "string"))];
  const names = ids.length === 0 ? [] : await run.shop.products(ids);
  const goods = lines.flatMap((line) => { const row = names.find((one) => one.id === line.product_id); return row === undefined ? (line.new_product == null || line.new_product.name === NOBODY ? [] : [`${line.qty} ${line.unit} ${line.new_product.name}`]) : [[line.qty, line.unit, row.name].filter((part) => part !== undefined && part !== null).join(" ")]; });
  const ofBill = typeof input.sale_no === "number" ? await onlyBill(run, input.sale_no, ids) : null;
  return { person: person ?? ofBill?.person ?? null, bill: ofBill?.no ?? null, goods, fresh: await freshIn(run, input, lines) };
}
/** Who and what is new in the shop with this card: said at once, and not only when the card comes. */
async function freshIn(run: Run, input: Input, lines: readonly { new_product?: { name: string } | null }[]): Promise<string[]> {
  const kind = lines.some((line) => "new_product" in line) ? "supplier" : "customer";
  const name = newPerson(input) ? (input.new_name as string).trim() : null;
  const there = name !== null && (await run.shop.findPeople(kind, name, 5)).rows.some((row) => row.name.toLowerCase() === name.toLowerCase());
  return [...(name === null || there ? [] : [`the ${kind} ${name}`]), ...new Set(lines.flatMap((line) => (line.new_product == null || line.new_product.name === NOBODY ? [] : [`the product ${line.new_product.name}`])))];
}
/** The bill is found when its number was said, or when it is the only one of this customer with these goods. Of several, the person chooses. */
async function onlyBill(run: Run, no: number, ids: readonly string[]): Promise<{ no: number; person: string | null } | null> {
  const sale = await run.shop.sale(no).catch(() => null);
  if (sale === null) return null;
  const found = { no, person: sale.person?.name ?? null };
  if (figures(run.said).has(no)) return found;
  if (sale.person === null || ids.length === 0) return null;
  const { rows } = await run.shop.sales({ from: "2000-01-01", to: run.today, person: sale.person.id, state: "all", limit: 30, offset: 0 });
  const bills = rows.filter((row) => row.kind === "sale" && !row.cancelled && row.no !== no);
  if (bills.length > 12) return null;
  const others = await Promise.all(bills.map((row) => run.shop.sale(row.no).catch(() => null)));
  return others.some((one) => one === null || ids.every((id) => one.items.some((item) => item.product_id === id))) ? null : found;
}
export type Clear = { person: string | null; bill: number | null; goods: string[]; /** who and what the shop does not have yet */ fresh?: string[]; /** what a price offer settles */ offer?: string };
const ASKS_BILL = /(?<!\p{L})(?:kis|kaun ?s[aei]|konsa|kon ?s[aei]|which|what)\s+(?:\p{L}+\s+)?(?:bill|sale|purchase)(?!\p{L})|(?<!\p{L})(?:bill|sale)\s*(?:ka |ki )?(?:number|no\.?|num)(?!\p{L})[^.!]*[?؟]/iu;
/** The answer asks for the bill although it is found: the shopkeeper would have to look for a number that the app has. */
export const asksKnownBill = (answer: string, clear: Clear | null): boolean => clear !== null && clear.bill !== null && ASKS_BILL.test(answer);

/** A bill without a name has no balance to put a difference on. */
async function nobodyOn(run: Run, input: Input): Promise<boolean> {
  const sale = await run.shop.sale(input.sale_no as number).catch(() => null);
  return sale === null || (sale as { person?: unknown }).person === null;
}

export const notSaid = (missing: readonly string[], more: Problem | null, clear: Clear | null = null, short: string | null = null): Problem => problem("not_said", `The person did not say in this request: ${missing.join("; ")}. No card was made, and you must not choose.`,
  `Ask for ${missing.length === 1 ? "exactly this" : "all of these together"} in ONE short question, in their language, and for nothing that was said already.${clear === null || (clear.person === null && clear.bill === null && clear.goods.length === 0 && clear.offer === undefined) ? "" : ` Settled, so never ask for it: ${[clear.bill === null ? null : `bill ${clear.bill}`, clear.person, clear.goods.join(", ") || null, clear.offer ?? null].filter((part) => part !== null).join("; ")}.`}${clear?.fresh?.length ? ` New in the shop: ${clear.fresh.join(" and ")}. Say so in a few words of the same message; it is added with the same card and needs no card of its own.` : ""}${more === null || more.problem === "same" ? "" : ` The card also needs this, so put it into the same question: ${more.say} ${more.next}`}${short === null ? "" : ` The stock is not enough: ${short} Say how much is there and free in one short line before the question; it is no reason to stop.`} When the person did say it in this request, in words that the app did not understand, copy these words into said and call the tool once more.`);
