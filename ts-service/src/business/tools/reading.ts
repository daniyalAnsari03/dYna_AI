import type { Run } from "../registry.js";
import { money } from "../rules/money.js";
import { BusinessProblem, type Product, type Sale } from "../store.js";
import type { View } from "../views.js";
import { personForModel, remember } from "./shared.js";

/** What several tools read in the same way. Not in a file of tools: there, everything that is exported is a tool. */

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

/** Today's sales and what customers owe, as far as the role sees them. */
export async function salesToday({ shop, mine }: Pick<Run, "shop" | "mine">, today: string) {
  const own = mine.me.role === "salesman";
  const [day, customers] = await Promise.all([
    shop.sales({ from: today, to: today, person: null, state: "all", limit: 1, offset: 0 }), own ? null : shop.customers(null, true, 1, 0),
  ]);
  const { currency } = mine.shop;
  const tiles: Extract<View, { type: "dashboard" }>["tiles"] = [
    { label: own ? "My sales today" : "Sales today", value: money(day.sum, currency), note: day.open > 0 ? `${money(day.open, currency)} not paid yet` : null },
    ...(customers === null ? [] : [{ label: "Customers owe", value: money(customers.owed, currency), note: customers.total === 0 ? null : `${customers.total} ${customers.total === 1 ? "customer" : "customers"}` }]),
  ];
  return {
    tiles,
    data: {
      [own ? "own_sales_today" : "sales_today"]: day.sum, of_that_not_paid_yet: day.open,
      ...(customers === null ? {} : { customers_owe_in_total: customers.owed, customers_who_owe: customers.total }),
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
