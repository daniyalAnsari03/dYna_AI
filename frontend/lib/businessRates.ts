import { t } from "./businessWords";
import type { Kind } from "./business";

/** The rate of goods comes from the product. With one rate that one counts, without any they cannot be sold. */

export type RateKind = "retail" | "wholesale";
export type Rates = { retail: number | null; wholesale: number | null };

const saved = (value: number | null | undefined): value is number => typeof value === "number" && value > 0;
const otherKind = (kind: RateKind): RateKind => (kind === "retail" ? "wholesale" : "retail");

export function rateFor(goods: Rates, kind: RateKind): { rate: number; kind: RateKind } | null {
  const other = otherKind(kind);
  return saved(goods[kind]) ? { rate: goods[kind], kind } : saved(goods[other]) ? { rate: goods[other], kind: other } : null;
}
export const bothRates = (goods: Rates): boolean => saved(goods.retail) && saved(goods.wholesale);
/** Retail or wholesale is only asked where something on the bill has both. Before anything is chosen, both can still come. */
export const canChoose = (shop: Kind, goods: readonly Rates[]): boolean => shop === "both" && (goods.length === 0 || goods.some(bothRates));
export const noRate = (name: string, what: "product" | "set" = "product") => t`${name} has no rate. Add the rate on the ${what} first.`;
