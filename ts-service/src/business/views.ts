import type { Cell } from "./cards.js";
import { money, qty, signed } from "./rules/money.js";
import { moment } from "./rules/dates.js";
import type { Overview, Product, StockHistory } from "./store.js";

/**
 * Tables and dashboards of an answer. The server draws them from the rows of the
 * tool, so no figure on the screen passes through the model.
 */

export type Column = { label: string; number: boolean };
export type Mark = "low" | "out" | null;
export type View =
  | { type: "table"; title: string; note: string | null; columns: Column[]; rows: Cell[][]; marks: Mark[]; total: number }
  | {
    type: "dashboard"; title: string; note: string | null;
    tiles: { label: string; value: string; note: string | null }[];
    attention: { text: string; value: string; mark: Mark }[];
  };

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

export const REASONS: Record<string, string> = {
  opening: "Opening stock", received: "Goods came in", damaged: "Damaged", lost: "Lost", found: "Found",
  own_use: "Own use", expired: "Expired", count: "Stock count",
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

export function overviewTiles(overview: NonNullable<Overview["stock"]>, currency: string): Extract<View, { type: "dashboard" }>["tiles"] {
  const tiles: Extract<View, { type: "dashboard" }>["tiles"] = [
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

export const attention = (overview: NonNullable<Overview["stock"]>) => overview.attention.map((row) => ({
  text: row.name, value: row.stock <= 0 ? "out of stock" : `${stock(row)} left`, mark: (row.stock <= 0 ? "out" : "low") as Mark,
}));

export function overviewView(overview: NonNullable<Overview["stock"]>, currency: string, day: string): View {
  return { type: "dashboard", title: "Your business", note: day, tiles: overviewTiles(overview, currency), attention: attention(overview) };
}
