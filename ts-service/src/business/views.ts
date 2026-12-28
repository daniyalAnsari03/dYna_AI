import { billRows } from "./rules/billRows.js";
import type { Card, Cell } from "./cards.js";
import { money, priceRange, qty, roundQty, signed } from "./rules/money.js";
import { partsText, partText } from "./rules/variants.js";
import { moment, shortDay } from "./rules/dates.js";
import {
  weOwe, type Customer, type Ledger, type LedgerRow, type Order, type OrderKind, type OrderRow, type Overview, type Product, type Purchase, type PurchaseRow, type Sale, type SaleRow,
  type StockHistory, type Style, type SupplierLedger, type SupplierLedgerRow, type RateList, type RateListRow,
} from "./store.js";

/**
 * Tables and dashboards of an answer. The server draws them from the rows of the
 * tool, so no figure on the screen passes through the model.
 */

export type Column = { label: string; number: boolean };
export type Mark = "low" | "out" | "expired" | null;
export type Tile = { label: string; value: string; note: string | null };
/** One series. columns stand for days or months, line for many of them, bars for names. */
export type Chart = { form: "columns" | "line" | "bars"; label: string; points: { label: string; value: number; text: string }[] };
export type View =
  | { type: "table"; title: string; note: string | null; columns: Column[]; rows: Cell[][]; marks: Mark[]; total: number }
  | {
    type: "dashboard"; title: string; note: string | null;
    tiles: Tile[];
    attention: { text: string; value: string; mark: Mark }[];
    chart?: Chart | null;
  }
  /** the rows hold the same figures, for reading them one by one */
  | { type: "chart"; title: string; note: string | null; chart: Chart; columns: Column[]; rows: string[][]; total: number }
  /** a file of a report of this chat; the page gets it from the server when the person presses Download */
  | { type: "report"; title: string; note: string | null; format: "excel" | "pdf"; chat: string; report: string; /** left out for a report without a table */ rows?: number }
  /** a bill, or the paper of an order or a quotation; the page gets it from the server when the person presses Download */
  | { type: "bill"; title: string; note: string | null; no: number; paper?: OrderKind; total?: string; /** still to pay */ due?: string; state?: "paid" | "cancelled" };

const stock = (product: Pick<Product, "stock" | "base_unit">) => `${qty(product.stock)} ${product.base_unit}`;
const price = (value: number | null | undefined, currency: string) => (value === null || value === undefined ? "—" : money(value, currency));
const mark = (state: Product["state"]): Mark => (state === "ok" ? null : state);

export function productTable(title: string, rows: readonly Product[], total: number, currency: string, note: string | null): View {
  // a role that may not see purchase prices has no such field
  const costs = rows.some((row) => row.cost !== undefined);
  return {
    type: "table", title, note, total,
    columns: [
      { label: "Product", number: false }, { label: "In stock", number: true },
      ...(costs ? [{ label: "Buy", number: true }] : []), { label: "Retail", number: true }, { label: "Wholesale", number: true },
    ],
    rows: rows.map((row) => [row.name, stock(row), ...(costs ? [price(row.cost, currency)] : []), price(row.retail, currency), price(row.wholesale, currency)]),
    marks: rows.map((row) => mark(row.state)),
  };
}

/** One row for each product; one in sizes and colours stands there once, with all it has. */
export function goodsTable(title: string, rows: readonly (Product | Style)[], total: number, currency: string, note: string | null): View {
  if (!rows.some((row) => "rows" in row)) return productTable(title, rows as Product[], total, currency, note);
  const all = rows.map((row) => ("rows" in row ? row.rows : [row]));
  const costs = all.some((parts) => parts.some((part) => part.cost !== undefined));
  const range = (parts: readonly Product[], which: "retail" | "wholesale" | "cost") => priceRange(parts.map((part) => part[which]), currency);
  return {
    type: "table", title, note, total,
    columns: [
      { label: "Product", number: false }, { label: "In stock", number: true },
      ...(costs ? [{ label: "Buy", number: true }] : []), { label: "Retail", number: true }, { label: "Wholesale", number: true },
    ],
    rows: rows.map((row, at) => {
      const parts = all[at]!;
      return ["rows" in row ? `${row.name}${title === "Products" ? "" : `: ${parts.map((part) => partText({ colour: part.colour ?? null, size: part.size ?? null }).replace(", ", " ")).join(", ")}`}` : row.name,
        `${qty(roundQty(parts.reduce((sum, part) => sum + part.stock, 0)))} ${parts[0]?.base_unit ?? ""}`.trim(),
        ...(costs ? [range(parts, "cost")] : []), range(parts, "retail"), range(parts, "wholesale")];
    }),
    marks: all.map((parts) => (parts.length === 0 ? null : parts.every((part) => part.state === "out") ? "out" : parts.some((part) => part.state !== "ok") ? "low" : null)),
  };
}

