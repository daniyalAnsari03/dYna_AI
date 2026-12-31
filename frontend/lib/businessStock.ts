import { t } from "./businessWords";
import { tsRequest } from "./api";
import { amount, cash, send, type Product, type ShownCard } from "./businessWork";
import { isThaan } from "./businessStyles";

/** The stock behind a product: each purchase rate with its thaans, and what open orders hold. */

export type Thaan = { id: string; gaz: number; lot: string; place_id: string | null; given_id: string | null; place: string | null; given: string | null };
/** One purchase rate, the oldest first; cost is missing for a role that may not see it, null when nobody wrote it. */
export type StockGroup = { qty: number; cost?: number | null; known: boolean; lots: { id: string; seq: number; loose: number }[]; thaans: Thaan[] };
export type StockPart = { stock: number; held: number; orders: { no: number; qty: number; name: string | null }[]; groups: StockGroup[] };
export type StockParts = Record<string, StockPart>;

/** id: one product, or a product with colours and sizes */
export const readStock = (id: string) => tsRequest<{ parts: StockParts }>(`/business/stock/${id}`);

const round = (value: number) => Math.round(value * 1000) / 1000;
export const sum = (list: readonly number[]) => round(list.reduce((all, one) => all + one, 0));
export const looseOf = (group: StockGroup) => sum(group.lots.map((lot) => lot.loose));

/** "Old stock", "New stock"; nothing while there is only one rate */
export const stockWord = (groups: readonly unknown[], at: number): "old" | "new" | null => (groups.length < 2 ? null : at === groups.length - 1 ? "new" : "old");


/** "Old stock, Rs 500", "Rs 500", "Purchase rate not written" */
export function groupTitle(groups: readonly StockGroup[], at: number, currency: string): string {
  const word = stockWord(groups, at);
  const { cost } = groups[at]!;
  const name = word === null ? null : word === "new" ? t("New stock") : t("Old stock");
  const rate = cost === undefined ? null : cost === null ? (name === null ? t("Purchase rate not written") : t("purchase rate not written")) : cash(cost, currency);
  return [name, rate].filter((part) => part !== null).join(", ") || t("In stock");
}

/** "Rs 500", "Rs 500–550", "—"; null for a role that may not see it */
export function rateRange(product: Pick<Product, "cost">, part: StockPart | undefined, currency: string): string | null {
  const costs = (part?.groups ?? []).flatMap(({ cost }) => (typeof cost === "number" ? [cost] : []));
  if (costs.length === 0) return product.cost === undefined ? null : product.cost === null ? "—" : cash(product.cost, currency);
  const [low, high] = [Math.min(...costs), Math.max(...costs)];
  return low === high ? cash(low, currency) : `${cash(low, currency)}–${amount(high)}`;
}

export const thaanOf = (product: Pick<Product, "units">) => product.units.find((unit) => isThaan(unit.name)) ?? null;
/** Cloth: it has a unit thaan, or thaans are written for it. */
export const hasThaans = (product: Pick<Product, "units">, part: StockPart | undefined) => thaanOf(product) !== null || (part?.groups.some((group) => group.thaans.length > 0) ?? false);
/** What no order and no other shop holds; it can be below zero. */
export const freeOf = (product: Pick<Product, "stock" | "with_others">, part: StockPart) => round(product.stock - (product.with_others ?? 0) - part.held);

/** "Order 3, Example Store: 50 gaz"; orders of other salesmen only as a quantity */
export function heldLines(part: StockPart, unit: string): [string, string][] {
  const others = round(part.held - sum(part.orders.map((order) => order.qty)));
  return [
    ...part.orders.map((order): [string, string] => [order.name === null ? t`Order ${order.no}` : t`Order ${order.no}, ${order.name}`, `${amount(order.qty)} ${unit}`]),
    ...(others > 0 ? [[part.orders.length === 0 ? t("In open orders") : t("In other orders"), `${amount(others)} ${unit}`] as [string, string]] : []),
  ];
}

// ---------------------------------------------------------------- which goods leave

export type Choice = { product_id: string; which: "old" | "new" | null; rate: number | null; thaan_gaz: number | null; thaans: string[] | null };
/** The server needs to know which thaan is cut: of what, how much, and where it lies. */
export type StockQuestion = { product_id: string; name: string; unit: string; need: number; place: string | null; given: string[] | null; /** so many whole thaans; null when gaz were said */ count: number | null };
export const questionIn = (body: Readonly<Record<string, unknown>> | undefined): StockQuestion | null => {
  const about = body?.about as Partial<StockQuestion> | undefined;
  return typeof about?.product_id === "string" && typeof about.need === "number" ? (about as StockQuestion) : null;
};

/** The groups of the question, only with what may be cut there. */
export function choosable(part: StockPart, { place, given }: Pick<StockQuestion, "place" | "given">) {
  return part.groups.map((group, at) => ({
    at,
    thaans: group.thaans.filter((thaan) => thaan.place_id === place && (given === null ? thaan.given_id === null : thaan.given_id !== null && given.includes(thaan.given_id))),
    loose: looseOf(group),
  })).filter(({ thaans, loose }) => thaans.length > 0 || loose > 0);
}

// ---------------------------------------------------------------- the division

export type Division = { product_id: string; which: "old" | "new" | null; rate: number | null; each: null; thaans: number[] };
export const checkThaans = (requestId: string, items: Division[], again: boolean) =>
  send<{ card: ShownCard }>("/business/thaans", "POST", { request_id: requestId, items, again });

/** "25, 25, 20" as numbers; null when a word is no length */
export function readLengths(text: string): number[] | null {
  const parts = text.split(/[,;+\s]+/).filter((part) => part !== "");
  const numbers = parts.map(Number);
  return numbers.every((value) => Number.isFinite(value) && value > 0) ? numbers : null;
}
/** Whole thaans of the usual length, and the rest as one more: only a proposal that the person can change. */
export function proposed(loose: number, length: number): number[] {
  const whole = Math.min(500, Math.floor(loose / length + 1e-9));
  const rest = round(loose - whole * length);
  return [...Array<number>(whole).fill(length), ...(rest > 0 ? [rest] : [])];
}
