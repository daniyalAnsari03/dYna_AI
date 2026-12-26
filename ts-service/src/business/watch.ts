import { money, qty } from "./rules/money.js";
import type { Role } from "./rules/roles.js";
import type { Ask, Draft, Mine } from "./store.js";

/**
 * "Malik ki nazar" in words: a price below the normal one, and the OK of the
 * owner or a manager. Every figure comes from the database, which works it out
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

/** Nothing about the buy price: this is also read by a salesman. */
export function cutWarning({ kind, watch }: Pick<Draft, "kind" | "watch">, { shop }: Reader): string[] {
  if (!watch || watch.cut <= 0) return [];
  const sold = kind !== "order" && kind !== "quotation";
  return [`This is ${money(watch.cut, shop.currency)} (${percent(watch.percent)}) below the normal price.${sold ? " The owner will see it." : ""}`];
}

export function okFor({ state, watch, ask }: Pick<Draft, "state" | "watch" | "ask">, { me }: Reader): NeedsOk | null {
  const who = whoAnswers(me.role);
  const base = { id: ask?.id ?? null, who, until: ask?.until ?? "", left: ask?.left ?? 0, by: ask?.by ?? null };
  if (state === "denied" && ask?.state === "refused") return { ...base, state: "refused", say: `${ask.by ?? "The owner"} did not allow it.` };
  if (state !== "open" || !watch?.over) return null;
  // the prices went up after the yes: it was for less than this
  const now = ask === undefined || ask.state === "refused" || (ask.state === "allowed" && ask.cut < watch.cut) ? "needed" : ask.state;
  const say = {
    needed: `You can give ${percent(watch.limit ?? 0)} discount. This is ${percent(watch.percent)}. Ask ${who} first.`,
    waiting: `Waiting for ${who}.`,
    late: "The 10 minutes are over. You can ask again.",
    allowed: `${ask?.by ?? "The owner"} allowed it. Save it now.`,
  }[now];
  return { ...base, state: now, say };
}
