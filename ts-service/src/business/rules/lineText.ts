import { money, qty, roundMoney } from "./money.js";
import { unitKey } from "./units.js";

/** One line of goods in words, the same on a card, on the bill, on an order and in the chat. */

export type RateKind = "retail" | "wholesale" | "special" | "said";
const RATE_NAMES: Record<RateKind, string> = { retail: " (retail)", wholesale: " (wholesale)", special: " (special price)", said: "" };

/** "2 thaan (50 gaz)" */
export const countText = (count: number, unit: string, base: number, baseUnit: string, pieces?: number): string =>
  pieces !== undefined ? `${qty(pieces)} thaan (${qty(base)} ${baseUnit})`
    : unitKey(unit) === unitKey(baseUnit) ? `${qty(count)} ${unit}` : `${qty(count)} ${unit} (${qty(base)} ${baseUnit})`;
/** "Rs 800 per gaz (wholesale)": for one of the base unit whenever that comes out even; then a second line says what one full thaan, carton or box costs */
export function rateText(price: number, count: number, unit: string, base: number, baseUnit: string, rate: RateKind, currency: string): string {
  const one = (price * count) / base;
  const even = Math.abs(roundMoney(one) * base - price * count) < 0.005;
  const full = even && unitKey(unit) !== unitKey(baseUnit) ? `\n1 ${unit}: ${money(price, currency)}` : "";
  return `${even ? `${money(one, currency)} per ${baseUnit}` : `${money(price, currency)} per ${unit}`}${RATE_NAMES[rate]}${full}`;
}

export type SavedLine = { qty: number; unit: string; base_qty: number; price: number; base_unit?: string };
/** Of a line that is saved: the kind of price is the one of the whole sale. */
export const savedCount = (item: Pick<SavedLine, "qty" | "unit" | "base_qty" | "base_unit">): string =>
  countText(item.qty, item.unit, item.base_qty, item.base_unit ?? item.unit);
export const savedRate = (item: SavedLine, kind: "retail" | "wholesale" | null, currency: string): string =>
  item.base_unit === undefined ? money(item.price, currency) : rateText(item.price, item.qty, item.unit, item.base_qty, item.base_unit, kind ?? "said", currency);
