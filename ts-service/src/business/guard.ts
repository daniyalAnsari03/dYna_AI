/**
 * What an answer says about cards, held against what really happened in the run.
 * The model once wrote "the card is ready" after another agent had looked
 * something up and nobody had called a card tool. So the calls count, and only
 * the ones of the agent that answers.
 */

type Item = { type: string; rawItem?: unknown };

/** The tools that the answering agent called itself: everything after the last handoff. */
export function ownCalls(items: readonly Item[]): string[] {
  const start = items.map((item) => item.type).lastIndexOf("handoff_output_item");
  return items.slice(start + 1).flatMap((item) => {
    const name = item.type === "tool_call_item" ? (item.rawItem as { name?: unknown } | undefined)?.name : undefined;
    return typeof name === "string" ? [name] : [];
  });
}

/** What the tools of this run answered, as text. */
export const outputsOf = (items: readonly Item[]): string[] => items.flatMap((item) => {
  const output = item.type === "tool_call_output_item" ? (item.rawItem as { output?: unknown } | undefined)?.output : undefined;
  const text = typeof output === "string" ? output : (output as { text?: unknown } | undefined)?.text;
  return typeof text === "string" ? [text] : [];
});

/** Sentences, with the space and the line breaks after them. */
const sentences = (text: string): string[] => text.match(/[^.!?۔؟\n]+(?:[.!?۔؟]+(?=\s|$)|[.!?۔؟](?=\S)|\n|$)\s*/g) ?? [];

const NOT = /\b(?:no|not|none|never|without|cannot|\w+n['’]t|nahi|nahin|nahee|nai|nhi|baghair|bagair|bina)\b|نہیں|بغیر/i;
/** a question, an offer, or something that comes later or only under a condition */
const LATER = /[?؟]\s*$|\b(?:will|would|shall|if|when|agar|jab|hoga|banau?n(?:ga|gi)?|bana (?:doon|dun|du|sakta|sakti|sakte)|banega|ban jaye(?:ga)?|banane|chahiye)\b/i;
const CARD = /\bcards?\b|کارڈ/i;
const THERE = /\b(?:ready|here|below|above|screen|made|prepared|created|shown|check|press|tap|allow|confirm|review|tayy?ar|taiyaa?r|taiyy?ar|ban (?:gaya|gya|chuka|gaye)|bana (?:diya|dia|di|liya)|banaya|dikh\w*|dekh\w*|samne|saamne|neeche|upar|daba\w*|check)\b|تیار|بن گیا|بنا دیا|نیچے|دیکھ|دبا/i;
const SAVED = /\b(?:i|i['’]ve|i have|now|just)\b.{0,20}\b(?:saved|recorded|added|updated)\b|\b(?:has|have) been (?:saved|recorded|added|updated)\b|\b(?:save|saved|record|darj|add|update)\s+(?:kar|kr|ho)\s+(?:diya|dia|di|dya|diye|gaya|gya|gayi|gai|gaye|liya|li)\b|محفوظ (?:ہو گی|ہو گیا|کر دی)/i;

/** "The card is ready, but it is not saved yet" says two things. */
const parts = (sentence: string) => sentence.split(/[,;:—–]|\b(?:lekin|magar|but|and|aur|phir|then)\b/i);
const claims = (sentence: string, saved: boolean) => !LATER.test(sentence)
  && parts(sentence).some((part) => !NOT.test(part) && ((CARD.test(part) && THERE.test(part)) || (saved && SAVED.test(part))));

/** Does the answer say that a card is there, or (unless `saved` is false) that something was saved? */
export const claimsCard = (text: string, saved = true): boolean => sentences(text).some((sentence) => claims(sentence, saved));

/** The answer without the sentences that say so. */
export const withoutClaims = (text: string, saved = true): string => sentences(text).filter((sentence) => !claims(sentence, saved)).join("").trim();

/** Does the answer send the person to an agent of this chat, as if somebody else sat there? */
export const passesOn = (text: string): boolean =>
  /\b(?:sales?|stock|purchase|accounts?|reports?)\s+(?:team|department|desk|specialist|agent|section)\b/i.test(text) || /\b(?:team|department|specialist)\s+(?:se|ko)\s+(?:rabta|contact|kahen|pooch)/i.test(text);

const HOW_MANY = /\bkitn[aei]+\s+(?:\S+\s+)?(?:hai|hain|hy|hyn|h|he|hen|bacha|bache|bachi|para|pare|pari|reh|rah|baqi|baki|mojood|maujood)\b|\bhow many\b.*\b(?:left|there|in stock|have)\b|\bhow much\b.*\b(?:left|in stock)\b/i;
const MONEY_WORD = /\bk[aei]\s+kitn|\bkitn[aei]+\s+k[aei]\b|\b(?:rate|price|qe?e?mat|kimat|daam|dam|cost|rs|rupay|rupees|paise|paisa|udhaar|udhar|discount|munafa|kharcha|bill|sale)\b/i;
/** Asked for a quantity, answered with money only? "How much is there" was once read as "how much does it cost". */
export const pricedInstead = (said: string, answer: string): boolean =>
  HOW_MANY.test(said) && !MONEY_WORD.test(said) && /\b(?:rs|pkr)\b/i.test(answer) && !/\d/.test(answer.replace(/\b(?:rs|pkr)\.?\s*[\d,.]+/gi, "")) && !/[?؟]|khatam|\bnahi|\bnahin|\bout of stock|\bnone\b|\bno\b/i.test(answer);

/** Does the answer say that something cannot be done here? */
export const saysCannot = (text: string): boolean =>
  /\b(?:can ?not|can['’]t|could not|couldn['’]t|unable|not possible|impossible|not supported|no (?:tool|option|way)|mumkin nah\w+|(?:nah\w+|nhi|nai)\s+(?:\w+\s+){0,2}sak(?:t\w+|e|a|i)|sak(?:t\w+)\s+(?:nah\w+|nhi)|(?:tool|option|tareeqa|sahulat)\s+(?:\w+\s+){0,2}(?:nah\w+|nhi))\b|نہیں (?:\S+ )?سکت|ممکن نہیں/i.test(text);

/** Words of the app's own kitchen: names of tools and fields, and the parts of the prompt. */
const INSIDE = /`?\b[a-z]+(?:_[a-z0-9]+)+\b`?|\b(?:in|from|the|your|my)?\s*\b(?:facts|front desk|tool (?:answers?|calls?)|system prompt|hand-?offs?)\b(?:\s+(?:of this run|mein|main|me|mai|ke mutabiq|ke hisab se|se))?/gi;
/** Which of them the answer shows, except what the person or the shop wrote like that. */
export function insideWords(text: string, theirs: string): string[] {
  const known = theirs.toLowerCase();
  return [...new Set((text.match(INSIDE) ?? []).map((word) => word.trim()))].filter((word) => !known.includes(word.replace(/`/g, "").toLowerCase()));
}
export const withoutInside = (text: string, words: readonly string[]): string =>
  words.reduce((left, word) => left.split(word).join(""), text).replace(/[ \t]{2,}/g, " ").replace(/\(\s*\)/g, "").replace(/ +([.,;:!?])/g, "$1").trim();
