import { COMMON } from "./mentions.js";
import { problem, type Problem } from "./problems.js";
import type { Run } from "./registry.js";
import { BUYING, sees, STAFF } from "./rules/sees.js";
import { bones, namesLike } from "./rules/shortWords.js";
import { ENGLISH, URDU } from "./rules/speech.js";
import type { Role } from "./rules/roles.js";
import type { Customer } from "./store.js";

/** Names of the records are found as people type them, also without their vowels; one search for every tool. */

/** At most so many names are read for it. */
const PAGE = 200, PAGES = 5;
async function everyName<T>(page: (offset: number) => Promise<{ total: number; rows: T[] }>): Promise<T[]> {
  const first = await page(0), more = Math.min(PAGES, Math.ceil(first.total / PAGE)) - 1;
  return [first, ...await Promise.all(Array.from({ length: Math.max(0, more) }, (_, at) => page((at + 1) * PAGE)))].flatMap(({ rows }) => rows);
}
/** The products whose names have the consonants of these words. They come from the search itself, under their full name. */
export async function goodsLike(run: Run, query: string, limit: number) {
  const all = await everyName((offset) => run.shop.listProducts({ filter: "all", category: null, query: null, limit: PAGE, offset })).catch(() => []);
  const names = namesLike(query, all.map((row) => ({ name: row.name, others: row.nicknames, style: row.style })));
  const wanted = [...new Set(names.map((row) => row.style ?? row.name))].slice(0, limit);
  const found = await Promise.all(wanted.map((name) => run.shop.findProducts(name, 1)));
  return found.flatMap(({ rows }) => rows).filter((row, at, list) => list.findIndex((other) => other.id === row.id) === at);
}
async function peopleLike(run: Run, kind: "customer" | "supplier", query: string) {
  const list = kind === "customer" ? run.shop.customers : run.shop.suppliers;
  const names = namesLike(query, (await everyName((offset) => list(null, false, PAGE, offset)).catch(() => [])).map((row) => ({ name: row.name, others: [] })));
  const found = await Promise.all([...new Set(names.map(({ name }) => name))].slice(0, 5).map((name) => run.shop.findPeople(kind, name, 5)));
  return found.flatMap(({ rows }) => rows).filter((row, at, all) => row.match >= 0.99 && all.findIndex((other) => other.id === row.id) === at).slice(0, 5);
}
/** One search for a person everywhere: the search of the database, and the names without vowels when that has nobody clear. */
export async function peopleNamed(run: Run, kind: "customer" | "supplier", query: string) {
  // "M" is a size and no name; one letter would fit half of the list
  if ((query.match(/[\p{L}\p{N}]/gu) ?? []).length < 2) return { rows: [] };
  const found = await run.shop.findPeople(kind, query, 5);
  if (found.rows.some((row) => row.match >= 0.8)) return found;
  const like = await peopleLike(run, kind, query);
  return like.length > 0 ? { rows: like } : found;
}

/** Everybody who is clearly called like this, customers and, where the role sees them, suppliers. */
export async function peopleCalled(run: Run, query: string): Promise<{ is: "customer" | "supplier"; row: Customer }[]> {
  const kinds = ["customer", ...(sees(run.mine, ...BUYING) ? ["supplier" as const] : [])] as ("customer" | "supplier")[];
  const lists = await Promise.all(kinds.map(async (is) => (await peopleNamed(run, is, query)).rows.filter((row) => row.match >= 0.8).map((row) => ({ is, row }))));
  return lists.flat();
}

