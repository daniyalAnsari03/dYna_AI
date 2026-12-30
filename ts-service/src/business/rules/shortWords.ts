import { ENGLISH, URDU } from "./speech.js";

/**
 * People type fast and leave the vowels out: "hmr" is a hammer, "ritl ret" the retail rate. What stays of a word are
 * its consonants in their order, here its bones. Names of the records and the few words that say what is asked for are
 * compared by them. No list of spellings: one rule for every word.
 */

/** Letters that people take for each other come together, vowels and double letters go. */
export function bones(word: string): string {
  const low = word.toLowerCase().replace(/[^a-z0-9]/g, "");
  // a double letter is one letter in "hammer", but two in a word without vowels: "lnn" is linen and not lawn
  const plain = (/[aeiouy]/.test(low) ? low.replace(/(.)\1+/g, "$1") : low)
    .replace(/ph/g, "f").replace(/ck|q|kh/g, "k").replace(/c(?=[eiy])/g, "s").replace(/c(?!h)/g, "k").replace(/z/g, "s").replace(/(?!^)w/g, "").replace(/w/g, "v").replace(/([bdgjpt])h/g, "$1");
  return `${/^[aeiou]/.test(plain) ? "a" : ""}${plain.replace(/[aeiouy]|(?<!^|[cs])h/g, "")}`;
}
const wordsOf = (text: string) => (text.toLowerCase().match(/[a-z0-9]+/g) ?? []);
const hasVowels = (word: string) => /[aeiouy].*[aeiouy]/.test(word);
/** "clth" and "Cloth", "sdiq" and "Sadiq": the same word, one of the two typed without its vowels. */
export const sameBones = (a: string, b: string): boolean => (!hasVowels(a) || !hasVowels(b)) && bones(a).length >= 3 && bones(a) === bones(b);

export type NameRow = { name: string; others: readonly string[] };
/**
 * The names whose words have the bones of the words that were typed. A name counts only when every typed word is in it.
 * Two bones alone fit too many words, so they count only for a whole name. A word that was typed with its vowels is meant
 * as it stands: "cheeni" is sugar and not "Chana". So is one last vowel: "chni" is no "Chana", and a kurti no kurta.
 */
export function namesLike<T extends NameRow>(typed: string, rows: readonly T[]): T[] {
  const words = wordsOf(typed), wanted = words.map(bones).filter((part) => part !== "");
  if (wanted.length === 0 || words.every(hasVowels) || wanted.every((part) => /^\d+$/.test(part))) return [];
  const fits = rows.map((row) => {
    const names = [row.name, ...row.others].map((name) => wordsOf(name).filter((part) => words.every((word) => bones(word) !== bones(part) || (hasVowels(word) ? part.startsWith(word.slice(0, 2)) : !/^(?:ia|ai)$/.test(`${word.slice(-1)}${part.slice(-1)}`)))).map(bones));
    const whole = names.some((name) => name.join(" ") === wanted.join(" "));
    const inside = wanted.some((part) => part.length >= 3) && names.some((name) => wanted.every((part) => name.includes(part)));
    return { row, fit: whole ? 2 : inside ? 1 : 0 };
  });
  const best = Math.max(0, ...fits.map(({ fit }) => fit));
  return best === 0 ? [] : fits.filter(({ fit }) => fit === best).map(({ row }) => row);
}

/** The words that decide a card, in full. */
const DECIDE = new Map(["cash", "bank", "credit", "wholesale", "retail", "cancel", "transfer", "advance", "received"].map((word) => [bones(word), word] as const).concat([["knkl", "cancel"], ["knsl", "cancel"]]));
/** "csh" is cash and "bnk" bank, before any word check reads the message. Only words without vowels are changed, and no word that means something itself. */
export const inFull = (text: string): string => text.replace(/(?<![\p{L}\p{N}])[a-z]{3,}(?![\p{L}\p{N}])/giu, (word) => {
  const low = word.toLowerCase();
  return /[aeiou]/.test(low) || URDU.has(low) || ENGLISH.has(low) ? word : DECIDE.get(bones(low)) ?? word;
});