export function categoryTable(rows: readonly { category: string | null; products: number }[]): View {
  return {
    type: "table", title: "Categories", note: null, total: rows.length,
    columns: [{ label: "Category", number: false }, { label: "Products", number: true }],
    rows: rows.map((row) => [row.category ?? "No category", String(row.products)]),
    marks: rows.map(() => null),
  };
}

const LOOKUPS = ["Products", "Customers", "Suppliers", "Attendance"];
const textOf = (cell: Cell | undefined) => (cell === undefined ? "" : typeof cell === "string" ? cell : cell.from);

/**
 * What of the drawn tables the person really gets. The same table twice is one,
 * and a plain list that holds the subject of a card of this answer was only
 * read to make that card.
 */
export function wantedViews(views: readonly View[], cards: readonly Card[]): View[] {
  const subjects = new Set(cards.flatMap((card) => [card.name ?? "", ...(card.table?.rows ?? []).map((row) => textOf(row[0]))]).filter((name) => name !== ""));
  const seen = new Set<string>();
  return views.filter((view) => {
    const key = JSON.stringify(view);
    if (seen.has(key)) return false;
    seen.add(key);
    return !(view.type === "table" && LOOKUPS.includes(view.title) && view.rows.some((row) => subjects.has(textOf(row[0]))));
  });
}

export const REASONS: Record<string, string> = {
  opening: "Opening stock", received: "Goods came in", damaged: "Damaged", lost: "Lost", found: "Found",
  own_use: "Own use", expired: "Expired", count: "Stock count", sale: "Sale", sale_return: "Goods came back", sale_cancel: "Sale cancelled",
  purchase: "Purchase", purchase_return: "Sent back to the supplier", purchase_cancel: "Purchase cancelled",
};

export function historyTable(history: StockHistory, zone: string, note: string): View {
  return {
    type: "table", title: `${history.product.name}: stock history`, note, total: history.total,
    columns: [
      { label: "When", number: false }, { label: "What", number: false }, { label: "Change", number: true },
      { label: "Stock after", number: true }, { label: "By", number: false },
    ],
    rows: history.rows.map((row) => [
      moment(zone, new Date(row.at)), `${REASONS[row.reason] ?? row.reason}${row.note === null ? "" : `: ${row.note}`}`,
      signed(row.change), qty(row.stock_after), row.by,
    ]),
    marks: history.rows.map(() => null),
  };
}

/** The movements of a product in sizes and colours, each with its size and colour. */
export function styleHistoryTable(history: { name: string; total: number; rows: readonly (StockHistory["rows"][number] & { part: string })[] }, zone: string): View {
  return {
    type: "table", title: `${history.name}: stock history`, note: "", total: history.total,
    columns: [
      { label: "When", number: false }, { label: "Which", number: false }, { label: "What", number: false }, { label: "Change", number: true },
      { label: "Stock after", number: true }, { label: "By", number: false },
    ],
    rows: history.rows.map((row) => [
      moment(zone, new Date(row.at)), row.part, `${REASONS[row.reason] ?? row.reason}${row.note === null ? "" : `: ${row.note}`}`,
      signed(row.change), qty(row.stock_after), row.by,
    ]),
    marks: history.rows.map(() => null),
  };
}

export function overviewTiles(overview: NonNullable<Overview["stock"]>, currency: string): Tile[] {
  const tiles: Tile[] = [
    { label: "Products", value: qty(overview.products), note: null },
    { label: "Low stock", value: qty(overview.low), note: overview.out > 0 ? `${qty(overview.out)} out of stock` : null },
  ];
  if (overview.value !== undefined) {
    const unknown = overview.value_unknown ?? 0;
    tiles.push({
      label: "Stock value", value: money(overview.value, currency),
      note: unknown > 0 ? `without ${qty(unknown)} ${unknown === 1 ? "product" : "products"} with no buy price` : "at buy price",
    });
  }
  return tiles;
}

