import { t } from "./businessWords";
import { amount, cash } from "./businessWork";

/** One line of goods in words, the same as on the card and on the bill. */

type Line = { qty: number; unit: string; base_qty: number; base_unit?: string };
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** "2 thaan (50 gaz)" */
export const countOf = ({ qty, unit, base_qty, base_unit }: Line): string =>
  base_unit === undefined || same(unit, base_unit) ? `${amount(qty)} ${unit}` : `${amount(qty)} ${unit} (${amount(base_qty)} ${base_unit})`;

/** "Rs 800 per gaz (wholesale)": for one of the smallest unit whenever that comes out even; then a second line says what one full thaan costs */
export function rateOf(item: Line & { price: number }, kind: "retail" | "wholesale" | null, currency: string): string {
  // an older server does not say what the unit is made of
  if (item.base_unit === undefined) return t`${cash(item.price, currency)} per ${item.unit}`;
  const base = item.base_unit;
  const one = Math.round(((item.price * item.qty) / item.base_qty) * 100) / 100;
  const even = Math.abs(one * item.base_qty - item.price * item.qty) < 0.005;
  const full = even && !same(item.unit, base) ? t`\n1 ${item.unit}: ${cash(item.price, currency)}` : "";
  return `${even ? t`${cash(one, currency)} per ${base}` : t`${cash(item.price, currency)} per ${item.unit}`}${kind === null ? "" : ` (${kind})`}${full}`;
}
