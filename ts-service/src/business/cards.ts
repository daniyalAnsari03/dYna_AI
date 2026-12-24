import { createHash } from "node:crypto";
import { monthName } from "./rules/dates.js";
import { money, qty, signed } from "./rules/money.js";
import type { Method } from "./inputs.js";
import type { DraftKind, SavedResult } from "./store.js";

/**
 * What a card shows. The server writes every word and figure of it, from the
 * same numbers that will be saved; the page and the model only show it.
 */

/** Old and new value of one field, or one plain value. */
export type Cell = string | { from: string; to: string };
export type Card = {
  /** the question of the card, for example "Save this product?" */
  title: string;
  /** what it is about, for example the name of the product */
  name: string | null;
  lines: { label: string; value: Cell }[];
  table: { columns: { label: string; number: boolean }[]; rows: Cell[][]; /** rows that are not drawn */ more: number } | null;
  total: { label: string; value: string } | null;
  warnings: string[];
};

export const emptyCard = (title: string, name: string | null = null): Card =>
  ({ title, name, lines: [], table: null, total: null, warnings: [] });

/** The same content always gives the same text, whatever the order of the keys. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** Allow sends this back: it proves which figures the person had on the screen. */
export const cardHash = (kind: DraftKind, payload: unknown, card: Card): string =>
  createHash("sha256").update(canonical({ kind, payload, card })).digest("hex");

export const change = (from: string, to: string): Cell => (from === to ? to : { from, to });
export const orDash = (value: number | null | undefined, write: (value: number) => string): string =>
  value === null || value === undefined ? "—" : write(value);

const plural = (count: number, one: string, many: string) => `${qty(count)} ${count === 1 ? one : many}`;

/** A way to pay and the place where that money is. */
export const METHOD_NAMES: Record<Method, string> = { cash: "cash", bank: "bank", easypaisa: "Easypaisa", jazzcash: "JazzCash", cheque: "cheques" };
export const upper = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** The line after Allow. Written here, never by the model. */
export function savedLine(kind: DraftKind, result: SavedResult | null): string {
  const name = result?.name ?? "";
  const count = result?.count ?? 0;
  switch (kind) {
    case "product": return result?.new === true ? `Saved. ${name} was added.` : `Saved. ${name} was changed.`;
    case "prices": return count === 1 ? `Saved. The price of ${name} was changed.` : `Saved. The prices of ${count} products were changed.`;
    case "adjust": return `Saved. ${name}: ${qty(result?.stock ?? 0)} ${result?.unit ?? ""} in stock now.`;
    case "count": return count === 1 ? `Saved. The count of ${name} was recorded.` : `Saved. The count of ${count} products was recorded.`;
    case "archive": return `Saved. ${name} is no longer in your products.`;
    case "import": return `Saved. ${plural(count, "product was", "products were")} added.`;
    case "customer": return result?.new === true ? `Saved. ${name} was added.` : `Saved. ${name} was changed.`;
    case "sale": return `Saved. This is sale ${result?.sale_no ?? ""}.`;
    case "sale_return": return `Saved. The goods of sale ${result?.of_sale ?? ""} are back in stock.`;
    case "sale_cancel": return `Saved. Sale ${result?.sale_no ?? ""} is cancelled.`;
    case "customer_payment": return `Saved. The payment of ${name} was recorded.`;
    case "supplier": return result?.new === true ? `Saved. ${name} was added.` : `Saved. ${name} was changed.`;
    case "purchase": return `Saved. This is purchase ${result?.purchase_no ?? ""}.`;
    case "purchase_return": return `Saved. The goods of purchase ${result?.of_purchase ?? ""} went back.`;
    case "purchase_cancel": return `Saved. Purchase ${result?.purchase_no ?? ""} is cancelled.`;
    case "supplier_payment": return `Saved. The payment to ${name} was recorded.`;
    case "expense": return `Saved. This is expense ${result?.expense_no ?? ""}.`;
    case "expense_cancel": return `Saved. Expense ${result?.expense_no ?? ""} is cancelled.`;
    case "money_move": return "Saved. The money was moved.";
    case "owner_money": return result?.new === true ? "Saved. The money the owner put in was recorded." : "Saved. The money the owner took out was recorded.";
    case "order": return `Saved. This is order ${result?.order_no ?? ""}.`;
    case "quotation": return `Saved. This is quotation ${result?.order_no ?? ""}.`;
    case "order_status": return result?.sale_no === undefined ? `Saved. Order ${result?.order_no ?? ""} is cancelled.` : `Saved. Order ${result.order_no ?? ""} is delivered. This is sale ${result.sale_no}.`;
    case "rate_list": return result?.gone === true ? `Saved. The price list ${name} was taken away.` : `Saved. The special prices of ${name} count from now on.`;
    case "area": return `Saved. The area ${name} was recorded.`;
    case "warehouse": return result?.new === true ? `Saved. ${name} was added.` : result?.gone === true ? `Saved. ${name} was taken away.` : `Saved. The place is called ${name} now.`;
    case "transfer": return `Saved. ${qty(count)} ${result?.unit ?? ""} of ${name} are in ${result?.to ?? "the other place"} now.`;
    case "employee": return result?.new === true ? `Saved. ${name} was added.` : `Saved. ${name} was changed.`;
    case "attendance": return count === 1 ? `Saved. The attendance of ${name} was recorded.` : `Saved. The attendance of ${count} people was recorded.`;
    case "staff_advance": return `Saved. The advance of ${name} was recorded. This is expense ${result?.expense_no ?? ""}.`;
    case "salary": return `Saved. The salary of ${name}${result?.month === undefined ? "" : ` for ${monthName(result.month)}`} is paid.`;
    case "salary_cancel": return `Saved. The salary of ${name}${result?.month === undefined ? "" : ` for ${monthName(result.month)}`} is cancelled.`;
    case "gst": return typeof result?.rate === "number" ? `Saved. From now on every bill names ${qty(result.rate)}% GST.` : "Saved. New bills have no GST.";
    case "day_closing": return name === "cash" ? "Saved. The counted cash was recorded." : `Saved. The balance of ${METHOD_NAMES[name as Method] ?? name} was recorded.`;
  }
}

export { money, qty, signed };
