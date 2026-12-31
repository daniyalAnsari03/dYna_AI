import { t } from "./businessWords";
import { tsRequest } from "./api";
import { downloadFile, readFile, send as sendWith, type ShownCard } from "./businessWork";

/** Sales and customers of dYna Business: the shapes and the calls. Every figure comes finished from the server. */

export type Customer = {
  id: string;
  name: string;
  phone: string | null;
  area: string | null;
  credit_limit: number | null;
  /** above zero: owes the shop; below zero: paid in advance */
  balance: number;
  rev: number;
  /** the price list of this customer; a supplier has none */
  rate_list?: { id: string; name: string } | null;
};
export type SaleState = "all" | "unpaid" | "paid" | "cancelled";
export type SaleRow = {
  no: number;
  kind: "sale" | "return";
  day: string;
  person: string | null;
  total: number;
  open: number;
  due_on: string | null;
  cancelled: boolean;
  by: string;
};
export type SaleItem = {
  id: string;
  product_id: string;
  name: string;
  qty: number;
  unit: string;
  base_qty: number;
  base_unit?: string;
  price: number;
  discount: number;
  net: number;
  returned_qty: number;
  /** the line is part of a set, with its share of the price */
  set?: InSet;
  /** the product this size or colour belongs to */
  style_id?: string;
};
export type InSet = { id: string; no: number; name: string; qty: number; price: number };
export type Sale = {
  order_no?: number | null;
  no: number;
  kind: "sale" | "return";
  day: string;
  of_sale: number | null;
  price_kind: "retail" | "wholesale" | null;
  /** the sale whose goods came back when this one was made */
  exchange_of?: number;
  /** who allowed it above the limit of the seller */
  approver?: string | null;
  returns: number[];
  person: Customer | null;
  subtotal: number;
  bill_discount: number;
  total: number;
  returned: number;
  open: number;
  due_on: string | null;
  note: string | null;
  cancelled: boolean;
  cancel_reason: string | null;
  by: string;
  /** percent of GST inside the total; null when no rate was set that day */
  tax_rate: number | null;
  tax: number;
  items: SaleItem[];
  /** only for the owner and managers: which stock was sold; cost is null while a purchase rate is not known */
  stock?: { lines: SoldStock[]; cost: number | null };
};
export type SoldStock = { item_id: string; which: "old" | "new" | null; thaan: number | null; qty: number; cost: number | null; waiting: boolean };
export type LedgerKind = "opening" | "sale" | "payment" | "return" | "refund" | "cancel";
export type Ledger = {
  person: Customer;
  opening: number;
  closing: number;
  total: number;
  rows: { day: string; kind: LedgerKind; sale_no: number | null; amount: number; balance: number; note: string | null }[];
};
export type Page<T> = { total: number; rows: T[] };

export const METHODS = [
  { method: "cash", get label() { return t("Cash"); } },
  { method: "bank", get label() { return t("Bank"); } },
  { method: "easypaisa", label: "Easypaisa" },
  { method: "jazzcash", label: "JazzCash" },
  { method: "cheque", get label() { return t("Cheque"); } },
] as const;
export type Method = (typeof METHODS)[number]["method"];
export type SaleForm = {
  separate?: boolean;
  person_id: string | null;
  price_kind: "retail" | "wholesale";
  items: { product_id: string; qty: number; unit: string; price: number | null; discount: number | null }[];
  sets?: { set_id: string; colour: string | null; qty: number; price: number | null }[];
  bill_discount: number | null;
  /** null: all of it */
  paid: number | null;
  method: Method | null;
  due_on: string | null;
  date: string;
  note: string | null;
};
export type CustomerForm = { name: string; phone: string | null; area: string | null; credit_limit: number | null };

type Made = { card: ShownCard };
const send = (path: string, method: string, requestId: string, body: object) =>
  sendWith<Made>(path, method, { request_id: requestId, ...body });

export function listSales(query: { from: string; to: string; state: SaleState; offset: number }) {
  const params = new URLSearchParams({ from: query.from, to: query.to, state: query.state, limit: "50", offset: String(query.offset) });
  return tsRequest<Page<SaleRow> & { sum: number; open: number }>(`/business/sales?${params}`);
}
export const getSale = (no: number) => tsRequest<Sale>(`/business/sales/${no}`);
const billName = ({ no, kind }: Pick<Sale, "no" | "kind">) => `${kind === "return" ? "return" : "bill"}-${no}.pdf`;

