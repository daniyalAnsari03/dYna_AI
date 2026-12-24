import type { Run } from "../registry.js";
import { money } from "../rules/money.js";
import { problem } from "../problems.js";
import { shortDay } from "../rules/dates.js";
import type { Role, Section } from "../rules/roles.js";
import { BusinessProblem, type Mine, type Product, type Purchase, type Sale } from "../store.js";
import type { View } from "../views.js";
import { personForModel, remember, supplierForModel } from "./shared.js";

/** What several tools read in the same way. Not in a file of tools: there, everything that is exported is a tool. */

export const WRONG_DAYS = problem("wrong_dates", "These days are not a valid range.", "Work the days out again from today's date in the facts.");
export const daysOf = (from: string, to: string) => (from === to ? shortDay(from) : `${shortDay(from)} to ${shortDay(to)}`);

/** One of these sections is on, and the role is one of these. */
export const sees = ({ me, shop }: Mine, roles: readonly Role[], sections: readonly Section[]): boolean =>
  roles.includes(me.role) && sections.some((section) => shop.sections.includes(section));
export const BUYING: [readonly Role[], readonly Section[]] = [["owner", "manager", "accounts"], ["purchases", "suppliers"]];

/** One purchase, or null when it is not there. */
export async function openPurchase(run: Run, no: number): Promise<Purchase | null> {
  try {
    const bill = await run.shop.purchase(no);
    remember(run, bill.items.map((item) => ({ id: item.product_id, name: item.name })));
    remember(run, [{ id: bill.person.id, name: `${bill.person.name} (supplier)` }]);
    return bill;
  } catch (error) {
    if (error instanceof BusinessProblem && error.code === "not_found") return null;
    throw error;
  }
}

/** A purchase as the model reads it. */
export const purchaseForModel = (bill: Purchase) => ({
  purchase_no: bill.no, is: bill.cancelled ? "a cancelled purchase" : bill.kind === "return" ? `a return to the supplier, of purchase ${bill.of_purchase}` : "a purchase",
  day: bill.day, bill_no_of_the_supplier: bill.bill_no, supplier: supplierForModel(bill.person), entered_by: bill.by,
  lines: bill.items.map((item) => ({
    product_id: item.product_id, name: item.name, qty: item.qty, unit: item.unit, buy_price: item.price, discount: item.discount, amount: item.net, expiry: item.expiry,
    ...(item.returned_qty > 0 ? { went_back_in_base_units: item.returned_qty } : {}),
  })),
  goods: bill.subtotal, extra_cost: bill.extra_cost, tax: bill.tax, total: bill.total, sent_back_value: bill.returned, still_open: bill.open,
  note: bill.note, has_photo: bill.photo, cancel_reason: bill.cancel_reason, returns: bill.returns, payments: bill.payments,
});

/** One sale, or null when it is not there for this person. */
export async function openSale(run: Run, no: number): Promise<Sale | null> {
  try {
    const sale = await run.shop.sale(no);
    remember(run, sale.items.map((item) => ({ id: item.product_id, name: item.name })));
    if (sale.person !== null) remember(run, [{ id: sale.person.id, name: `${sale.person.name} (customer)` }]);
    return sale;
  } catch (error) {
    if (error instanceof BusinessProblem && error.code === "not_found") return null;
    throw error;
  }
}

/** A sale as the model reads it. */
export const saleForModel = (sale: Sale) => ({
  sale_no: sale.no, is: sale.cancelled ? "a cancelled sale" : sale.kind === "return" ? `a return of sale ${sale.of_sale}` : "a sale", day: sale.day,
  customer: sale.person === null ? null : personForModel(sale.person), sold_by: sale.by,
  lines: sale.items.map((item) => ({
    product_id: item.product_id, name: item.name, qty: item.qty, unit: item.unit, price: item.price, discount: item.discount,
    // in base units
    ...(item.returned_qty > 0 ? { came_back_in_base_units: item.returned_qty } : {}),
  })),
  before_discount: sale.subtotal, bill_discount: sale.bill_discount, total: sale.total, returned_value: sale.returned, still_open: sale.open,
  due_on: sale.due_on, note: sale.note, cancel_reason: sale.cancel_reason, returns: sale.returns, payments: sale.payments,
});

/** What the shop owes its suppliers; null for a role or a shop without them. */
export async function toPay({ shop, mine }: Pick<Run, "shop" | "mine">) {
  if (!sees(mine, ...BUYING)) return null;
  const { owed, total } = await shop.suppliers(null, true, 1, 0);
  return {
    tile: { label: "To pay", value: money(owed, mine.shop.currency), note: total === 0 ? null : `${total} ${total === 1 ? "supplier" : "suppliers"}` },
    data: { we_owe_suppliers_in_total: owed, suppliers_we_owe: total },
  };
}

/** Today's sales, what customers owe and what the shop owes, as far as the role sees them. */
export async function salesToday({ shop, mine }: Pick<Run, "shop" | "mine">, today: string) {
  const own = mine.me.role === "salesman";
  const [day, customers, pay] = await Promise.all([
    shop.sales({ from: today, to: today, person: null, state: "all", limit: 1, offset: 0 }), own ? null : shop.customers(null, true, 1, 0), toPay({ shop, mine }),
  ]);
  const { currency } = mine.shop;
  const tiles: Extract<View, { type: "dashboard" }>["tiles"] = [
    { label: own ? "My sales today" : "Sales today", value: money(day.sum, currency), note: day.open > 0 ? `${money(day.open, currency)} not paid yet` : null },
    ...(customers === null ? [] : [{ label: "Customers owe", value: money(customers.owed, currency), note: customers.total === 0 ? null : `${customers.total} ${customers.total === 1 ? "customer" : "customers"}` }]),
    ...(pay === null ? [] : [pay.tile]),
  ];
  return {
    tiles,
    data: {
      [own ? "own_sales_today" : "sales_today"]: day.sum, of_that_not_paid_yet: day.open,
      ...(customers === null ? {} : { customers_owe_in_total: customers.owed, customers_who_owe: customers.total }),
      ...pay?.data,
    },
  };
}

export type Order = "name" | "price_low" | "price_high" | "stock_low" | "stock_high";

/** By retail price or stock; a product without a price stands at the end in both directions. */
export function sorted(rows: readonly Product[], order: Order): Product[] {
  if (order === "name") return [...rows];
  const figure = (row: Product) => (order.startsWith("price") ? row.retail : row.stock);
  const way = order.endsWith("_low") ? 1 : -1;
  return [...rows].sort((a, b) => {
    const [x, y] = [figure(a), figure(b)];
    if (x === null || y === null) return (x === null ? 1 : 0) - (y === null ? 1 : 0);
    return (x - y) * way || a.name.localeCompare(b.name);
  });
}

export function countByCategory(rows: readonly Product[]): { category: string | null; products: number }[] {
  const counts = new Map<string | null, number>();
  for (const { category } of rows) counts.set(category, (counts.get(category) ?? 0) + 1);
  // products without a category stand last
  return [...counts].map(([category, products]) => ({ category, products }))
    .sort((a, b) => (a.category === null ? 1 : 0) - (b.category === null ? 1 : 0) || b.products - a.products);
}
