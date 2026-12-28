import { money, qty } from "./rules/money.js";
import type { Role } from "./rules/roles.js";
import type { Ask, Draft, Mine } from "./store.js";

/**
 * "Malik ki nazar" in words: a price below the normal one, udhaar above the limit
 * of a customer, and the OK of the owner or a manager. Every figure comes from the database, which works it out
 * again when the card is saved; nothing is decided here.
 */

/** needed: nobody was asked yet */
export type NeedsOk = Pick<Ask, "until" | "left" | "by"> & {
  state: "needed" | Ask["state"];
  id: string | null;
  /** who can answer: "the owner or a manager" */
  who: string;
  say: string;
};
type Reader = Pick<Mine, "shop" | "me">;

export const whoAnswers = (role: Role): string => (role === "manager" ? "the owner" : "the owner or a manager");
export const upperFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const percent = (value: number) => `${qty(value)}%`;

/** Nothing about the purchase rate: this is also read by a salesman. */
export function cutWarning({ kind, watch }: Pick<Draft, "kind" | "watch">, { shop }: Reader): string[] {
  if (!watch || watch.cut <= 0) return [];
  const sold = kind !== "order" && kind !== "quotation";
  return [`This is ${money(watch.cut, shop.currency)} (${percent(watch.percent)}) below the normal price.${sold ? " The owner will see it." : ""}`];
}

const creditText = ({ owed, limit }: { owed: number; limit: number }, currency: string) =>
  `This customer will owe ${money(owed, currency)}. The credit limit is ${money(limit, currency)}.`;

export function okFor({ state, watch, ask }: Pick<Draft, "state" | "watch" | "ask">, { me, shop }: Reader): NeedsOk | null {
  const who = whoAnswers(me.role);
  const base = { id: ask?.id ?? null, who, until: ask?.until ?? "", left: ask?.left ?? 0, by: ask?.by ?? null };
  if (state === "denied" && ask?.state === "refused") return { ...base, state: "refused", say: `${ask.by ?? "The owner"} did not allow it.` };
  if (state !== "open" || !watch?.over) return null;
  const { credit } = watch;
  // the prices or the balance went up after the question: it was for less than this
  const less = ask !== undefined && (ask.cut < watch.cut || (watch.price_over && ask.limit === null)
    || (credit !== null && (ask.owed === null || ask.credit_limit === null || ask.owed < credit.owed || ask.credit_limit > credit.limit)));
  const now = ask === undefined || ask.state === "refused" || (ask.state !== "late" && less) ? "needed" : ask.state;
  const why = [
    ...(watch.price_over ? [`You can give ${percent(watch.limit ?? 0)} discount. This is ${percent(watch.percent)}.`] : []),
    ...(credit === null ? [] : [creditText(credit, shop.currency)]),
  ].join(" ");
  const say = {
    needed: `${why} Ask ${who} first.`,
    waiting: `Waiting for ${who}.`,
    late: "The 10 minutes are over. You can ask again.",
    allowed: `${ask?.by ?? "The owner"} allowed it. Save it now.`,
  }[now];
  return { ...base, state: now, say };
}