export type Attention = { text: string; value: string; mark: Mark; say?: string };
/** Of a product in sizes and colours it names the finished ones; the low ones only when nothing is finished. */
export const attention = (overview: NonNullable<Overview["stock"]>): Attention[] => overview.attention.map((row) => {
  if (row.parts === undefined) return { text: row.name, value: row.stock <= 0 ? "out of stock" : `${stock(row)} left`, mark: row.stock <= 0 ? "out" : "low" };
  const out = row.parts.filter((part) => part.stock <= 0);
  const text = `${row.name}: ${partsText(out.length > 0 ? out : row.parts)}`;
  return out.length > 0 ? { text, value: "finished", mark: "out", say: `${text} finished` } : { text, value: "almost finished", mark: "low" };
});

/** What somebody owes, or what the shop owes back. */
export const balanceText = (value: number, currency: string): string =>
  value < 0 ? `${money(-value, currency)} paid early` : money(value, currency);

export const saleState = (row: Pick<SaleRow, "kind" | "cancelled" | "open">, currency: string): string =>
  row.cancelled ? "Cancelled" : row.kind === "return" ? "Return" : row.open > 0 ? `${money(row.open, currency)} open` : "Paid";

export function saleTable(title: string, rows: readonly SaleRow[], total: number, currency: string, note: string): View {
  return {
    type: "table", title, note, total,
    columns: [
      { label: "Number", number: false }, { label: "Day", number: false }, { label: "Customer", number: false },
      { label: "Total", number: true }, { label: "State", number: false }, { label: "By", number: false },
    ],
    rows: rows.map((row) => [
      String(row.no), shortDay(row.day), row.person ?? "Without a name", money(row.kind === "return" ? -row.total : row.total, currency), saleState(row, currency), row.by,
    ]),
    marks: rows.map(() => null),
  };
}

export function saleView(sale: Sale, currency: string): View {
  const back = sale.kind === "return";
  const facts = [
    shortDay(sale.day), sale.person?.name ?? "Without a name", ...(back ? [`from sale ${sale.of_sale}`] : []),
    ...(sale.bill_discount > 0 ? [`discount ${money(sale.bill_discount, currency)}`] : []),
    ...(sale.exchange_of === undefined ? [] : [`exchange for goods of sale ${sale.exchange_of}`]),
    `total ${money(sale.total, currency)}`, ...(sale.tax_rate === null ? [] : [`with ${money(sale.tax, currency)} GST (${qty(sale.tax_rate)}%)`]), ...(sale.returned > 0 ? [`returned ${money(sale.returned, currency)}`] : []),
    ...(back ? [] : [saleState(sale, currency).replace(/^[CP]/, (letter) => letter.toLowerCase())]),
  ];
  return {
    type: "table", title: `${back ? "Return" : "Sale"} ${sale.no}`, note: facts.join(", "), total: sale.items.length,
    columns: [{ label: "Product", number: false }, { label: "Quantity", number: true }, { label: "Price", number: true }, { label: "Amount", number: true }],
    rows: billRows(sale.items,
      (item) => [item.name, `${qty(item.qty)} ${item.unit}`, money(item.price, currency), money(back ? item.net : item.qty * item.price - item.discount, currency)],
      (set) => [set.name, `${qty(set.qty)} set`, money(set.price, currency), money(set.qty * set.price, currency)],
      (item, name) => [name, `${qty(item.qty)} ${item.unit}`, "", ""]),
    marks: billRows(sale.items, () => [null], () => [null], () => [null]).map(() => null),
  };
}

export const LEDGER_WORDS: Record<LedgerRow["kind"], string> = {
  opening: "Old udhaar", sale: "Sale", payment: "Payment", return: "Goods came back", refund: "Money given back", cancel: "Sale cancelled",
};

