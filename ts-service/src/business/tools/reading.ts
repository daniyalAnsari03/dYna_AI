import { roundMoney } from "../rules/money.js";
import type { Run } from "../registry.js";
import { money } from "../rules/money.js";
import { problem } from "../problems.js";
import { shortDay } from "../rules/dates.js";
import type { Role, Section } from "../rules/roles.js";
import { monthProfit } from "../reports.js";
import { orderState } from "../views.js";
import { BusinessProblem, type Expense, type Mine, type Order as Paper, type OrderKind, type Product, type Purchase, type Sale, type SaleItem, type Style } from "../store.js";
import type { Tile } from "../views.js";
import { personForModel, remember, supplierForModel } from "./shared.js";

/** What several tools read in the same way. Not in a file of tools: there, everything that is exported is a tool. */

export const WRONG_DAYS = problem("wrong_dates", "These days are not a valid range.", "Work the days out again from today's date in the facts.");
/** "From the beginning" is sent as the year 2000: the person reads the first real day, never that one. */
export const daysOf = (from: string, to: string, days: readonly string[] = []) => {
  if (from >= "2015") return from === to ? shortDay(from) : `${shortDay(from)} to ${shortDay(to)}`;
  const first = [...days].sort()[0];
  return first === undefined || first === to ? `up to ${shortDay(to)}` : `${shortDay(first)} to ${shortDay(to)}`;
};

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

export const ORDERS: [readonly Role[], readonly Section[]] = [["owner", "manager", "salesman"], ["orders"]];
export const OFFERS: [readonly Role[], readonly Section[]] = [["owner", "manager", "salesman"], ["quotations"]];

/** One order or quotation, or null when it is not there for this person. */
export async function openOrder(run: Run, kind: OrderKind, no: number): Promise<Paper | null> {
  try {
    const order = await run.shop.order(kind, no);
    remember(run, order.items.map((item) => ({ id: item.product_id, name: item.name })));
    if (order.person !== null) remember(run, [{ id: order.person.id, name: `${order.person.name} (customer)` }]);
    return order;
  } catch (error) {
    if (error instanceof BusinessProblem && error.code === "not_found") return null;
    throw error;
  }
}
/** The set that a line belongs to; nothing for an ordinary line. */
const inSet = ({ set }: Pick<SaleItem, "set">) => (set === undefined ? {} : { part_of_set: `${set.qty} x ${set.name}`, price_of_one_set: set.price });
/** An order or a quotation as the model reads it. */
export const orderForModel = (order: Paper) => ({
  [`${order.kind}_no`]: order.no, is: order.kind === "order" ? `an order, ${orderState(order).toLowerCase()}` : "a price offer, nothing was sold with it", day: order.day,
  [order.kind === "order" ? "wanted_on" : "valid_until"]: order.for_day,
  customer: order.person === null ? "none: no customer name is written on it" : personForModel(order.person), written_by: order.by,
  lines: order.items.map((item) => ({ product_id: item.product_id, name: item.name, qty: item.qty, unit: item.unit, price: item.price, discount: item.discount, amount: item.net, ...inSet(item) })),
  total: order.total, note: order.note, ...(order.sale_no === null ? {} : { became_sale_no: order.sale_no }),
});

/** Open orders and how many are due; null for a role or a shop without them. */
async function openOrders({ shop, mine }: Pick<Run, "shop" | "mine">, today: string) {
  if (!sees(mine, ...ORDERS)) return null;
  const { total, due } = await shop.orders({ kind: "order", state: "open", person: null, today, limit: 1, offset: 0 });
  return {
    tile: { label: mine.me.role === "salesman" ? "My open orders" : "Open orders", value: String(total), note: due > 0 ? `${due} due today or late` : null },
    data: { open_orders: total, of_these_due_today_or_late: due },
  };
}

export const STAFF: [readonly Role[], readonly Section[]] = [["owner", "manager", "accounts"], ["salary"]];
export const PLACES: [readonly Role[], readonly Section[]] = [["owner", "manager", "salesman"], ["warehouse"]];
const DATED: [readonly Role[], readonly Section[]] = [["owner", "manager", "salesman"], ["expiry"]];
/** Goods are named when they expire within these days, unless somebody asks for others. */
export const SOON = 30;

