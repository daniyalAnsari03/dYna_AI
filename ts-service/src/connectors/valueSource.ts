/**
 * Where a number that is written to the user's database comes from. The model
 * may not fill a gap with a number of its own: it has to stand in the user's
 * words, in rows that were read, in a search result, or be a calculation whose
 * numbers do. Words are never checked, only numbers.
 */

export type ColumnValueInput = { column: string; value: unknown };

const FACTORS: Readonly<Record<string, number>> = {
  sau: 100, so: 100, hundred: 100, "سو": 100,
  k: 1_000, hazar: 1_000, hazaar: 1_000, hzar: 1_000, thousand: 1_000, "ہزار": 1_000,
  lakh: 100_000, lac: 100_000, lakhs: 100_000, "لاکھ": 100_000,
  million: 1_000_000, mn: 1_000_000, m: 1_000_000,
  crore: 10_000_000, karor: 10_000_000, caror: 10_000_000, "کروڑ": 10_000_000,
};

const WORDS: Readonly<Record<string, number>> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, half: 0.5, dozen: 12,
  ek: 1, aik: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, panch: 5, paanch: 5, chay: 6, che: 6, saat: 7, sat: 7, aath: 8, ath: 8,
  nau: 9, das: 10, dus: 10, gyarah: 11, barah: 12, terah: 13, chaudah: 14, pandrah: 15, solah: 16, satrah: 17, atharah: 18, unnis: 19,
  bees: 20, pachees: 25, pachis: 25, tees: 30, paintees: 35, chalees: 40, pachas: 50, pachaas: 50, saath: 60, sath: 60, pachattar: 75,
  sattar: 70, assi: 80, nabbay: 90, nabay: 90, derh: 1.5, dhai: 2.5, adha: 0.5, aadha: 0.5, darjan: 12,
};

/** The user asked for made-up values, so there is nothing to look up. */
const MAY_INVENT =
  /\b(?:dummy|sample|test (?:data|products?|orders?|rows?|entry|entries|customers?|items?)|example|demo|random(?:ly)?|fake|farzi|misaal|misal|placeholder|koi bhi|kuch bhi|apni marzi|khud (?:se|hi)|apne (?:aap|hisab|hisaab)|andaz\w*|estimate|you (?:choose|decide)|up to you)\b/iu;

function latinDigits(text: string): string {
  return text
    .replace(/[٠-٩]/gu, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/gu, (digit) => String(digit.charCodeAt(0) - 0x6f0))
    .replace(/٫/gu, ".")
    .replace(/٬/gu, ",");
}

/** Every number a text names, also "1,500", "5 lakh", "1.5k" and "do hazar". */
export function numbersIn(raw: string, mayBeCut = false): Set<number> {
  const found = new Set<number>();
  const text = latinDigits(raw).toLowerCase();
  // a number right before a cut is not complete: "301..." may be 301.75
  for (const match of text.matchAll(/(\d[\d,]*(?:\.\d+)?)(?!\d)(\.{2,}|\.?…|\.\?)?\s*([\p{L}]+)?/gu)) {
    if (mayBeCut && match[2] !== undefined) continue;
    const whole = Number(match[1]!.replace(/,/gu, ""));
    if (!Number.isFinite(whole)) continue;
    found.add(whole);
    if (match[1]!.includes(",")) {
      for (const part of match[1]!.split(",")) if (part !== "") found.add(Number(part));
    }
    const factor = match[3] === undefined ? undefined : FACTORS[match[3]];
    if (factor !== undefined) found.add(Number((whole * factor).toPrecision(12)));
  }
  const words = text.match(/[\p{L}]+/gu) ?? [];
  words.forEach((word, at) => {
    const value = WORDS[word];
    if (value === undefined) {
      const alone = FACTORS[word];
      if (alone !== undefined && alone >= 100 && word.length > 2) found.add(alone);
      return;
    }
    // "do", "char" and "sat" are also ordinary words; they still count, a little too much is allowed
    found.add(value);
    const next = words[at + 1];
    const factor = next === undefined ? undefined : FACTORS[next];
    if (factor !== undefined) {
      found.add(value * factor);
      const rest = WORDS[words[at + 2] ?? ""];
      const restFactor = FACTORS[words[at + 3] ?? ""];
      if (rest !== undefined) found.add(value * factor + rest * (restFactor ?? 1));
    } else if (next !== undefined && WORDS[next] !== undefined && value >= 20 && WORDS[next]! < 10) {
      found.add(value + WORDS[next]!);
    }
  });
  return found;
}

function decimals(value: number): number {
  const text = String(value);
  return text.includes("e") ? 0 : (text.split(".")[1]?.length ?? 0);
}

const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/** The same number, its rounded form, or the same amount in percent or cents. */
function named(value: number, known: ReadonlySet<number>): boolean {
  const wanted = Math.abs(value);
  const places = Math.min(decimals(wanted), 6);
  for (const entry of known) {
    if (near(entry, wanted) || near(entry / 100, wanted) || near(entry * 100, wanted)) return true;
    if (decimals(entry) > places && near(Number(entry.toFixed(places)), wanted)) return true;
  }
  return false;
}

type Parsed = { value: number; operands: number[] };