export function ledgerTable(ledger: Ledger, currency: string, note: string): View {
  return {
    type: "table", title: `${ledger.person.name}: money history`, total: ledger.total,
    note: `${note}, ${balanceText(ledger.opening, currency)} at the start, ${balanceText(ledger.closing, currency)} at the end`,
    columns: [{ label: "Day", number: false }, { label: "What", number: false }, { label: "Amount", number: true }, { label: "Balance", number: true }],
    rows: ledger.rows.map((row) => [
      shortDay(row.day), `${LEDGER_WORDS[row.kind]}${row.sale_no === null ? "" : ` ${row.sale_no}`}${row.note === null ? "" : `: ${row.note}`}`,
      money(row.amount, currency), balanceText(row.balance, currency),
    ]),
    marks: ledger.rows.map(() => null),
  };
}

export const purchaseState = (row: Pick<PurchaseRow, "kind" | "cancelled" | "open">, currency: string): string =>
  row.cancelled ? "Cancelled" : row.kind === "return" ? "Return" : row.open > 0 ? `${money(row.open, currency)} open` : "Paid";

export function purchaseTable(title: string, rows: readonly PurchaseRow[], total: number, currency: string, note: string): View {
  return {
    type: "table", title, note, total,
    columns: [
      { label: "Number", number: false }, { label: "Day", number: false }, { label: "Supplier", number: false }, { label: "Bill", number: false },
      { label: "Total", number: true }, { label: "State", number: false },
    ],
    rows: rows.map((row) => [
      String(row.no), shortDay(row.day), row.person, row.bill_no ?? "—", money(row.kind === "return" ? -row.total : row.total, currency), purchaseState(row, currency),
    ]),
    marks: rows.map(() => null),
  };
}

export function purchaseView(bill: Purchase, currency: string): View {
  const back = bill.kind === "return";
  const facts = [
    shortDay(bill.day), bill.person.name, ...(back ? [`from purchase ${bill.of_purchase}`] : []), ...(bill.bill_no === null ? [] : [`bill ${bill.bill_no}`]),
    ...(bill.extra_cost > 0 ? [`delivery ${money(bill.extra_cost, currency)}`] : []), ...(bill.tax > 0 ? [`tax ${money(bill.tax, currency)}`] : []),
    `total ${money(bill.total, currency)}`, ...(bill.returned > 0 ? [`sent back ${money(bill.returned, currency)}`] : []),
    ...(back ? [] : [purchaseState(bill, currency).replace(/^[CP]/, (letter) => letter.toLowerCase())]),
  ];
  return {
    type: "table", title: `${back ? "Return to supplier" : "Purchase"} ${bill.no}`, note: facts.join(", "), total: bill.items.length,
    columns: [{ label: "Product", number: false }, { label: "Quantity", number: true }, { label: "Buy price", number: true }, { label: "Amount", number: true }],
    rows: bill.items.map((item) => [item.name, `${qty(item.qty)} ${item.unit}`, money(item.price, currency), money(item.net, currency)]),
    marks: bill.items.map(() => null),
  };
}

export const SUPPLIER_WORDS: Record<SupplierLedgerRow["kind"], string> = {
  opening: "Old money we had to pay", purchase: "Purchase", payment: "We paid", return: "Goods sent back", refund: "Money came back", cancel: "Purchase cancelled",
};

export function supplierLedgerTable(ledger: SupplierLedger, currency: string, note: string): View {
  return {
    type: "table", title: `${ledger.person.name}: money history`, total: ledger.total,
    note: `${note}, to pay at start ${balanceText(ledger.opening, currency)} , at end ${balanceText(ledger.closing, currency)}`,
    columns: [{ label: "Day", number: false }, { label: "What", number: false }, { label: "Amount", number: true }, { label: "We have to pay", number: true }],
    rows: ledger.rows.map((row) => [
      shortDay(row.day), `${SUPPLIER_WORDS[row.kind]}${row.purchase_no === null ? "" : ` ${row.purchase_no}`}${row.note === null ? "" : `: ${row.note}`}`,
      money(row.amount, currency), balanceText(row.balance, currency),
    ]),
    marks: ledger.rows.map(() => null),
  };
}

export function supplierTable(rows: readonly Customer[], total: number, currency: string): View {
  return {
    type: "table", title: "Suppliers", note: null, total,
    columns: [{ label: "Name", number: false }, { label: "Phone", number: false }, { label: "We have to pay", number: true }],
    rows: rows.map((row) => [row.name, row.phone ?? "—", balanceText(weOwe(row), currency)]),
    marks: rows.map(() => null),
  };
}