/** Goods that expire soon; null for a role or a shop without them. */
async function expiresSoon({ shop, mine }: Pick<Run, "shop" | "mine">, today: string) {
  if (!sees(mine, ...DATED)) return null;
  const { total, expired } = await shop.expiring({ today, days: SOON, category: null, limit: 1, offset: 0 });
  return {
    tile: { label: "Expires soon", value: String(total), note: expired > 0 ? `${expired} expired already` : `within ${SOON} days` },
    data: { goods_that_expire_within_30_days: total, of_these_expired_already: expired },
  };
}

/** Where these products lie, for a shop with several places; the shop itself is always named. */
export async function liesIn({ shop, mine }: Pick<Run, "shop" | "mine">, products: readonly Pick<Product, "id">[]): Promise<(id: string) => Record<string, unknown>> {
  if (products.length === 0 || !sees(mine, ...PLACES)) return () => ({});
  const places = await shop.productPlaces(products.map((product) => product.id));
  return (id) => ({ lies_in: Object.fromEntries((places[id] ?? []).map((place) => [place.name, place.qty])) });
}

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
  ...(sale.exchange_of === undefined ? {} : { made_by_an_exchange_of_sale: sale.exchange_of }),
  customer: sale.person === null ? null : personForModel(sale.person), sold_by: sale.by,
  lines: sale.items.map((item) => ({
    product_id: item.product_id, name: item.name, qty: item.qty, unit: item.unit, price: item.price, discount: item.discount,
    ...inSet(item),
    // in base units
    ...(item.returned_qty > 0 ? { came_back_in_base_units: item.returned_qty } : {}),
  })),
  ...(sale.tax_rate === null ? {} : { gst_percent: sale.tax_rate, gst_inside_the_total: sale.tax }),
  before_discount: sale.subtotal, bill_discount: sale.bill_discount, total: sale.total, returned_value: sale.returned, still_open: sale.open,
  ...(sale.approver == null ? {} : { lower_price_allowed_by: sale.approver }),
  // the database gives this to the owner and managers only
  ...(sale.stock === undefined || sale.cancelled ? {} : {
    stock_that_went_out: sale.stock.lines.map((line) => ({
      product: sale.items.find((item) => item.id === line.item_id)?.name ?? null, qty: line.qty, purchase_rate: line.cost,
      ...(line.which === null ? {} : { which: `${line.which} stock` }), ...(line.thaan === null ? {} : { from_a_thaan_of: line.thaan }),
    })),
    profit: sale.stock.cost === null ? "not known, a purchase rate is missing" : roundMoney(sale.total - sale.returned - sale.stock.cost),
  }),
  due_on: sale.due_on, note: sale.note, cancel_reason: sale.cancel_reason, returns: sale.returns, payments: sale.payments,
});

/** What the shop owes its suppliers; null for a role or a shop without them. */
export async function toPay({ shop, mine }: Pick<Run, "shop" | "mine">) {
  if (!sees(mine, ...BUYING)) return null;
  const { owed, total } = await shop.suppliers(null, true, 1, 0);
  return {
    tile: { label: "Money to pay", value: money(owed, mine.shop.currency), note: total === 0 ? null : `${total} ${total === 1 ? "supplier" : "suppliers"}` },
    data: { we_owe_suppliers_in_total: owed, suppliers_we_owe: total },
  };
}

export const MONEY: [readonly Role[], readonly Section[]] = [["owner", "manager", "accounts"], ["cash"]];
export const SPENDING: [readonly Role[], readonly Section[]] = [["owner", "manager", "accounts"], ["expenses"]];

/** The cash in the drawer; null for a role or a shop without it. */
async function inCash({ shop, mine }: Pick<Run, "shop" | "mine">) {
  if (!sees(mine, ...MONEY)) return null;
  const cash = (await shop.balances()).accounts.find((account) => account.method === "cash")!;
  const { balance, last_count } = cash;
  return {
    tile: {
      label: "Cash", value: balance === null ? "Not set" : money(balance, mine.shop.currency),
      note: last_count === null ? "count it once to start" : `counted on ${shortDay(last_count.day)}`,
    },
    data: { cash_in_the_shop: balance ?? "not known, it was never counted" },
  };
}

