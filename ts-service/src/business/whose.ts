import { ENGLISH, URDU } from "./rules/speech.js";
import { COMMON } from "./mentions.js";
import { problem, type Problem } from "./problems.js";
import type { Run } from "./registry.js";
import type { Customer, ShopDoor } from "./store.js";

/**
 * Whose record is it? "Zain ka bill dena" once gave the newest bill of the shop, and that was the bill of
 * another customer. So the app itself looks for the customers that a message names, and no paper and no
 * record of somebody else leaves it for such a message, whatever the model asked for.
 */

type Shop = Pick<ShopDoor, "findPeople">;
type Known = Pick<Customer, "id" | "name" | "phone" | "area">;

const plain = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").replace(/(.)\1+/gu, "$1");
const wordsOf = (text: string) => (text.match(/[\p{L}\p{N}]+/gu) ?? []).map(plain).filter((word) => word !== "");
/** Words that say which bill or what to do with it, never whose it is. */
const NO_NAME = new Set("akhri akhiri aakhri aakhiri pichla pichli pichle latest last newest foran jaldi print printing sending whatsapp pdf download share receipt rasid raseed copy paper parcha file photo picture usual pehla pehli pehle dusra dusre doosra doosre teesra ispe uska uski uske iska iski iske unka unki unke inka inki inke sabka sabki apna apni apne".split(" "));
const isName = (word: string) => !URDU.has(word) && !ENGLISH.has(word) && !COMMON.has(word) && !NO_NAME.has(word);