export function peopleTable(title: string, rows: readonly Customer[], total: number, currency: string): View {
  return {
    type: "table", title, note: null, total,
    columns: [{ label: "Name", number: false }, { label: "Phone", number: false }, { label: "Area", number: false }, { label: "Balance", number: true }],
    rows: rows.map((row) => [row.name, row.phone ?? "—", row.area ?? "—", balanceText(row.balance, currency)]),
    marks: rows.map(() => null),
  };
}

export const ORDER_NAMES: Record<OrderKind, string> = { order: "Order", quotation: "Price offer" };

export const orderState = (row: Pick<OrderRow, "state" | "sale_no">): string =>
  row.state === "delivered" ? `Delivered, sale ${row.sale_no}` : row.state === "cancelled" ? "Cancelled" : "Open";

/** "10 piece Mug, 2 carton Cup and 3 more" */
const goodsText = ({ items, lines }: Pick<OrderRow, "items" | "lines">): string => {
  const shown = items.slice(0, 3).map((item) => `${qty(item.qty)} ${item.unit} ${item.name}`).join(", ");
  return lines > 3 ? `${shown} and ${lines - 3} more` : shown;
};

export function orderTable(title: string, kind: OrderKind, rows: readonly OrderRow[], total: number, currency: string, note: string | null): View {
  return {
    type: "table", title, note, total,
    columns: [
      { label: "Number", number: false }, { label: "Customer", number: false }, { label: "Goods", number: false },
      { label: kind === "order" ? "Wanted on" : "Valid until", number: false }, { label: "Total", number: true }, ...(kind === "order" ? [{ label: "State", number: false }] : []),
    ],
    rows: rows.map((row) => [
      String(row.no), row.person ?? "Without a name", goodsText(row), row.for_day === null ? "—" : shortDay(row.for_day), money(row.total, currency), ...(kind === "order" ? [orderState(row)] : []),
    ]),
    marks: rows.map(() => null),
  };
}

export function orderView(order: Order, currency: string): View {
  const facts = [
    shortDay(order.day), order.person?.name ?? "Without a name",
    ...(order.for_day === null ? [] : [`${order.kind === "order" ? "wanted on" : "valid until"} ${shortDay(order.for_day)}`]),
    `total ${money(order.total, currency)}`, ...(order.kind === "order" ? [orderState(order).toLowerCase()] : []),
  ];
  return {
    type: "table", title: `${ORDER_NAMES[order.kind]} ${order.no}`, note: facts.join(", "), total: order.items.length,
    columns: [{ label: "Product", number: false }, { label: "Quantity", number: true }, { label: "Price", number: true }, { label: "Amount", number: true }],
    rows: billRows(order.items,
      (item) => [item.name, `${qty(item.qty)} ${item.unit}`, money(item.price, currency), money(item.net, currency)],
      (set) => [set.name, `${qty(set.qty)} set`, money(set.price, currency), money(set.qty * set.price, currency)],
      (item, name) => [name, `${qty(item.qty)} ${item.unit}`, "", ""]),
    marks: billRows(order.items, () => [null], () => [null], () => [null]).map(() => null),
  };
}

export function rateTable(list: RateList, currency: string): View {
  const names = list.people.map((row) => row.name);
  return {
    type: "table", title: `Special prices: ${list.name}`, total: list.items.length,
    note: names.length === 0 ? "for nobody yet" : `for ${names.length <= 5 ? names.join(", ") : `${names.length} customers`}`,
    columns: [{ label: "Product", number: false }, { label: "Special", number: true }, { label: "Retail", number: true }, { label: "Wholesale", number: true }],
    rows: list.items.map((item) => [`${item.name} (${item.base_unit})`, price(item.price, currency), price(item.retail, currency), price(item.wholesale, currency)]),
    marks: list.items.map(() => null),
  };
}

export function rateListTable(rows: readonly RateListRow[]): View {
  return {
    type: "table", title: "Price lists", note: null, total: rows.length,
    columns: [{ label: "Name", number: false }, { label: "Prices", number: true }, { label: "Customers", number: true }],
    rows: rows.map((row) => [row.name, qty(row.prices), qty(row.customers)]),
    marks: rows.map(() => null),
  };
}
