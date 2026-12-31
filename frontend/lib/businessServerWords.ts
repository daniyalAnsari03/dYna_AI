/**
 * The texts that the service writes, in the other language. They arrive as finished
 * English sentences, so a text with values is found by its form: "Sale {} is saved."
 * No page asks here itself: see said, saidLabel and saidValue in businessWords.ts.
 */
type Form = { form: RegExp; to: string; /** begins with a value, so a name could look the same */ loose: boolean; /** a whole sentence or a list, never one part of a note */ whole: boolean; little: boolean };

let words: Readonly<Record<string, string>> = {};
let forms: Form[] | null = null;

export function setServerWords(next: Readonly<Record<string, string>>): void {
  if (next === words) return;
  words = next;
  forms = null;
}

const plain = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const fixed = (text: string) => text.replace(/\{\}/g, "").length;

/** The longest fixed text comes first: it says most. */
function allForms(): Form[] {
  forms ??= Object.entries(words)
    .filter(([from]) => from.includes("{}"))
    .sort(([a], [b]) => fixed(b) - fixed(a))
    .map(([from, to]) => ({
      form: new RegExp(`^${from.split("{}").map(plain).join("([^]+?)")}$`, "u"),
      to, loose: from.startsWith("{}"), little: fixed(from) < 6, whole: /[.?]$/.test(from) || from.includes(", "),
    }));
  return forms;
}

/** "Rs 1,200", "12 gaz", "-5%" */
const FIGURE = /^(?:[A-Z]{2,3}|Rs|[$€£₹৳])?\s?[-+]?\d/u;
/** A value inside a text: a count or a small word of the app is said too, a name never. */
function inside(value: string): string {
  const parts = value.split(", ");
  if (parts.length > 1 && parts.every((part) => FIGURE.test(part))) return parts.map(inside).join(", ");
  if (FIGURE.test(value)) return byForm(value, true, false) ?? value;
  return /^\p{Ll}/u.test(value) ? words[value] ?? byForm(value, true, true) ?? tail(value) : value;
}

/** Small words that the service puts behind a name: the name before them stays. */
function tail(text: string): string {
  if (Object.keys(words).length === 0) return text;
  return text
    .replace(/, (new|old) stock(?=$|, (?:[A-Z]{2,3}|Rs|[$€£₹৳])?\s?\d)/gu, (_, which: string) => (which === "new" ? ", naya stock" : ", purana stock"))
    .replace(/ \((\d+) sizes and colours\)$/u, " ($1 size aur colour)")
    .replace(/(^|, |: )order (\d+) of ([^:,()]+): (?=[\d.,]+ )/gu, "$1$3 ka order $2: ")
    .replace(/^(\d+) thaan of ([\d.,]+ \p{L}+)( in each colour)?$/u, (_, count: string, length: string, each?: string) => `${each === undefined ? "" : "har colour mein "}${count} thaan, ${length} wale`)
    .replace(/: no (retail|wholesale) rate is saved$/u, ": $1 rate nahi likha")
    .replace(/; all together: /gu, "; sab mila kar: ")
    .replace(/ in open orders(?=$|[,)])/gu, " baqi orders mein");
}

function byForm(text: string, careful: boolean, whole: boolean): string | null {
  for (const one of allForms()) {
    // "{} is {}" says too little to trust it with more than one short sentence
    if (whole !== one.whole || (one.little && (text.length > 60 || /[.?!] /.test(text)))) continue;
    const found = one.form.exec(text);
    if (found === null || (careful && one.loose && !FIGURE.test(found[1]!))) continue;
    const values = found.slice(1).map(inside);
    let next = 0;
    return one.to.replace(/\{(\d*)\}/g, (_, place: string) => values[place === "" ? next++ : Number(place) - 1] ?? "");
  }
  return null;
}

/** careful: the text can also be a name */
export function sayServer(text: string, careful: boolean): string {
  const exact = words[text] ?? byForm(text, careful, true);
  if (exact !== null && exact !== undefined) return exact;
  const ended = tail(text);
  if (ended !== text) return sayServer(ended, careful);
  for (const between of ["\n", " · ", /(?<=[.?]) (?=\p{L})/u, ", "] as const) {
    const parts = text.split(between);
    if (parts.length === 1) continue;
    const next = parts.map((part) => sayServer(part, careful)).join(typeof between === "string" ? between : " ");
    if (next !== text) return next;
  }
  return byForm(text, careful, false) ?? text;
}

/** Under these labels stands what a person wrote. */
const OWN_WORDS = [
  "Name", "Product", "Goods", "Customer", "Supplier", "Category", "Colour", "Colours", "Size", "Sizes", "Which", "Area", "Unit", "Note", "Reason", "Phone", "City", "Shop", "Job", "Who", "By", "Sold by",
  "Expense", "Type", "Description", "About it", "Other names", "In 1 set", "Removed from stock", "Back into stock", "Written by", "Delivered by", "Cancelled by", "Who takes care of it", "Number", "Bill number",
  "Other units", "Boxes and packs", "Tax number", "Day", "Place", "Set",
];
/** What the service writes there when nobody wrote anything. */
const EMPTY = ["Without a name", "No category", "No size", "No colour", "Not written", "No limit", "Not written yet", "Nothing", "New customer", "Goods came in", "All"];
/** "Sale 12: his own note" */
const EVENT = /^([^:\d]+?)( \d+)?((?: \([a-z ]+\))?)(: [^]*)?$/u;

export function sayValue(label: string, value: string): string {
  if (EMPTY.includes(value)) return words[value] ?? value;
  // an exchange: which goods come back and which go out
  const way = /^(Back|Out): /.exec(value)?.[1];
  if (way !== undefined && words[`${way}: {}`] !== undefined) return words[`${way}: {}`]!.replace("{}", () => value.slice(way.length + 2));
  // the names of the app itself stand as columns of reports too
  if (OWN_WORDS.some((own) => own === label || words[own] === label)) return tail(value);
  if (label === "What" || words.What === label) {
    const [, what, no = "", state = "", note = ""] = EVENT.exec(value) ?? [];
    if (what !== undefined && words[what] !== undefined) return `${words[what]}${no}${state === "" ? "" : ` (${words[state.slice(2, -1)] ?? state.slice(2, -1)})`}${note}`;
  }
  return sayServer(value, true);
}