/** The customers whose name stands in the text letter by letter, one entry for each person that is meant; two people of one name are together in one entry. */
export async function customersIn(shop: Shop, text: string): Promise<Known[][]> {
  const said = new Set(wordsOf(text));
  const asked = [...new Set((text.toLowerCase().match(/[\p{L}][\p{L}']{2,}/gu) ?? []).filter(isName))].slice(0, 12);
  const lists = await Promise.all(asked.map(async (word) => {
    const { rows } = await shop.findPeople("customer", word, 10);
    const same = rows.filter((row) => wordsOf(row.name).includes(plain(word)));
    // "zain traders" is that shop and not Zain; "zain" alone is Zain and not the shop
    const full = same.filter((row) => wordsOf(row.name).every((part) => said.has(part)));
    const most = Math.max(0, ...full.map((row) => wordsOf(row.name).length));
    return full.length === 0 ? same : full.filter((row) => wordsOf(row.name).length === most);
  }));
  const groups: Known[][] = [];
  for (const rows of lists.filter((list) => list.length > 0)) {
    const at = groups.findIndex((group) => group.some((one) => rows.some((row) => row.id === one.id)));
    if (at < 0) groups.push(rows);
    // the second word of a name makes it narrower
    else groups[at] = groups[at]!.filter((one) => rows.some((row) => row.id === one.id));
  }
  return groups;
}

/** "Bilal ka bill" of a customer that is not in the shop: the word is there although nobody has it. */
export function nameSaid(text: string): string | null {
  const low = text.toLowerCase();
  const title = "(?:\\s+(?:bhai|bhaijan|sahib|saab|sahab|baji|store|stores|traders|trader))*";
  const hits = [...low.matchAll(new RegExp(`(?<![a-z])([a-z][a-z]{2,})${title}(?:\\s+(?:ka|ki|ke|kay|ko|k)\\b|'s\\b)`, "g")), ...low.matchAll(/\b(?:of|for)\s+([a-z]{3,})\b/g)];
  return hits.map((hit) => hit[1]!).find(isName) ?? null;
}

const seen = ({ name, phone, area }: Known) => ({ name, phone, area });
const names = (rows: readonly Known[]) => [...new Set(rows.map((row) => row.name))].join(", ");

/**
 * The customers that a paper may belong to; null when the message is about nobody. `asked` is what the model
 * filled in: it counts for "uska bill" and for a phone number, but never against the words of the person.
 */
export async function ownersFor(run: Run, asked: string | null): Promise<{ people: Known[]; from: "message" | "chat" } | null | Problem> {
  const said = await customersIn(run.shop, run.said);
  const wanted = asked?.trim() || null;
  if (wanted !== null) {
    const { rows } = await run.shop.findPeople("customer", wanted, 10);
    const digits = wanted.replace(/\D/g, "");
    const byPhone = digits.length < 5 ? [] : rows.filter((row) => (row.phone ?? "").replace(/\D/g, "").endsWith(digits));
    const meant = byPhone.length > 0 ? byPhone : (await customersIn(run.shop, wanted)).flat();
    const exact = meant.length > 0 ? meant : rows.filter((row) => plain(row.name) === plain(wanted));
    if (exact.length === 0) {
      return problem("customer_not_found", `No customer of the shop is called ${JSON.stringify(wanted)}, so nothing was made.`,
        rows.length === 0 ? "Say that this customer is not in the list. Do not give the paper of anybody else." : `Ask whether one of these is meant: ${names(rows.slice(0, 4))}. Do not give the paper of anybody else before the answer.`);
    }
    if (said.length === 0) return { people: exact, from: "message" };
    const both = said.flat().filter((one) => exact.some((row) => row.id === one.id));
    // a customer can be named in passing: it stops once, and the same call after that counts
    if (both.length === 0 && !run.mentions.once(`paper of ${wanted}`)) return { people: exact, from: "message" };
    if (both.length === 0) return problem("other_customer", `The message is about ${names(said.flat())}, not about ${names(exact)}, so nothing was made.`, `Call the tool again with the customer of the message: ${names(said.flat())}. Only when the person really asked for the paper of ${names(exact)}, call it again exactly as before.`);
    return { people: both, from: "message" };
  }
  if (said.length > 1) return problem("several_customers", `The message names ${names(said.flat())}.`, "Call the tool once for each of them whose paper is wanted, with the name in customer.");
  if (said.length === 1) return { people: said[0]!, from: "message" };
  const stranger = nameSaid(run.said);
  if (stranger !== null) {
    return problem("whose", `The message says ${JSON.stringify(stranger)}, and no customer of the shop has exactly this name, so nothing was made.`,
      "Look with find_person. When one clearly is meant, call the tool again with that name in customer. Otherwise ask in one short question whose paper is wanted. Never give the paper of anybody else.");
  }
  // "bill dena" right after a question about one customer
  for (const text of run.job.slice(0, -1).reverse().slice(0, 3)) {
    const before = await customersIn(run.shop, text);
    if (before.length === 1) return { people: before[0]!, from: "chat" };
    if (before.length > 1) return null;
  }
  return null;
}

/** Two people of one name: the person chooses. */
export const whichOne = (people: readonly Known[]): Problem =>
  problem("same_name", `${people.length} customers fit this name: ${JSON.stringify(people.slice(0, 6).map(seen))}.`, "Ask which one, with the area or the phone, and never choose yourself. Then call the tool again with the phone number of that one in customer; without a phone take the number of the bill.");

/**
 * Before a record or a list is shown: the message names a customer, and this belongs to somebody else.
 * It stops once; the second try passes, because a customer can also be named in passing.
 */
export async function otherCustomer(run: Run, person: { id: string; name?: string } | null | undefined, what: string): Promise<Problem | null> {
  const said = (await customersIn(run.shop, run.said)).flat();
  if (said.length === 0 || (person != null && said.some((one) => one.id === person.id))) return null;
  if (!run.mentions.once(`customer ${what}`)) return null;
  return problem("other_customer", `The message names ${names(said)}, but ${what} ${person == null ? "is not only about this customer" : `belongs to ${person.name ?? "somebody else"}`}.`,
    `When it is about ${names(said)}, look for that customer (${JSON.stringify(said.slice(0, 6).map((one) => ({ person_id: one.id, name: one.name })))}) and never give what belongs to somebody else. Only when the person really asked for this one, call the tool again exactly as before.`);
}