/** Every known person of the shop once for a message: customers, suppliers where the role sees them, and staff. */
type Somebody = { id: string; name: string; is: string; own: string[]; all: string[] };
const lists = new WeakMap<Run, Promise<Somebody[]>>();
const tokens = (text: string) => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
function everybody(run: Run): Promise<Somebody[]> {
  let made = lists.get(run);
  if (made === undefined) {
    const buys = sees(run.mine, ...BUYING);
    made = Promise.all([
      everyName((offset) => run.shop.customers(null, false, PAGE, offset)).catch(() => []), buys ? everyName((offset) => run.shop.suppliers(null, false, PAGE, offset)).catch(() => []) : [],
      sees(run.mine, ...STAFF) ? run.shop.staff({ employee: null, from: run.today, to: run.today, today: run.today }).then(({ rows }) => rows).catch(() => []) : [],
    ]).then(([customers, suppliers, staff]) => [...customers.map((row) => ({ ...row, is: "customer" })), ...suppliers.map((row) => ({ ...row, is: "supplier" })), ...staff.map((row) => ({ id: row.id, name: row.name, is: "staff" }))].map(({ id, name, is }) => {
      const words = tokens(name), own = words.filter((word) => !COMMON.has(word));
      return { id, name, is, own: own.length === 0 ? words : own, all: words };
    }));
    lists.set(run, made);
  }
  return made;
}
/** Who is named in this piece of the message, in any order of words. A longer fit wins: "Sadiq Cloth" is that shop and no other Sadiq. */
function namedIn(piece: string, people: readonly Somebody[]): Somebody[] {
  const all = tokens(piece), names = all.filter((word) => !URDU.has(word) && !ENGLISH.has(word));
  // spelled like the name, or its consonants when there are at least three: "ali" and "bilal" have too few to go by
  const stands = (part: string, words: readonly string[]) => words.some((word) => word === part || (bones(part).length >= 3 && bones(part) === bones(word)));
  const fits = people.map((one) => ({ one, own: one.own.filter((part) => part.length >= 3 && stands(part, names)), all: one.all.filter((part) => stands(part, all)).length })).filter(({ own }) => own.length > 0);
  // of the people who share the word that was typed, those with the most words of the name
  return fits.filter((fit) => !fits.some((other) => other.all > fit.all && other.own.some((part) => fit.own.includes(part)))).map(({ one }) => one);
}

