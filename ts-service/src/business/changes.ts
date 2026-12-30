import { METHOD_NAMES } from "./cards.js";
import type { Method } from "./inputs.js";
import { monthName, shortDay } from "./rules/dates.js";
import { money, qty } from "./rules/money.js";
import type { Change } from "./store.js";

/** The change record in words, for reports and for the model. */

type Details = Record<string, unknown>;
type Cash = (value: unknown) => string;
const text = (value: unknown) => (typeof value === "string" ? value : "");
const count = (value: unknown) => (typeof value === "number" ? qty(value) : "—");
const role = (value: unknown) => (text(value) === "" ? "" : `as ${text(value)}`);
const place = (value: unknown) => METHOD_NAMES[text(value) as Method] ?? text(value);

function items(details: Details, write: (item: Details) => string): string {
  const list = (Array.isArray(details.items) ? details.items : []) as Details[];
  return `${list.slice(0, 3).map(write).join("; ")}${list.length > 3 ? ` and ${list.length - 3} more` : ""}`;
}
function prices(item: Details, cash: Cash): string {
  const parts = ["retail", "wholesale"].flatMap((which) => {
    const value = item[which] as { from?: unknown; to?: unknown } | null | undefined;
    return typeof value === "object" && value !== null ? [`${which} ${cash(value.from)} to ${cash(value.to)}`] : [];
  });
  return [text(item.name), ...parts].join(" ");
}
function counted({ difference }: Details, cash: Cash): string {
  if (typeof difference !== "number") return "first count";
  return difference === 0 ? "no difference" : `${cash(Math.abs(difference))} ${difference < 0 ? "missing" : "too much"}`;
}

const named = (what: string): [string, (details: Details) => string[]] => [what, (d) => [text(d.name)]];
/** An OK is about a low price, about udhaar above the limit of a customer, or both. */
const asked = (d: Details, cash: Cash) => [text(d.name), ...(typeof d.percent === "number" ? [`${count(d.percent)}% less`] : []),
  ...(typeof d.owed === "number" ? [`to pay ${cash(d.owed)}, limit ${cash(d.credit_limit)}`] : [])];
