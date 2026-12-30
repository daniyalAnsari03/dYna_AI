import { bones } from "./shortWords.js";
import { ENGLISH, URDU } from "./speech.js";
/** The days that words name, so that a day on a card can be compared with what the person said. */

const DAY_MS = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const plusDays = (day: string, days: number) => new Date(at(day) + days * DAY_MS).toISOString().slice(0, 10);

type Fits = (day: string) => boolean;
/** Sunday is 0. Every spelling that is one word of a message; words of goods and money that look like a day are left out. */
const WEEK: readonly [RegExp, number][] = [
  [/^(?:sun(?:day)?|i?t+w?v?aa?r|e?tw?v?aa?r|itwr|etwr|اتوار|रविवार|इतवार)$/iu, 0], [/^(?:mon(?:day)?|pe{2,}r|pir|som[wv]?aa?r|پیر|سوموار|सोमवार|पीर)$/iu, 1],
  [/^(?:tue(?:s(?:day)?)?|mangal(?:[wv]aa?r)?|منگل|मंगल(?:वार)?)$/iu, 2], [/^(?:wed(?:nesday)?|budh?(?:[wv]aa?r)?|بدھ|बुध(?:वार)?)$/iu, 3],
  [/^(?:thu(?:rs?(?:day)?)?|ju?m+[aei]*r[aei]*t|جمعرات|गुरुवार|जुमेरात|जुमेरात)$/iu, 4], [/^(?:fri(?:day)?|firday|jum+[aey]+h?|jma+|jumm|جمعہ|جمعے|शुक्रवार|जुम्मा|जुमा|जुमे)$/iu, 5],
  [/^(?:sat|haft[ae]y?|s[ae]+n[iy]*ch[ae]*r|ہفتہ|ہفتے|शनिवार|हफ्ता|हफ्ते)$/iu, 6],
];
/** "satrdy", "saturdy", "strday": English days are read by their consonants. "Sandy" and "Mandy" are names. */
const BONES: Record<string, number> = { sndy: 0, mndy: 1, tsdy: 2, wdnsdy: 3, wdnsd: 3, wnsdy: 3, thrsdy: 4, thrsd: 4, trsdy: 4, frdy: 5, strdy: 6, strd: 6, stdy: 6 };
const weekdayOf = (word: string): number | null => {
  const known = WEEK.find(([spelling]) => spelling.test(word));
  if (known !== undefined) return known[1];
  return /^[smtwf][a-z]*(?:dy|day|dey|dai)$/i.test(word) && !/^(?:sandy|mandy|study|steady|toda?y|trendy)$/i.test(word) ? BONES[word.toLowerCase().replace(/(?:day|dey|dai)$/, "dy").replace(/[aeiou]/g, "").replace(/(.)\1+/g, "$1")] ?? null : null;
};
const WEEK_WORD = /^(?:haft[ae]y?|week|ہفتے|ہفتہ|हफ्ते|हफ्ता)$/iu;
const NEXT = /^(?:a+?gg?l+[aeiy]+|agal[aeiy]|next|nxt|اگلے|اگلی|اگلا|अगले|अगली|अगला)$/iu;
const LAST = /^(?:pi?chh?l[aeiy]+|last|guz[ae]?r\p{L}*|پچھلے|پچھلی|پچھلا|पिछले|पिछली|पिछला)$/iu;
/** Between "agle hafte" and the day: "ke", "ki", "wale". */
const LINK = /^(?:k[aeiy]?|kay|mein|me|m|wal[aeiy]|on|se|کے|کی|के|की)$/iu;
/** Which days a text names by their weekday. Alone it is the coming one or the last one; "agle"/"next" is the day of the next week, Monday to Sunday. */
function weekdaysIn(text: string, today: string): { fits: Fits[]; /** the word for the week belongs to the day */ week: boolean } {
  const words = text.match(/[\p{L}\p{M}]+/gu) ?? [];
  const start = (new Date(at(today)).getUTCDay() + 6) % 7;
  const fits: Fits[] = [];
  let week = false;
  for (const [place, word] of words.entries()) {
    const weekday = weekdayOf(word);
    if (weekday === null) continue;
    // "agle hafte ke jumay": the week before the day is no day itself
    const nextDay = words[place + 1] !== undefined && LINK.test(words[place + 1]!) ? words[place + 2] : words[place + 1];
    if (WEEK_WORD.test(word) && nextDay !== undefined && weekdayOf(nextDay) !== null && !WEEK_WORD.test(nextDay)) continue;
    let before = place - 1;
    while (before >= 0 && LINK.test(words[before]!)) before -= 1;
    const ofWeek = before >= 0 && WEEK_WORD.test(words[before]!) && !WEEK_WORD.test(word);
    if (ofWeek) before -= 1;
    const after = words[place + 1] !== undefined && NEXT.test(words[place + 1]!) && words[place + 2] !== undefined && WEEK_WORD.test(words[place + 2]!);
    const said = before >= 0 ? words[before]! : "";
    if (NEXT.test(said) || after) {
      // "agle hafte" alone is the week as often as the Saturday
      if (WEEK_WORD.test(word)) { if (/^week$/i.test(word)) continue; }
      if (ofWeek || after) week = true;
      const weeks = !after && NEXT.test(words[before - 2] ?? "") && /^(?:se|say|سے|से)$/iu.test(words[before - 1] ?? "") ? 2 : 1;
      const date = plusDays(today, weeks * 7 - start + ((weekday + 6) % 7));
      fits.push((day) => day === date);
    } else if (LAST.test(said)) {
      if (ofWeek) week = true;
      fits.push((day) => new Date(at(day)).getUTCDay() === weekday && day < today && day >= plusDays(today, -14));
    } else {
      if (ofWeek) week = true;
      fits.push((day) => new Date(at(day)).getUTCDay() === weekday && day >= plusDays(today, -7) && day <= plusDays(today, 7));
    }
  }
  return { fits, week };
}
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const COUNT: Record<string, number> = { ek: 1, one: 1, do: 2, two: 2, teen: 3, three: 3, char: 4, chaar: 4, four: 4, panch: 5, paanch: 5, five: 5, che: 6, chay: 6, six: 6, saat: 7, seven: 7, aath: 8, eight: 8, nau: 9, nine: 9, das: 10, ten: 10, pandrah: 15, bees: 20 };
const COUNTED = `(\\d{1,3}|${Object.keys(COUNT).join("|")})`;