export const downloadBill = (sale: Pick<Sale, "no" | "kind">) => downloadFile(`/business/sales/${sale.no}/bill`, billName(sale));

/** The bill as a file, for the share sheet. */
export const billFile = async (sale: Pick<Sale, "no" | "kind">) =>
  new File([await readFile(`/business/sales/${sale.no}/bill`)], billName(sale), { type: "application/pdf" });

export function listCustomers(query: { query: string; owing: boolean; offset: number; limit?: number }) {
  const params = new URLSearchParams({ query: query.query, owing: String(query.owing), limit: String(query.limit ?? 50), offset: String(query.offset) });
  return tsRequest<Page<Customer> & { owed: number }>(`/business/customers?${params}`);
}
export const getLedger = (id: string, timezone: string) =>
  tsRequest<Ledger>(`/business/customers/${id}/ledger?${new URLSearchParams({ timezone })}`);

/** These four only make the card. It is saved with its own Save button. */
export const checkSale = (requestId: string, form: SaleForm) => send("/business/sales", "POST", requestId, form);
export const checkReturn = (
  requestId: string,
  no: number,
  body: { items: { product_id: string; qty: number; unit: string }[]; refund: "cash" | "bank" | "credit"; note: string | null; date: string },
) => send(`/business/sales/${no}/return`, "POST", requestId, body);
export const checkExchange = (
  requestId: string,
  no: number,
  body: { back: { product_id: string; qty: number; unit: string }[]; out: SaleForm["items"]; settle: "money" | "credit"; method: Method; note: string | null; date: string },
) => send(`/business/sales/${no}/exchange`, "POST", requestId, body);
export const checkCancel = (requestId: string, no: number, body: { reason: string; date: string }) =>
  send(`/business/sales/${no}/cancel`, "POST", requestId, body);
export const checkPayment = (requestId: string, id: string, body: { amount: number; method: Method; date: string; note: string | null }) =>
  send(`/business/customers/${id}/payment`, "POST", requestId, body);

export const addCustomer = (requestId: string, form: CustomerForm, opening: number | null) =>
  send("/business/customers", "POST", requestId, { ...form, opening_balance: opening, date: today() });
export const editCustomer = (requestId: string, { id, rev }: Customer, form: CustomerForm) =>
  send(`/business/customers/${id}`, "PUT", requestId, { ...form, rev, date: today() });

// ---------------------------------------------------------------- days

/** YYYY-MM-DD on this device */
const dayOf = (date: Date) => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
export const today = () => dayOf(new Date());
export function daysAgo(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return dayOf(date);
}
/** "24 Dec 2026" */
export const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });

// ---------------------------------------------------------------- sets on a bill

/** A set is one row with its price; its products stand smaller below it. */
export function billRows<T extends { name: string; set?: InSet }>(items: readonly T[], plain: (item: T) => string[], head: (set: InSet) => string[], part: (item: T, name: string) => string[]): string[][] {
  return items.flatMap((item, at) => {
    if (item.set === undefined) return [plain(item)];
    return [...(items[at - 1]?.set?.no === item.set.no ? [] : [head(item.set)]), part(item, `${PART}${item.name}`)];
  });
}
export const PART = "· ";

// ---------------------------------------------------------------- returns

export type Returnable = { product_id: string; name: string; unit: string; left: number };

/** What can still come back from a sale, or go back to a supplier, one entry per product, in the unit of the bill. */
export function returnable(bill: { items: readonly Pick<SaleItem, "product_id" | "name" | "qty" | "unit" | "base_qty" | "returned_qty">[] }): Returnable[] {
  const found = new Map<string, Returnable & { size: number }>();
  for (const item of bill.items) {
    const base = item.base_qty - item.returned_qty;
    const entry = found.get(item.product_id) ?? { product_id: item.product_id, name: item.name, unit: item.unit, left: 0, size: item.base_qty / item.qty };
    entry.left = Math.round((entry.left + base / entry.size) * 1000) / 1000;
    found.set(item.product_id, entry);
  }
  return [...found.values()].filter((entry) => entry.left > 0).map(({ product_id, name, unit, left }) => ({ product_id, name, unit, left }));
}