/** One expense, or null when it is not there. */
export async function openExpense(run: Run, no: number): Promise<Expense | null> {
  try {
    return await run.shop.expense(no);
  } catch (error) {
    if (error instanceof BusinessProblem && error.code === "not_found") return null;
    throw error;
  }
}
/** An expense as the model reads it. */
export const expenseForModel = (row: Expense) => ({
  expense_no: row.no, is: row.cancelled ? "a cancelled expense" : "an expense", kind: row.category, amount: row.amount, paid_by: row.method, day: row.day,
  ...(row.staff === null ? {} : { this_was: row.staff.is === "advance" ? `an advance for ${row.staff.name}` : `the salary of ${row.staff.name} for ${row.staff.month}` }),
  note: row.note, entered_by: row.by, ...(row.cancelled ? { cancel_reason: row.cancel_reason } : {}),
});

/** Today's sales, what customers owe and what the shop owes, as far as the role sees them. */
export async function salesToday({ shop, mine }: Pick<Run, "shop" | "mine">, today: string) {
  const own = mine.me.role === "salesman";
  const { currency } = mine.shop;
  const [day, customers, pay, cash, profit, orders, dated] = await Promise.all([
    shop.sales({ from: today, to: today, person: null, state: "all", limit: 1, offset: 0 }), own ? null : shop.customers(null, true, 1, 0), toPay({ shop, mine }),
    inCash({ shop, mine }), mine.me.role === "owner" || mine.me.role === "manager" ? monthProfit({ shop, currency, today }) : null,
    openOrders({ shop, mine }, today), expiresSoon({ shop, mine }, today),
  ]);
  const tiles: Tile[] = [
    { label: own ? "My sales today" : "Sales today", value: money(day.sum, currency), note: day.open > 0 ? `${money(day.open, currency)} not paid yet` : null },
    ...(customers === null ? [] : [{ label: "Money to get", value: money(customers.owed, currency), note: customers.total === 0 ? null : `${customers.total} ${customers.total === 1 ? "customer" : "customers"}` }]),
    ...(pay === null ? [] : [pay.tile]),
    ...(profit === null ? [] : [profit.tile]),
    ...(cash === null ? [] : [cash.tile]),
    ...(orders === null ? [] : [orders.tile]),
    ...(dated === null ? [] : [dated.tile]),
  ];
  return {
    tiles,
    data: {
      [own ? "own_sales_today" : "sales_today"]: day.sum, of_that_not_paid_yet: day.open,
      ...(customers === null ? {} : { customers_owe_in_total: customers.owed, customers_who_owe: customers.total }),
      ...pay?.data, ...profit?.data, ...cash?.data, ...orders?.data, ...dated?.data,
    },
  };
}

export type Order = "name" | "price_low" | "price_high" | "stock_low" | "stock_high";

/** By retail rate or stock; a product without a price stands at the end in both directions. One in sizes counts with its lowest or highest price and all its stock. */
export function sorted<T extends Product | Style>(rows: readonly T[], order: Order): T[] {
  if (order === "name") return [...rows];
  const figure = (row: Product | Style) => {
    if (!("rows" in row)) return order.startsWith("price") ? row.retail : row.stock;
    if (!order.startsWith("price")) return row.rows.reduce((sum, part) => sum + part.stock, 0);
    const prices = row.rows.flatMap((part) => part.retail ?? []);
    return prices.length === 0 ? null : order === "price_low" ? Math.min(...prices) : Math.max(...prices);
  };
  const way = order.endsWith("_low") ? 1 : -1;
  return [...rows].sort((a, b) => {
    const [x, y] = [figure(a), figure(b)];
    if (x === null || y === null) return (x === null ? 1 : 0) - (y === null ? 1 : 0);
    return (x - y) * way || a.name.localeCompare(b.name);
  });
}

export function countByCategory(rows: readonly Pick<Product, "category">[]): { category: string | null; products: number }[] {
  const counts = new Map<string | null, number>();
  for (const { category } of rows) counts.set(category, (counts.get(category) ?? 0) + 1);
  // products without a category stand last
  return [...counts].map(([category, products]) => ({ category, products }))
    .sort((a, b) => (a.category === null ? 1 : 0) - (b.category === null ? 1 : 0) || b.products - a.products);
}