/** Day words without their vowels. "kl" was not read here, and then the "aj" of an older message counted for an order of tomorrow. */
const SHORT_DAYS = new Map([["kl", "kal"], ["prs", "parso"], ["prso", "parso"], ["jma", "juma"], ["jme", "jume"], ["jmay", "jumay"], ["jmy", "jumay"], ["hfta", "hafta"], ["hfte", "hafte"], ["hfty", "hafty"], ["mhna", "mahina"], ["mhne", "mahine"]]);
const SHORT_WEEK = new Map(["tomorrow", "today", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "jumerat", "mangal", "sanichar", "parson"].map((word) => [bones(word), word] as const));
const daysInFull = (text: string): string => text.replace(/(?<![\p{L}\p{N}])[a-z]{2,9}(?![\p{L}\p{N}])/gu, (word) => (/[aeiou].*[aeiou]/.test(word) ? word : SHORT_DAYS.get(word) ?? (word.length >= 4 && /^[^aeiou]+(?:day)?$/.test(word) && /day|dy$|^t\w*r\w*w$|^[jm]\w*[rl][at]?$|^sn?\w*ch\w*r$/.test(word) && !ENGLISH.has(word) && !URDU.has(word) ? SHORT_WEEK.get(bones(word)) : undefined) ?? word));