/** The goods of the shop by id, read once for a message: a size or colour by its full name, "Khaddar, Maroon". */
const shelves = new WeakMap<Run, Map<string, string>>(), reading = new WeakMap<Run, Promise<void>>();
function readGoods(run: Run): Promise<void> {
  let made = reading.get(run);
  if (made === undefined) {
    made = everyName((offset) => run.shop.listProducts({ filter: "all", category: null, query: null, limit: PAGE, offset })).catch(() => []).then((rows) => { shelves.set(run, new Map(rows.map((row) => [row.id, row.name]))); });
    reading.set(run, made);
  }
  return made;
}
const goodsName = (run: Run, id: unknown): string => shelves.get(run)?.get(String(id)) ?? (run.named.get(String(id)) ?? "").replace(/ \((?:style_id|customer|supplier|staff).*$/, "");

/** What a card writes down of a message: how much, and of what. */
function marksOf(run: Run, input: Record<string, unknown>): { numbers: number[]; goods: string[] } {
  const items = Array.isArray(input.items) ? (input.items as Record<string, unknown>[]) : [];
  return {
    numbers: [input.amount, ...items.map((item) => item.qty)].filter((value): value is number => typeof value === "number"),
    goods: items.flatMap((item) => tokens(goodsName(run, item.product_id ?? item.style_id))).map(bones).filter((part) => part.length >= 3),
  };
}
/** A message with several jobs falls into pieces, one for each. */
const pieces = (text: string) => text.split(/[,;\n،]|(?<![\p{L}])(?:or|aur|and|phir|then|اور|और)(?![\p{L}])/iu).filter((piece) => piece.trim() !== "");

/**
 * "sdiq clth ko 10 gaz lace, or nadia ne 1400 dia": the lace once stood on a card for Nadia. The app finds the piece of
 * the message that holds the goods or the amount of the card and looks who is named in it, before or after the goods.
 * When it is somebody else, the AI looks once more with both names in front of it; the same call after that counts.
 */
export async function otherPiece(run: Run, tool: string, input: unknown): Promise<Problem | null> {
  if (!tool.startsWith("prepare_")) return null;
  const given = input as Record<string, unknown>, id = given.person_id ?? given.employee_id;
  if (typeof id !== "string" && !(tool === "prepare_sale" && given.person_id === null && (given.new_name ?? null) === null)) return null;
  const { numbers, goods } = marksOf(run, given);
  const all = pieces(run.said);
  if (numbers.length + goods.length === 0) return null;
  const fit = all.map((piece) => {
    const digits = new Set((piece.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((part) => Number(part.replaceAll(",", "")))), words = new Set(tokens(piece).map(bones));
    return { piece, hits: numbers.filter((value) => digits.has(value)).length + new Set(goods.filter((part) => words.has(part))).size };
  });
  const most = Math.max(...fit.map(({ hits }) => hits)), own = fit.filter(({ hits }) => hits === most && hits > 0);
  // the figures stand nowhere, or in two pieces: nothing is certain
  if (own.length !== 1) return null;
  // the seller or a login in the same piece says nothing about whose card it is
  const people = (await everybody(run)).filter((one) => (given.employee_id === undefined ? one.is === "customer" || one.is === "supplier" : one.is === "staff")), meant = namedIn(own[0]!.piece, people);
  if (meant.length === 0 || meant.some((one) => one.id === id) || !run.mentions.once(`piece ${tool} ${String(id)}`)) return null;
  // the check of request.ts asks the same: a card is not sent back twice for its person
  run.mentions.once(`${tool} ${String(id ?? "")} person ${String(id)}`);
  const card = people.find((one) => one.id === id)?.name ?? "nobody";
  return problem("other_person", `This job is about ${meant.map(({ name }) => name).join(" or ")}, and the card would be for ${card}. No card was made.`,
    `The part is ${JSON.stringify(own[0]!.piece.trim())}. Named there: ${meant.map((one) => `${JSON.stringify(one.name)} (${one.is}) ${one.id}`).join("; ")}. Read the message once more. Call the tool again with the right person; when it really is ${card}, send the same call again; when two people fit, ask in one short question.`);
}

const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/**
 * An id that nobody in the shop has was copied wrongly. The answer of a tool would be empty then, and the person would hear
 * that there is no bill or no such customer. So it goes back with the right ids of the people of this talk.
 */
export async function strangeId(run: Run, input: unknown): Promise<Problem | null> {
  const given = input as { person_id?: unknown; employee_id?: unknown; person_ids?: unknown };
  const staff = typeof given.employee_id === "string";
  const ids = [given.person_id, given.employee_id, ...(Array.isArray(given.person_ids) ? given.person_ids : [])].filter((id): id is string => typeof id === "string" && ID.test(id));
  const strange = ids.filter((id) => !run.named.has(id));
  if (strange.length === 0) return null;
  const people = await everybody(run);
  // a very long list was not read to its end, and a role does not see every list
  if (people.length >= PAGE * PAGES || (staff ? !sees(run.mine, ...STAFF) : !sees(run.mine, ...BUYING))) return null;
  // sent once more just the same it goes on to the records, which know no id of another shop either
  if (strange.every((id) => people.some((one) => one.id === id)) || !run.mentions.once(`strange id ${strange.join()}`)) return null;
  const wanted = people.filter((one) => (one.is === "staff") === staff);
  const near = [...new Map([...namedIn(run.heard.slice(-6).join("\n"), wanted), ...wanted.filter((one) => run.named.has(one.id))].map((one) => [one.id, one])).values()].slice(0, 8);
  return problem("unknown_id", "Nobody in the shop has this id, so it was not copied right. Nothing was looked up and no card was made.",
    near.length === 0 ? "Look the name up with find_person and take the id from its answer." : `Call the tool again with the right one: ${near.map((one) => `${JSON.stringify(one.name)} (${one.is}) ${one.id}`).join("; ")}.`);
}

/** "Sana kya karti hai" and Sana is in no staff list, but has a login: whoever the message names and the list lacks is told with it. */
export async function alsoNamed(run: Run, tool: string, data: object): Promise<object> {
  if (tool === "find_product") {
    // "gota lace or net lace ka holsel": only the first was looked up, and the second was forgotten
    await readGoods(run);
    const there = JSON.stringify(data).toLowerCase(), words = new Set(tokens(run.said).map(bones));
    const styles = [...new Set([...shelves.get(run)?.values() ?? []].map((name) => name.split(",")[0]!))].filter((name) => tokens(name).join("").length >= 4 && tokens(name).every((part) => words.has(bones(part))) && !there.includes(name.toLowerCase()));
    return styles.length === 0 ? data : { ...data, the_message_also_names: styles.slice(0, 5).map((name) => ({ name, is: "a product, look it up as well" })) };
  }
  if (!["list_staff", "list_attendance", "list_team", "find_person"].includes(tool)) return data;
  const there = JSON.stringify(data);
  const team = (["owner", "manager"] as Role[]).includes(run.mine.me.role) ? (await run.shop.team().catch(() => ({ members: [] }))).members.map((row) => ({ id: row.user_id, name: row.name, is: `has a login as ${row.role}`, own: tokens(row.name), all: tokens(row.name) })) : [];
  const more = namedIn(run.said, [...(await everybody(run)).map((one) => (one.is === "staff" ? { ...one, is: "works here (staff list)" } : one)), ...team]).filter((one) => !there.includes(one.id) && !there.includes(JSON.stringify(one.name)));
  return more.length === 0 ? data : { ...data, the_message_also_names: more.slice(0, 5).map(({ name, is }) => ({ name, is })) };
}

/** "Junaid ko hamesha 580 ka dena" once changed the price for the whole shop, and then the one of Junaid as well. */
export async function forOneOnly(run: Run, tool: string, input: unknown): Promise<Problem | null> {
  if (!tool.startsWith("prepare_")) return null;
  // every card waits for the same list, so cards that are asked for together keep their order
  const [people] = await Promise.all([everybody(run), readGoods(run)]);
  if (tool !== "prepare_selling_rate") return null;
  // a word that belongs to the name of the goods names no customer: "Madina Lawn" is not Madina Traders
  const goods = marksOf(run, input as Record<string, unknown>).goods;
  if (goods.length === 0) return null;
  // only who is named beside these goods: the rest of the message is about other jobs
  const rates = ((input as { items?: { retail?: unknown; wholesale?: unknown }[] }).items ?? []).flatMap((item) => [item.retail, item.wholesale]).filter((value) => typeof value === "number").map(String);
  const near = pieces(run.said).filter((piece) => tokens(piece).some((word) => goods.includes(bones(word)))), exact = near.filter((piece) => (piece.replaceAll(",", "").match(/\d+/g) ?? []).some((value) => rates.includes(value)));
  const beside = (exact.length > 0 ? exact : near).join("\n");
  const meant = namedIn(beside === "" ? run.said : beside, people.filter((one) => one.is === "customer").map((one) => ({ ...one, own: one.own.filter((part) => !goods.includes(bones(part))) })));
  if (meant.length === 0 || !run.mentions.once("rate for one customer")) return null;
  return problem("for_one_customer", `This changes the price for every customer, and the message names ${meant.map(({ name }) => name).slice(0, 3).join(" or ")}. No card was made.`,
    "A price for one customer is prepare_special_prices, and the normal price stays as it is. Only when the price really changes for everybody, send the same call again.");
}

/** Words that say that stock is less now, and nothing about why. */
const LESS = new Set(["kam", "km", "less", "minus", "ghat", "ghata", "ghatao", "nikal", "nikalo", "nikaal", "nikl", "stock", "stok", "stk", "maal", "mal", "se", "sy", "mein", "me", "m", "ho", "hogaya", "hogaye", "hogay", "hogai", "gaya", "gaye", "gay", "gyi", "gya", "gye", "gai", "gayi", "hai", "hain", "hyn", "hay", "h", "hy",
  "kar", "kr", "karo", "kro", "krdo", "kardo", "do", "dain", "den", "dena", "please", "plz", "ka", "ki", "ke", "k", "ko", "are", "is", "from", "the", "of", "remove", "reduce", "by", "piece", "pieces", "pcs", "wala", "wale", "wali"]);
/** "3 padlock kam ho gaye" became "lost" on the card: when nothing is left of the message beside the goods and "less", nobody said why. */
export function whyLess(run: Run, tool: string, input: unknown): Problem | null {
  const given = input as Record<string, unknown>;
  if (tool !== "prepare_stock_change" || !["lost", "damaged", "own_use", "expired"].includes(String(given.reason))) return null;
  const name = tokens(goodsName(run, given.product_id));
  if (name.length === 0) return null;
  const more = tokens(run.work.join(" ")).filter((word) => !/^\d/.test(word) && !LESS.has(word) && word !== given.unit && !name.some((part) => part === word || bones(part) === bones(word)));
  if (more.length > 0 || !run.mentions.once("why less")) return null;
  return problem("not_said", `The message says that stock is less, and not why; "${String(given.reason)}" is a guess. No card was made.`, "Ask in one short question whether it broke, got lost, was used in the shop or is past its date. When the person did say it, send the same call again.");
}

const EVERY = /(?<!\p{L})(?:har|hr|sab|sb|sabhi|sare|saare|sary|sari|saari|tamam|tmam|kul|all|every|each|both|dono|dno|donon|teeno|teenon|tino|tno|charo|charon|set|sets|mix|assorted|milke|mila)(?!\p{L})|ہر|سب|سارے|دونوں|تینوں|हर|सब|सारे|दोनों|तीनों/iu;
/** "10 gaz khaddar" with no colour became ten of every colour, three times what was said. One amount is one line, unless the lines were named. */
export function everyColour(run: Run, tool: string, input: unknown): Problem | null {
  const items = (input as { items?: unknown }).items;
  if (!/^prepare_(?:sale|order|quotation|purchase|goods_given)/.test(tool) || !Array.isArray(items)) return null;
  const text = [...new Set([...run.work, run.said])].join("\n"), words = tokens(text);
  if (EVERY.test(text)) return null;
  const lines = (items as { product_id?: unknown; qty?: unknown }[]).flatMap(({ product_id, qty }) => { const [style, ...parts] = goodsName(run, product_id).split(","); return parts.length === 0 || typeof qty !== "number" ? [] : [{ style: style!, qty, parts }]; });
  const guess = lines.find((line) => {
    const same = lines.filter((other) => other.style === line.style && other.qty === line.qty);
    const told = same.filter(({ parts }) => parts.some((part) => tokens(part).some((name) => words.some((word) => word === name || (bones(name).length >= 2 && bones(word) === bones(name))))));
    return same.length >= 2 && told.length < same.length && words.filter((word) => Number(word) === line.qty).length < same.length;
  });
  if (guess === undefined || !run.mentions.once(`every ${guess.style}`)) return null;
  // the next check asks the same: a card is not sent back twice for it
  run.mentions.once(`guessed ${tool}`);
  return problem("not_said", `The message says ${String(guess.qty)} of ${guess.style} once, and the card would have that many of several colours or sizes. Nobody named them. No card was made.`,
    "Ask which colour or size, together with everything else that is missing. When the person did name them, or wants that many of each, send the same call again.");
}

/** The colours as people say them in Urdu, and the sizes in full. */
const ALSO = new Map(Object.entries({ black: "kala kali kale kaala", white: "safed sufaid chitta", blue: "neela neeli neele", navy: "neela", red: "laal lal surkh", green: "hara hari hare sabz", yellow: "peela peeli zard", pink: "gulabi", brown: "bhura katthai", grey: "surmai slaiti gray", orange: "narangi", purple: "jamni", s: "small chota chhota", m: "medium med", l: "large bara", xl: "extra", mehndi: "henna mehendi" }).map(([word, more]) => [word, more.split(" ")] as const));
/**
 * "12 gaz khaddar" with no colour, and the card came with maroon. The app and the AI never choose: a colour or size that stands
 * nowhere in this chat, while the goods have others, goes back once so that the person is asked.
 */
export function guessedPart(run: Run, tool: string, input: unknown): Problem | null {
  const given = input as { items?: unknown; product_id?: unknown; from_quotation?: unknown };
  if (!/^prepare_(?:sale|order|quotation|purchase|goods_given|stock_change)$/.test(tool) || run.corrects || (given.from_quotation ?? null) !== null) return null;
  const text = [...new Set([...run.heard, run.said, run.asked, run.openCard ?? "", JSON.stringify(run.turns)])].join("\n"), words = new Set(tokens(text)), short = new Set([...words].map(bones));
  if (EVERY.test(run.work.join("\n"))) return null;
  const all = [...shelves.get(run)?.values() ?? []].map((name) => name.split(",").map((part) => part.trim()));
  const said = (part: string) => tokens(part).some((word) => words.has(word) || (bones(word).length >= 2 && short.has(bones(word))) || (ALSO.get(word) ?? []).some((other) => words.has(other)));
  const ids = Array.isArray(given.items) ? (given.items as { product_id?: unknown }[]).map((item) => item.product_id) : [given.product_id];
  const open = new Map<string, Set<string>>();
  for (const [style, ...parts] of ids.map((id) => goodsName(run, id).split(",").map((part) => part.trim()))) {
    const same = all.filter((name) => name[0] === style && name.length === parts.length + 1);
    parts.forEach((part, at) => { const others = [...new Set(same.map((name) => name[at + 1]!))]; if (others.length >= 2 && !said(part)) open.set(style!, new Set([...open.get(style!) ?? [], ...others])); });
  }
  if (open.size === 0 || !run.mentions.once(`guessed ${tool}`)) return null;
  return problem("not_said", `Nobody named the colour or size: ${[...open].map(([style, others]) => `${style} has ${[...others].slice(0, 12).join(", ")}`).join("; ")}. No card was made.`,
    "Ask which one, in one short question together with everything else that is missing. When the person did name it, in words that the app did not understand, send the same call again.");
}
