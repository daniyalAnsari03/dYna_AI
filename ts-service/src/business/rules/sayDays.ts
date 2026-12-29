/** The days that words name, so that a day on a card can be compared with what the person said. */

const DAY_MS = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const plusDays = (day: string, days: number) => new Date(at(day) + days * DAY_MS).toISOString().slice(0, 10);

const WEEK: readonly [RegExp, number][] = [
  [/(?<!\p{L})(?:sun(?:day)?|itwaa?r)(?!\p{L})|اتوار|रविवार|इतवार/iu, 0], [/(?<!\p{L})(?:mon(?:day)?|pee?r|somwaa?r)(?!\p{L})|(?<!\p{L})پیر(?!\p{L})|सोमवार/iu, 1],
  [/(?<!\p{L})(?:tue(?:s(?:day)?)?|mangal(?:waa?r)?)(?!\p{L})|منگل|मंगल/iu, 2], [/(?<!\p{L})(?:wed(?:nesday)?|budh?(?:waa?r)?)(?!\p{L})|بدھ|बुध/iu, 3],
  [/(?<!\p{L})(?:thu(?:rs?(?:day)?)?|jumm?[ae]+raa?t)(?!\p{L})|جمعرات|गुरुवार|जुमेरात/iu, 4], [/(?<!\p{L})(?:fri(?:day)?|frid?ay|firday|jumm?[ae][hy]?)(?!\p{L})|جمعہ|शुक्रवार|जुम्मा/iu, 5],
  [/(?<!\p{L})(?:sat(?:ur?day)?|haft[ae]y?|sanichar)(?!\p{L})|ہفتہ|शनिवार/iu, 6],
];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const COUNT: Record<string, number> = { ek: 1, one: 1, do: 2, two: 2, teen: 3, three: 3, char: 4, chaar: 4, four: 4, panch: 5, paanch: 5, five: 5, che: 6, chay: 6, six: 6, saat: 7, seven: 7, aath: 8, eight: 8, nau: 9, nine: 9, das: 10, ten: 10, pandrah: 15, bees: 20 };
const COUNTED = `(\\d{1,3}|${Object.keys(COUNT).join("|")})`;

type Fits = (day: string) => boolean;
/** One test for every day that the text names; none when it names no day that is known here. */
export function daysIn(text: string, today: string): Fits[] {
  const low = text.toLowerCase();
  const found: Fits[] = [];
  const away = (...days: number[]) => found.push((day) => days.some((count) => plusDays(today, count) === day));
  const between = (from: number, to: number) => found.push((day) => day >= plusDays(today, from) && day <= plusDays(today, to));
  if (/(?<!\p{L})(?:aa?j|today|abhi|now|tonight)(?!\p{L})|آج|ابھی|आज|अभी/iu.test(low)) away(0);
  if (/(?<!\p{L})kal(?!\p{L})|(?<!\p{L})کل(?!\p{L})|(?<!\p{L})कल(?!\p{L})/iu.test(low)) away(-1, 1);
  if (/(?<!\p{L})tomm?orr?ow(?!\p{L})/iu.test(low)) away(1);
  if (/(?<!\p{L})yesterday(?!\p{L})/iu.test(low)) away(-1);
  if (/(?<!\p{L})par?so[on]?(?!\p{L})|پرسوں|परसों/iu.test(low)) away(-2, 2);
  for (const [word, weekday] of WEEK) if (word.test(low)) found.push((day) => new Date(at(day)).getUTCDay() === weekday && Math.abs(at(day) - at(today)) <= 20 * DAY_MS);
  for (const hit of low.matchAll(new RegExp(`(?<![\\p{L}\\d])${COUNTED}\\s*(din|days?|haft[ae]y?|weeks?|mahine?|months?)(?!\\p{L})`, "giu"))) {
    const count = COUNT[hit[1]!] ?? Number(hit[1]);
    if (/^m/.test(hit[2]!)) for (const way of [-1, 1]) between(way * count * 31 - 3, way * count * 28 + 3);
    else for (const way of [-1, 1]) away(way * count * (/^[hw]/.test(hit[2]!) ? 7 : 1));
  }
  if (/(?<!\p{L})(?:haft[ae]y?|week)(?!\p{L})|ہفتے|हफ्ते/iu.test(low)) between(-14, 14);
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
