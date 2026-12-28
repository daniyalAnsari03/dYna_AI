import { roundCost, roundMoney } from "./money.js";
import { findUnit, unitKey, type Units } from "./units.js";

/**
 * A price that was not said for the unit of the quantity: "2 thaan at 480 a gaz"
 * or "20 gaz for 9,500". The model passes the words; every sum is made here.
 */

/** the price is for the whole quantity */
export const TOTAL = "total";
export const isTotal = (per: string | null | undefined): boolean => per !== null && per !== undefined && unitKey(per) === TOTAL;

/** What the whole quantity costs; null when the product does not have this unit. */
export function valueOf(price: number, per: string, base: number, product: Units): number | null {
  if (isTotal(per)) return roundMoney(price);
  const unit = findUnit(product, per);
  return unit === null ? null : roundMoney((price * base) / unit.contains);
}

/** Purchase rate of one base unit; null when the product does not have this unit. */
export function costPerBase(cost: number, per: string | null | undefined, holds: number, base: number, product: Units): number | null {
  if (per === null || per === undefined) return roundCost(cost / holds);
  if (isTotal(per)) return base > 0 ? roundCost(cost / base) : null;
  const unit = findUnit(product, per);
  return unit === null ? null : roundCost(cost / unit.contains);
}

/**
 * The rate of one, so that quantity times rate less `rounding` is exactly the
 * value that was said. The rate goes up to the next paisa when it does not come
 * out even, and the difference is taken off again as rounding.
 */
export function rateOf(value: number, count: number): { price: number; rounding: number } {
  let price = roundMoney(value / count);
  if (roundMoney(price * count) < value) price = roundMoney(price + 0.01);
  return { price, rounding: roundMoney(roundMoney(price * count) - value) };
}
