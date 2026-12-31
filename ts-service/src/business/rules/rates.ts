import { problem, type Problem } from "../problems.js";
import { money } from "./money.js";

/**
 * What goods cost the customer. The rate always comes from the product (owner, 2026-12-31): nobody types or says
 * another one for a single sale or order. Less money is a discount on the bill, another rate is changed on the product.
 */

export type Sold = "retail" | "wholesale";
export type Rates = { retail: number | null; wholesale: number | null };
export const otherKind = (kind: Sold): Sold => (kind === "retail" ? "wholesale" : "retail");
const saved = (value: number | null | undefined): value is number => typeof value === "number" && value > 0;

/** Goods with one rate are sold at it, whichever was chosen; null when there is none. An empty rate and 0 are no rate. */
export function rateFor(goods: Rates, kind: Sold): { rate: number; kind: Sold } | null {
  const other = otherKind(kind);
  return saved(goods[kind]) ? { rate: goods[kind], kind } : saved(goods[other]) ? { rate: goods[other], kind: other } : null;
}
/** Is there something to choose? */
export const bothRates = (goods: Rates): boolean => saved(goods.retail) && saved(goods.wholesale);

export const noRate = (name: string, what: "product" | "set" = "product"): Problem => problem("no_price", `${name} has no rate. Add the rate on the ${what} first.`,
  "It cannot be sold, ordered or offered before that, also not at an amount that was said now. Say it in easy words. The owner or a manager can save its retail or wholesale rate: ask which of the two and how much, and make that card first.");

/** Another amount was said than the saved rate. value and usual are for the whole quantity. */
export function rateFixed({ name, rate, unit, value, usual, other }: { name: string; rate: string; unit: string; value: number; usual: number; /** the other saved rate is what was said */ other: Sold | null }, currency: string, what: "product" | "set" = "product"): Problem {
  const less = Math.round((usual - value) * 100) / 100;
  return problem("rate_fixed", `The rate of ${name} is ${rate} per ${unit}. It comes from the ${what} and cannot be changed here.${less > 0 ? " To take less, write a discount." : ""}`,
    `No card was made.${other === null ? "" : ` What was said is its ${other} rate: when the person means that rate, send price_kind ${other} and null in price.`} Say the saved rate and ask in ONE short question what they want.${
      less > 0 ? ` For their amount the discount is ${money(less, currency)}: after a yes send null in price and this amount as the discount, on the whole bill where the tool has bill_discount, otherwise on the line.` : ""} A new rate for everybody is a new selling rate of the product, a rate that one customer always gets is a special price; both are cards of their own.`);
}
/** These stop a card also when it was made before the rate was taken away. */
export const RATE_PROBLEMS: readonly string[] = ["no_price", "rate_fixed"];
