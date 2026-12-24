/** Amounts and quantities: rounding in one place, one way of writing them. */

export const MAX_MONEY = 999_999_999;
export const MAX_QTY = 1_000_000;

export function round(value: number, places: number): number {
  const factor = 10 ** places;
  // 1.005 * 100 is 100.49999999999999 in a computer
  return Math.round((value + Math.sign(value) * Number.EPSILON * Math.abs(value) * 2) * factor) / factor;
}
export const roundMoney = (value: number) => round(value, 2);
export const roundCost = (value: number) => round(value, 4);
export const roundQty = (value: number) => round(value, 3);

const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const cents = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const amount = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });

export function money(value: number, currency: string): string {
  const rounded = roundMoney(value);
  const text = (Number.isInteger(rounded) ? whole : cents).format(Math.abs(rounded));
  return `${rounded < 0 ? "-" : ""}${currency === "PKR" ? "Rs" : currency} ${text}`;
}

export const qty = (value: number): string => amount.format(roundQty(value));
export const signed = (value: number): string => `${value > 0 ? "+" : ""}${qty(value)}`;