/** action: what happened, and how its details are written */
const WORDS: Record<string, [string, (details: Details, cash: Cash) => string[]]> = {
  "shop.created": named("Created the business"),
  "shop.updated": ["Changed the business settings", (d) => [Object.keys(d).join(", ")]],
  "member.limit": ["Changed a discount limit", (d) => [text(d.name), `${typeof d.from === "number" ? `${count(d.from)}%` : "no limit"} to ${typeof d.to === "number" ? `${count(d.to)}%` : "no limit"}`]],
  "check.seen": ["Checked a sale", (d) => [`sale ${count(d.no)}`]],
  "ask.allowed": ["Gave an OK", asked],
  "ask.refused": ["Did not give an OK", asked],
  "invite.created": ["Added a person to the team", (d) => [text(d.name), role(d.role)]],
  "invite.renewed": named("Made a new team link"),
  "invite.cancelled": named("Cancelled a team link"),
  "member.joined": ["Joined the business", (d) => [role(d.role)]],
  "member.role_changed": ["Changed a job", (d) => [text(d.name), `${text(d.from)} to ${text(d.to)}`]],
  "member.removed": named("Removed a person"),
  "product.created": named("Added a product"),
  "product.updated": named("Changed a product"),
  "product.archived": named("Removed a product from the list"),
  "set.created": named("Made a set"),
  "set.updated": named("Changed a set"),
  "set.removed": named("Removed a set"),
  "prices.changed": ["Changed prices", (d, cash) => [items(d, (item) => prices(item, cash))]],
  "stock.adjusted": ["Changed the stock", (d) => [text(d.name), `${count(d.from)} to ${count(d.to)} ${text(d.unit)}`, text(d.reason).replaceAll("_", " ")]],
  "stock.counted": ["Counted stock", (d) => [items(d, (item) => `${text(item.name)} ${count(item.from)} to ${count(item.to)}`)]],
  "products.imported": ["Added products from Excel", (d) => [`${count(d.count)} products`, text(d.file)]],
  "customer.created": named("Added a customer"),
  "customer.updated": named("Changed a customer"),
  "customer.paid": ["Saved a payment from a customer", (d, cash) => [text(d.name), cash(d.amount)]],
  "sale.created": ["Made a sale", (d, cash) => [`sale ${count(d.no)}`, text(d.name), cash(d.total)]],
  "sale.returned": ["Took goods back", (d, cash) => [`from sale ${count(d.sale_no)}`, cash(d.total)]],
  "sale.due": ["Changed a payment day", (d) => [`sale ${count(d.no)}`, text(d.day) === "" ? "no day" : shortDay(text(d.day))]],
  "payment.cancelled": ["Cancelled a payment", (d, cash) => [text(d.name), cash(d.amount), text(d.reason)]],
  "customer.removed": named("Removed a customer from the list"),
  "supplier.removed": named("Removed a supplier from the list"),
  "sale.cancelled": ["Cancelled a sale", (d, cash) => [`sale ${count(d.no)}`, cash(d.total), text(d.reason)]],
  "order.created": ["Took an order", (d, cash) => [`order ${count(d.no)}`, text(d.name), cash(d.total)]],
  "order.delivered": ["Delivered an order", (d, cash) => [`order ${count(d.no)}`, `sale ${count(d.sale_no)}`, text(d.name), cash(d.bill_total ?? d.total)]],
  "order.linked": ["Linked an existing bill", (d) => [`order ${count(d.no)}`, `bill ${count(d.sale_no)}`, text(d.name)]],
  "order.cancelled": ["Cancelled an order", (d, cash) => [`order ${count(d.no)}`, text(d.name), cash(d.total)]],
  "given.out": ["Gave goods to show", (d) => [text(d.name), items(d, (item) => `${count(item.qty)} ${text(item.unit)} ${text(item.name)}`)]],
  "given.back": ["Goods came back from another shop", (d) => [text(d.name), items(d, (item) => `${count(item.qty)} ${text(item.unit)} ${text(item.name)}`)]],
  "given.sold": ["Goods given to show were sold", (d, cash) => [text(d.name), `sale ${count(d.sale_no)}`, cash(d.total)]],
  "quotation.created": ["Made a price offer", (d, cash) => [`price offer ${count(d.no)}`, text(d.name), cash(d.total)]],
  "rates.created": ["Made a price list", (d) => [text(d.name), `${count(d.prices)} prices`, `${count(d.customers)} customers`]],
  "rates.updated": ["Changed a price list", (d) => [text(d.name), `${count(d.prices)} prices`, `${count(d.customers)} customers`]],
  "rates.removed": named("Removed a price list"),
  "area.saved": ["Changed an area", (d) => [text(d.from) === "" || d.from === d.name ? text(d.name) : `${text(d.from)} to ${text(d.name)}`, text(d.seller) === "" ? "" : `looked after by ${text(d.seller)}`]],
  "supplier.created": named("Added a supplier"),
  "supplier.updated": named("Changed a supplier"),
  "supplier.paid": ["Paid a supplier", (d, cash) => [text(d.name), cash(d.amount)]],
  "purchase.created": ["Saved a supplier bill", (d, cash) => [`purchase ${count(d.no)}`, text(d.name), cash(d.total)]],
  "purchase.returned": ["Sent goods back to a supplier", (d, cash) => [`from purchase ${count(d.purchase_no)}`, cash(d.total)]],
  "purchase.cancelled": ["Cancelled a supplier bill", (d, cash) => [`purchase ${count(d.no)}`, cash(d.total), text(d.reason)]],
  "expense.created": ["Saved an expense", (d, cash) => [`expense ${count(d.no)}`, text(d.name), cash(d.total)]],
  "expense.cancelled": ["Cancelled an expense", (d, cash) => [`expense ${count(d.no)}`, text(d.name), cash(d.total), text(d.reason)]],
  "money.moved": ["Moved money", (d, cash) => [`${place(d.from)} to ${place(d.to)}`, cash(d.total)]],
  "owner.money_in": ["Saved money the owner put in", (d, cash) => [cash(d.total), place(d.name)]],
  "owner.money_out": ["Saved money the owner took out", (d, cash) => [cash(d.total), place(d.name)]],
  "warehouse.created": named("Added a place for goods"),
  "warehouse.renamed": ["Renamed a place for goods", (d) => [`${text(d.from)} to ${text(d.name)}`]],
  "warehouse.removed": named("Removed a place for goods"),
  "stock.transferred": ["Moved goods", (d) => [`${count(d.qty)} ${text(d.unit)} ${text(d.name)}`, `${text(d.from)} to ${text(d.to)}`]],
  "employee.created": named("Added a person to the staff"),
  "employee.updated": ["Changed a person of the staff", (d, cash) => [text(d.name), typeof d.to === "number" ? `salary ${cash(d.from)} to ${cash(d.to)}` : ""]],
  "employee.left": named("Saved the last day of a person"),
  "attendance.saved": ["Marked attendance", (d) => [text(d.day) === "" ? "" : shortDay(text(d.day)), d.count === 1 ? text(d.name) : `${count(d.count)} people`, typeof d.corrected === "number" && d.corrected > 0 ? `${count(d.corrected)} corrected` : ""]],
  "advance.given": ["Gave an advance", (d, cash) => [text(d.name), cash(d.total)]],
  "salary.paid": ["Paid a salary", (d, cash) => [text(d.name), text(d.month) === "" ? "" : monthName(text(d.month)), cash(d.total)]],
  "salary.cancelled": ["Cancelled a salary", (d, cash) => [text(d.name), text(d.month) === "" ? "" : monthName(text(d.month)), cash(d.total), text(d.reason)]],
  "gst.saved": ["Changed the GST rate", (d) => [`${typeof d.from === "number" ? `${count(d.from)}%` : "none"} to ${typeof d.to === "number" ? `${count(d.to)}%` : "none"}`]],
  "money.counted": ["Counted money", (d, cash) => [place(d.name), text(d.day) === "" ? "" : shortDay(text(d.day)), cash(d.total), counted(d, cash)]],
};

export function changeWords({ action, details }: Pick<Change, "action" | "details">, currency: string): { what: string; details: string } {
  const cash: Cash = (value) => (typeof value === "number" ? money(value, currency) : "—");
  const [what, write] = WORDS[action] ?? ["Made a change", () => []];
  return { what, details: write(details, cash).filter((part) => part !== "").join(", ") };
}