/** Plain arithmetic: numbers, + - * / and brackets; null for anything else. */
export function calculate(raw: string): Parsed | null {
  const text = latinDigits(raw).split("=")[0]!.replace(/(\d),(?=\d)/gu, "$1").replace(/[×x]/giu, "*").replace(/÷/gu, "/").replace(/\s+/gu, "");
  if (text === "" || text.length > 200 || !/^[\d.+\-*/()%]+$/u.test(text)) return null;
  const operands: number[] = [];
  let at = 0;
  const factor = (): number => {
    if (text[at] === "-") { at += 1; return -factor(); }
    if (text[at] === "+") { at += 1; return factor(); }
    let value: number;
    if (text[at] === "(") {
      at += 1;
      value = sum();
      if (text[at] !== ")") throw new Error("bracket");
      at += 1;
    } else {
      const match = /^\d+(?:\.\d+)?|^\.\d+/u.exec(text.slice(at));
      if (match === null) throw new Error("number");
      at += match[0].length;
      value = Number(match[0]);
      operands.push(value);
    }
    if (text[at] === "%") { at += 1; value /= 100; }
    return value;
  };
  const product = (): number => {
    let value = factor();
    while (text[at] === "*" || text[at] === "/") {
      const sign = text[at];
      at += 1;
      const next = factor();
      value = sign === "*" ? value * next : value / next;
    }
    return value;
  };
  const sum = (): number => {
    let value = product();
    while (text[at] === "+" || text[at] === "-") {
      const sign = text[at];
      at += 1;
      const next = product();
      value = sign === "+" ? value + next : value - next;
    }
    return value;
  };
  try {
    const value = sum();
    return at === text.length && Number.isFinite(value) ? { value, operands } : null;
  } catch {
    return null;
  }
}

/** "1.1" is 10 percent more, when the 10 is known; small whole numbers and 100 are only steps. */
function calculated(value: number, calculation: string, known: ReadonlySet<number>): boolean {
  // several values may come with one calculation each: "1200*1.1; 800*1.1"
  return calculation.split(/[;\n]/u).some((part) => {
    const parsed = calculate(part.replace(/^[^\d(.+-]*[:=]/u, ""));
    if (parsed === null) return false;
    const places = Math.min(decimals(Math.abs(value)), 6);
    if (Math.abs(parsed.value - value) > 0.5 * 10 ** -places + 1e-9) return false;
    const step = (operand: number) => (Number.isInteger(operand) && operand <= 12) || operand === 100 || operand === 1000;
    const percent = (operand: number) => [...known].some((entry) => near(1 + entry / 100, operand) || near(1 - entry / 100, operand));
    return (
      parsed.operands.some((operand) => named(operand, known)) &&
      parsed.operands.every((operand) => named(operand, known) || step(operand) || percent(operand))
    );
  });
}

/** A JSON value holds several numbers ("rates": {"USD": 279}); each one needs its source. */
function leaves(entry: ColumnValueInput, depth = 0): ColumnValueInput[] {
  let value = entry.value;
  if (typeof value === "string" && /^\s*[[{]/u.test(value)) {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return [entry];
    }
  }
  if (typeof value !== "object" || value === null || depth > 4) return [entry];
  return Object.entries(value).flatMap(([key, inner]) => leaves({ column: `${entry.column}.${key}`, value: inner }, depth + 1));
}

const UNIT = String.raw`(?:rs\.?|pkr|usd|eur|gbp|aed|sar|inr|\$|€|£|₹|%)`;
const AMOUNT = new RegExp(String.raw`^${UNIT}?\s*([+-]?\d[\d,]*(?:\.\d+)?)\s*(?:${UNIT}|/-)?$`, "iu");

/** The number in a value, or null when the value is more than an amount. */
function numberOf(value: unknown): number | null {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return null;
  const amount = AMOUNT.exec(latinDigits(value).trim())?.[1];
  return amount === undefined ? null : Number(amount.replace(/,/gu, ""));
}

/** Long numbers such as a phone number: the same digits, however they are written. */
function sameDigits(value: unknown, sources: string): boolean {
  const digits = String(value).replace(/\D/gu, "");
  return digits.length >= 7 && latinDigits(sources).replace(/(?<=\d)[\s().+-]+(?=\d)/gu, "").includes(digits);
}

export type ValueSources = {
  /** All words of the user in this chat. */
  user: string;
  /** The newest words of the user: only these can ask for made-up values. */
  latest: string;
  /** Rows read, search results, the last answer. */
  other: string;
};

/** The columns whose new number has no source. Empty means everything is fine. */
export function valuesWithoutSource(
  values: readonly ColumnValueInput[],
  sources: ValueSources,
  calculation?: string | null,
): ColumnValueInput[] {
  if (MAY_INVENT.test(sources.latest)) return [];
  const numeric = values
    .flatMap((entry) => leaves(entry))
    .map((entry) => ({ entry, number: numberOf(entry.value) }))
    .filter((item): item is { entry: ColumnValueInput; number: number } => item.number !== null && item.number !== 0 && item.number !== 1);
  if (numeric.length === 0) return [];
  const all = `${sources.user}\n${sources.other}`;
  const known = new Set([...numbersIn(sources.user), ...numbersIn(sources.other, true)]);
  return numeric
    .filter(({ entry, number }) =>
      !named(number, known) && !sameDigits(entry.value, all) && !(calculation && calculated(number, calculation, known)))
    .map(({ entry }) => entry);
}

export function withoutSourceError(missing: readonly ColumnValueInput[]): string {
  const list = missing.map((entry) => `${entry.column} = ${String(entry.value)}`).join(", ");
  return (
    `Error: nothing was changed. No source was found for ${list}. A number may only come from the user's words, from rows you read, ` +
    'from a search result, or from a calculation with such numbers (write it in "calculation", for example "1200 * 1.1"). ' +
    "Leave these columns out and make the other changes the user asked for. Then say which value is missing, so the user can give it."
  );
}
