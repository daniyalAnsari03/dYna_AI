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
  delivery?: { order: number; rate: "retail" | "wholesale"; /** the goods have only this rate, so there is nothing to choose */ fixed?: boolean };
  /** the question of the card, for example "Save this product?" */
  title: string;
  /** what it is about, for example the name of the product */
  name: string | null;
  lines: { label: string; value: Cell }[];
  table: { columns: { label: string; number: boolean }[]; rows: Cell[][]; /** rows that are not drawn */ more: number } | null;
  total: { label: string; value: string } | null;
  warnings: string[];
  /** the colour of the goods in each row of the table, for the small box beside the name */
  colours?: (string | null)[];
  /** what the line after Allow names when it is about several: "Dohra Satan in 6 colours", "3 products"; older cards have only their number */
  goods?: string;
  /** what stays open on the bill when an advance of the customer pays a part of it; null when it pays all */
  open?: string | null;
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
export function savedLine(kind: DraftKind, result: SavedResult | null, goods?: string): string {
  const name = result?.name ?? "";
  const count = result?.count ?? 0;
  switch (kind) {
    case "product": return result?.new === true ? `Saved. ${name} was added.` : `Saved. ${name} was changed.`;
    case "prices": return count === 1 ? `Saved. The price of ${name} was changed.` : `Saved. The prices of ${goods ?? `${count} products`} were changed.`;
    case "style": return result?.new === true ? `Saved. ${name} was added.` : `Saved. ${name} was changed.`;
    case "set": return result?.gone === true ? `Saved. ${name} is removed from your sets.` : result?.new === true ? `Saved. ${name} was added.` : `Saved. ${name} was changed.`;
    case "exchange": return `Saved. The goods of sale ${result?.of_sale ?? ""} came back. Sale ${result?.sale_no ?? ""} is saved.`;
    case "adjust": return result?.count !== undefined ? `Saved. The stock of ${name} is changed.` : `Saved. ${name}: ${qty(result?.stock ?? 0)} ${result?.unit ?? ""} in stock now.`;
    case "count": return count === 1 ? `Saved. The count of ${name} is saved.` : `Saved. The count of ${goods ?? `${count} products`} is saved.`;
    case "archive": return `Saved. ${name} is removed from your products.`;
    case "import": return goods === undefined ? `Saved. ${plural(count, "product was", "products were")} added.` : `Saved. ${goods} added.`;
    case "customer": return result?.new === true ? `Saved. ${name} was added.` : `Saved. ${name} was changed.`;
    case "sale": return `Sale ${result?.sale_no ?? ""} is saved.`;
    case "sale_return": return `Saved. The goods of sale ${result?.of_sale ?? ""} are back in stock.`;
    case "sale_cancel": return `Saved. Sale ${result?.sale_no ?? ""} is cancelled.${result?.order_no === undefined ? "" : ` Order ${result.order_no} is open again.`}`;
    case "customer_payment": return `Saved. The payment of ${name} is saved.`;
    case "supplier": return result?.new === true ? `Saved. ${name} was added.` : `Saved. ${name} was changed.`;
    case "purchase": return `Purchase ${result?.purchase_no ?? ""} is saved.`;
    case "purchase_return": return `Saved. The goods of purchase ${result?.of_purchase ?? ""} went back.`;
    case "purchase_cancel": return `Saved. Purchase ${result?.purchase_no ?? ""} is cancelled.`;
    case "supplier_payment": return `Saved. The payment to ${name} is saved.`;
    case "expense": return `Expense ${result?.expense_no ?? ""} is saved.`;
    case "expense_cancel": return `Saved. Expense ${result?.expense_no ?? ""} is cancelled.`;
    case "money_move": return "Saved. The money was moved.";
    case "owner_money": return result?.new === true ? "Saved. The money the owner put in is saved." : "Saved. The money the owner took out is saved.";
    case "order": return `Order ${result?.order_no ?? ""} is saved.`;
    case "quotation": return `Price offer ${result?.order_no ?? ""} is saved.`;
    case "order_status": return result?.sale_no === undefined ? `Saved. Order ${result?.order_no ?? ""} is cancelled.` : `Saved. Order ${result.order_no ?? ""} is delivered as sale ${result.sale_no}.`;
    case "expenses": return `Saved. ${plural(count, "expense was", "expenses were")} saved.`;
    case "thaans": return `Saved. The stock of ${name} is divided into ${plural(count, "thaan", "thaans")}.`;
    case "buy_price": return `Saved. The purchase rate of ${name} was changed.`;
    case "sale_due": return `Saved. The payment day of sale ${result?.sale_no ?? ""} was changed.`;
    case "payment_cancel": return `Saved. The payment of ${name} is cancelled.`;
    case "person_archive": return `Saved. ${name} is off the list.`;
    case "check_seen": return count === 1 ? "Saved. The sale is marked as seen." : `Saved. ${count} sales are marked as seen.`;
    case "ask_answer": return result?.allowed === true ? `Allowed. ${name} can save the sale now.` : `Saved. The answer to ${name} is no.`;
    case "notice_settings": return "Saved. Your notifications were changed.";
    case "notices_read": return "Saved. The notifications are marked as read.";
    case "chat_delete": return `The chat ${name} was deleted.`;
    case "shop": return `Saved. The details of ${name} were changed.`;
    case "member": return result?.do === "remove" ? `Saved. ${name} is out of the team.` : result?.do === "role" ? `Saved. The job of ${name} was changed.` : `Saved. The discount limit of ${name} was changed.`;
    case "given_out": return `Saved. The goods are with ${name} now.`;
    case "given_sold": return `Saved. ${name} sold the goods. Sale ${result?.sale_no ?? ""} is saved.`;
    case "given_back": return `Saved. The goods came back from ${name}.`;
    case "rate_list": return result?.gone === true ? `Saved. The price list ${name} is removed.` : `Saved. The special prices of ${name} start now.`;
    case "area": return `Saved. The area ${name} is saved.`;
    case "warehouse": return result?.new === true ? `Saved. ${name} was added.` : result?.gone === true ? `Saved. ${name} is removed.` : `Saved. The place is called ${name} now.`;
    case "transfer": return `Saved. ${qty(count)} ${result?.unit ?? ""} of ${name} are in ${result?.to ?? "the other place"} now.`;
    case "employee": return result?.new === true ? `Saved. ${name} was added.` : `Saved. ${name} was changed.`;
    case "attendance": return count === 1 ? `Saved. Attendance of ${name} is marked.` : `Saved. Attendance of ${count} people is marked.`;
    case "staff_advance": return `Saved. The advance of ${name} is saved as expense ${result?.expense_no ?? ""}.`;
    case "salary": return `Saved. The salary of ${name}${result?.month === undefined ? "" : ` for ${monthName(result.month)}`} is paid.`;
    case "salary_cancel": return `Saved. The salary of ${name}${result?.month === undefined ? "" : ` for ${monthName(result.month)}`} is cancelled.`;
    case "gst": return typeof result?.rate === "number" ? `Saved. New bills will show ${qty(result.rate)}% GST.` : "Saved. New bills have no GST.";
    case "day_closing": return name === "cash" ? "Saved. The counted cash is saved." : `Saved. The money of ${METHOD_NAMES[name as Method] ?? name} is saved.`;
  }
}

export { money, qty, signed };