export type Subject = "retail rate" | "wholesale rate" | "purchase rate" | "rate" | "stock" | "balance";
type Meaning = "rate" | "retail" | "wholesale" | "purchase" | "stock" | "total" | "balance";
/** One good spelling or two for each word that says what is wanted. */
const WORDS: Record<Meaning, readonly string[]> = {
  rate: ["rate", "price", "qeemat", "bhaav", "daam"], retail: ["retail"], wholesale: ["wholesale", "holsale", "thok"],
  purchase: ["purchase", "khareed", "kharid", "laagat"], stock: ["stock", "maujood"], total: ["total", "kul"], balance: ["balance", "udhaar", "udhar"],
};
/** Of the words with two consonants only the rate: "tk" is "tak" and "kl" is "kal" much more often than thok and kul. */
const BY_BONES = new Map(Object.entries(WORDS).flatMap(([meaning, words]) => words.map((word) => [bones(word), meaning as Meaning] as const)).filter(([part]) => part.length >= 3 || part === bones("rate")));
const PLAIN = new Map(Object.entries(WORDS).flatMap(([meaning, words]) => words.map((word) => [word, meaning as Meaning] as const)));

/** What a word of the message means here, also when its vowels are missing; null for every other word. */
function meaningOf(word: string): Meaning | null {
  const plain = PLAIN.get(word);
  if (plain !== undefined) return plain;
  if (URDU.has(word) || ENGLISH.has(word)) return null;
  const own = bones(word), found = BY_BONES.get(own);
  // two consonants with full vowels are some other word ("raat", "roti")
  return found === undefined || (own.length < 3 && (word.length > 3 || hasVowels(word))) ? null : found;
}

/** The shortened words of the message in full, for the AI: "ritl" = retail. */
export function readShort(said: string): string[] {
  return [...new Set(wordsOf(said))].flatMap((word) => {
    const meaning = PLAIN.has(word) ? null : meaningOf(word);
    // "kharide" is what a customer did, not the purchase rate
    return meaning === null || (meaning === "purchase" && hasVowels(word)) ? [] : [`${JSON.stringify(word)} = ${meaning}`];
  });
}

const HOW_MUCH = /^(?:kitn[aeiy]+|ktn[aeiy]*|how|kya|kia)$/;
const LEFT = /^(?:bach[aeiy]*|bch[aeiy]*|par[aeiy]+|pr[aeiy]+|reh|rah|rh|baqi|baki|bqi|left|mojood|mojud|maal|mal)$/;
/** Something else is asked about: then a number of goods is not the answer. */
const OTHER = /^(?:orders?|ordr|bills?|sales?|bik[aeiy]*|bech[aeiy]*|sold|profit|munafa|customers?|expenses?|kharch[ae]|salary|tankhwah|due|din|day|days|kab|when)$/;

/** Something is to be done or was done: a card or a refusal answers that, no figure. */
const DOING = /(?<![a-z])(?:ka?r+(?:o|na|dain|den|dijiye)?|likh|la?ga|nikal|bana|bna|ba?rha|hata|add|set|change|update|cancel)\s*(?:do|do+|de|dena|dain|den|lo|dijiye|diya|dia)(?![a-z])|(?<![a-z])(?:bech\w*|bch\w*|beech\w*|diy?[ae]|diye|dya|dye|li[ay]a|liye|khar(?:ee|i)d[ei]\w*|aa? ?ga?y[aei]|toot\w*|mangwa\w*|bhej\w*|wapas|wapis)(?![a-z])/;
/** Only a part of the stock is meant. */
const PART = /^(?:old|new|purana|purani|purane|purany|naya|nayi|naye|nya|free|khali|order|thaan|than|thn)$/;

/** What the message asks for, as far as its words say it. Empty when they do not. */
export function askedFor(said: string): { subjects: Subject[]; total: boolean } {
  if (DOING.test(said.toLowerCase().replace(/bach\w*|bch[aeiy]*/g, ""))) return { subjects: [], total: false };
  const words = wordsOf(said), means = new Set(words.map(meaningOf).filter((one) => one !== null));
  const subjects: Subject[] = [];
  if (means.has("retail")) subjects.push("retail rate");
  if (means.has("wholesale")) subjects.push("wholesale rate");
  // "kitne ka hai" asks for a price
  const price = means.has("rate") || /(?<![a-z])kitn[aeiy]+ (?:ka|ki|ke|mein|me|m)(?![a-z])/i.test(said);
  if (means.has("purchase") && price) subjects.push("purchase rate");
  if (price && subjects.length === 0) subjects.push("rate");
  if (means.has("balance")) subjects.push("balance");
  if (!words.some((word) => OTHER.test(word) || PART.test(word)) && (means.has("stock") || (subjects.length === 0 && words.some((word) => HOW_MUCH.test(word)) && words.some((word) => LEFT.test(word))))) subjects.push("stock");
  return { subjects, total: means.has("total") };
}
