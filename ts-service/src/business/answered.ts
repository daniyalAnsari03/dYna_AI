import { saysCannot } from "./guard.js";
import { askedFor, bones, readShort, type Subject } from "./rules/shortWords.js";

/**
 * Does the answer give what was asked for? In a test "hmr ka ritl ret" got the stock, and "navy lawn kitni pri hy total"
 * only what orders hold of it, though the right figure stood in the tool answer. The figures of a tool answer lie under
 * clear names, so the app can look: one of the figures that were asked for has to be in the answer.
 */

type Any = Record<string, unknown>;
const FIELDS: Record<Subject, RegExp> = {
  "retail rate": /^retail_(?:rate|price)/, "wholesale rate": /^wholesale_(?:rate|price)/, "purchase rate": /purchase_rate/, rate: /^(?:retail|wholesale)_rate|purchase_rate|^price/,
  stock: /^(?:sum_)?in_stock/, balance: /^(?:balance_owed|we_owe|owed_all_together|balance|still_open)/,
};
/** Only "the rate": then both selling rates belong to the answer. */
const BOTH: Subject[] = ["retail rate", "wholesale rate"];
const TOTAL = /^sum_|_all_together$|^in_stock$/;
type Figure = { label: string; value: number; of: string; words: string[]; holds: number[]; unit: string | null };

const ask = (value: unknown): value is Any => typeof value === "object" && value !== null && !Array.isArray(value);
/** All figures with the name of the row in which they stand. */
function figures(value: unknown, of = "", words: string[] = [], holds: number[] = [], unit: string | null = null): Figure[] {
  if (Array.isArray(value)) return value.flatMap((item) => figures(item, of, words, holds, unit));
  if (!ask(value)) return [];
  const own = [value.name, value.colour, value.size].filter((part): part is string => typeof part === "string" && part !== "");
  const here = own.length === 0 ? of : [value.name === undefined ? of : "", ...own].filter((part) => part !== "").join(" ");
  const named = [...words, ...own.flatMap((part) => part.toLowerCase().match(/[a-z0-9]+/g) ?? [])];
  const units = [value.bigger_units, value.other_units].flatMap((list) => (Array.isArray(list) ? list : [])).flatMap((unit) => (ask(unit) && typeof unit.holds === "number" ? [unit.holds] : []));
  const base = typeof value.base_unit === "string" ? value.base_unit : unit;
  const packs = units.length > 0 ? units : holds;
  return Object.entries(value).flatMap(([label, item]) => (typeof item === "number" ? [{ label, value: item, of: here, words: named, holds: packs, unit: base }] : figures(item, here, named, packs, base)));
}

const numbers = (text: string) => (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((part) => Number(part.replaceAll(",", "")));
const NONE = /khatam|khali|\bzero\b|\bno\b|\bnone\b|\bnil\b|\bout of stock\b|\bnahi|\bnhi\b|\bnai\b|نہیں|ختم|नहीं/i;

/** The sentence that sends the answer back, or null when it gives what was asked for or the records do not have it. */
export function notAnswered(said: string, answer: string, outputs: readonly string[]): string | null {
  const missing = leftOpen(said, answer, outputs).map(({ what, meant }) => `${what}: ${meant.map(({ of, label, value }) => `${of === "" ? "" : `${of}, `}${label} ${value}`).join("; ")}`);
  const short = readShort(said);
  return missing.length === 0 ? null
    : `Check by the app: the message asks for something that your answer does not give. The tool answers have it. ${missing.join(". ")}. ${short.length === 0 ? "" : `The words are shortened: ${short.join(", ")}. `}Write the answer again: this figure first, with its unit, then only what matters beside it.`;
}

function leftOpen(said: string, answer: string, outputs: readonly string[]): { what: string; meant: Figure[]; sure: boolean }[] {
  // a question back, or a plain "you may not see that"
  if (/[?؟]\s*$/.test(answer) || saysCannot(answer) || /ijazat|allowed|permission|owner (?:ya|or|aur) manager/i.test(answer)) return [];
  const { subjects, total } = askedFor(said);
  if (subjects.length === 0 && !total) return [];
  const all = outputs.flatMap((text) => { try { return figures(JSON.parse(text)); } catch { return []; } });
  const said1 = new Set((said.toLowerCase().match(/[a-z0-9]+/g) ?? []).map(bones));
  const there = numbers(answer);
  const gives = ({ value, holds }: Figure) => (value === 0 && NONE.test(answer)) || [value, ...holds.map((one) => value / one)].some((one) => there.some((number) => Math.abs(number - Math.abs(one)) < 0.006));
  const missing: { what: string; meant: Figure[]; sure: boolean }[] = [];
  for (const [what, field] of [...subjects.flatMap((subject) => (subject === "rate" ? BOTH : [subject]).map((one) => [one, FIELDS[one]] as const)), ...(total && subjects.length === 0 ? [["total", TOTAL] as const] : [])]) {
    const fit = all.filter(({ label }) => field.test(label));
    // the row that the message names most closely: "navy lawn" is the navy one, not the whole lawn
    const score = (figure: Figure) => new Set(figure.words.map(bones).filter((word) => said1.has(word))).size;
    const best = Math.max(0, ...fit.map(score)), wordsOf = (of: string): string[] => of.toLowerCase().match(/[a-z0-9]+/g) ?? [];
    const whole = (of: string) => wordsOf(of).length > 0 && wordsOf(of).every((word) => said1.has(bones(word)));
    // "padlock or door lock ka rate" names two products with no word in common: each of them needs its figure
    const names = [...new Set(fit.map(({ of }) => of))].filter(whole);
    const apart = names.length > 1 && names.every((one, at) => names.every((other, to) => at === to || !wordsOf(one).some((word) => wordsOf(other).includes(word))));
    for (const meant of apart ? names.map((name) => fit.filter(({ of }) => of === name)) : [fit.filter((figure) => score(figure) === best)]) {
      if (meant.length === 0 || meant.some(gives)) continue;
      missing.push({ what, sure: best > 0 && (new Set(fit.map(({ of }) => of)).size === 1 || meant.every(({ of }) => whole(of))), meant: [...new Map(meant.map((figure) => [`${figure.of} ${figure.label}`, figure])).values()].slice(0, 6) });
    }
  }
  return missing;
}

/**
 * When the answer lacks the figure also after the second look, the app writes it: one clear row that the message names, with the name that the
 * figure has on the screens. Several rows are left to the AI.
 */
export function addAnswer(said: string, answer: string, outputs: readonly string[], currency: string): string {
  const lines = leftOpen(said, answer, outputs).flatMap(({ what, meant, sure }) => {
    const [only] = meant;
    if (!sure || meant.length !== 1 || only === undefined || only.of === "" || /_in_metre|metre/.test(only.label)) return [];
    const amount = only.value.toLocaleString("en-US");
    const name = { "retail rate": "Retail rate", "wholesale rate": "Wholesale rate", "purchase rate": "Purchase rate", stock: "Total stock", balance: "Balance" }[what];
    return name === undefined ? [] : [`${only.of}: ${name} ${what === "stock" ? `${amount}${only.unit === null ? "" : ` ${only.unit}`}` : `${currency} ${amount}${what === "balance" || only.unit === null ? "" : ` / ${only.unit}`}`}.`];
  });
  return lines.length === 0 ? answer : `${lines.join("\n")}\n${answer}`;
}