/** One test for every day that the text names; none when it names no day that is known here. */
export function daysIn(text: string, today: string): Fits[] {
  const low = daysInFull(text.toLowerCase());
  const found: Fits[] = [];
  const away = (...days: number[]) => found.push((day) => days.some((count) => plusDays(today, count) === day));
  const between = (from: number, to: number) => found.push((day) => day >= plusDays(today, from) && day <= plusDays(today, to));
  if (/(?<!\p{L})(?:aa?j|today|abhi|now|tonight)(?!\p{L})|آج|ابھی|आज|अभी/iu.test(low)) away(0);
  if (/(?<!\p{L})kal(?!\p{L})|(?<!\p{L})کل(?!\p{L})|(?<!\p{L})कल(?!\p{L})/iu.test(low)) away(-1, 1);
  if (/(?<!\p{L})tomm?orr?ow(?!\p{L})/iu.test(low)) away(1);
  if (/(?<!\p{L})yesterday(?!\p{L})/iu.test(low)) away(-1);
  if (/(?<!\p{L})par?so[on]?(?!\p{L})|پرسوں|परसों/iu.test(low)) away(-2, 2);
  const weekdays = weekdaysIn(low, today);
  found.push(...weekdays.fits);
  for (const hit of low.matchAll(new RegExp(`(?<![\\p{L}\\d])${COUNTED}\\s*(din|days?|haft[ae]y?|weeks?|mahine?|months?)(?!\\p{L})`, "giu"))) {
    const count = COUNT[hit[1]!] ?? Number(hit[1]);
    if (/^m/.test(hit[2]!)) for (const way of [-1, 1]) between(way * count * 31 - 3, way * count * 28 + 3);
    else for (const way of [-1, 1]) away(way * count * (/^[hw]/.test(hit[2]!) ? 7 : 1));
  }
  if (!weekdays.week && /(?<!\p{L})(?:haft[ae]y?|week)(?!\p{L})|ہفتے|हफ्ते/iu.test(low)) between(-14, 14);
  if (/(?<!\p{L})(?:mahin[ae]|month)(?!\p{L})|مہین|महीन/iu.test(low)) between(-62, 62);
  const named = (day: number | null, month: number | null) => found.push((one) => (day === null || Number(one.slice(8)) === day) && (month === null || Number(one.slice(5, 7)) === month));
  const months = [...low.matchAll(new RegExp(`(?:(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?)?(?<!\\p{L})${MONTH}(?!\\p{L})(?:\\s*(\\d{1,2})(?!\\d))?`, "giu"))];
  for (const [, before, word, after] of months) {
    const month = MONTHS.indexOf(word!.slice(0, 3)) + 1;
    named(before ?? after ? Number(before ?? after) : null, month);
  }
  for (const [, day] of low.matchAll(/(?<!\d)(\d{1,2})\s*(?:st|nd|rd|th)?\s*(?:taa?ree?kh|تاریخ|तारीख)/giu)) named(Number(day), null);
  for (const [, word] of low.matchAll(/(?<!\p{L})(pehl[ie]|doosr[ie]|teesr[ie]|first|second|third)\s+(?:taa?ree?kh|date|of)/giu)) named(/^[pf]/i.test(word!) ? 1 : /^(?:d|s)/i.test(word!) ? 2 : 3, null);
  for (const [, a, b] of low.matchAll(/(?<![\d-])(\d{1,2})[-/](\d{1,2})(?:[-/]\d{2,4})?(?![\d-])/g)) { named(Number(a), Number(b)); named(Number(b), Number(a)); }
  for (const [day] of low.matchAll(/\d{4}-\d{2}-\d{2}/g)) found.push((one) => one === day);
  return found;
}

/** The dates that these words can mean, from two weeks ago to three weeks from now; empty when they leave it open. */
export function datesOf(texts: readonly string[], today: string): string[] {
  const named = texts.flatMap((text) => daysIn(text, today));
  const days = Array.from({ length: 36 }, (_, nth) => plusDays(today, nth - 14)).filter((day) => named.some((fits) => fits(day)));
  return days.length > 3 ? [] : days;
}
/** For the facts: the date of each weekday, so that nobody has to count. */
export function weekText(today: string, write: (day: string) => string): { coming: string; next: string } {
  const start = (new Date(at(today)).getUTCDay() + 6) % 7;
  const list = (from: number) => Array.from({ length: 7 }, (_, nth) => write(plusDays(today, from + nth))).join(", ");
  return { coming: list(1), next: list(7 - start) };
}
