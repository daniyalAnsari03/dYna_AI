import { tsRequest } from "./api";
import { today, type Customer, type Method, type Page, type SaleState } from "./businessSales";
import type { Goods } from "./businessStyles";
import { readPicture, send as sendWith, type ShownCard } from "./businessWork";

/** Supplier bills and suppliers of dYna Business: the shapes and the calls. Every figure comes finished from the server. */

/** balance below zero: the shop owes; above zero: it paid in advance */
export type Supplier = Pick<Customer, "id" | "name" | "phone" | "balance" | "rev">;
export type PurchaseRow = {
  no: number;
  kind: "purchase" | "return";
  day: string;
  person: string;
  bill_no: string | null;
  total: number;
  open: number;
  cancelled: boolean;
  by: string;
};
export type PurchaseItem = {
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
  expiry: string | null;
  returned_qty: number;
};
export type Purchase = {
  no: number;
  kind: "purchase" | "return";
  day: string;
  bill_no: string | null;
  of_purchase: number | null;
  returns: number[];
  person: Supplier;
  subtotal: number;
  extra_cost: number;
  tax: number;
  total: number;
  returned: number;
  open: number;
  note: string | null;
  photo: boolean;
  cancelled: boolean;
  cancel_reason: string | null;
  by: string;
  items: PurchaseItem[];
};
export type SupplierLedgerKind = "opening" | "purchase" | "payment" | "return" | "refund" | "cancel";
/** amounts and balances as "we owe" */
export type SupplierLedger = {
  person: Supplier;
  opening: number;
  closing: number;
  total: number;
  rows: { day: string; kind: SupplierLedgerKind; purchase_no: number | null; amount: number; balance: number; note: string | null }[];
};
export type PurchaseForm = {
  person_id: string;
  bill_no: string | null;
  date: string;
  items: {
    product_id: string | null;
    new_product: { name: string; category: string | null; retail: number | null; wholesale: number | null; size?: string | null; colour?: string | null } | null;
    qty: number;
    unit: string;
    cost: number;
    discount: number | null;
    expiry: string | null;
  }[];
  extra_cost: number | null;
  tax: number | null;
  /** null: all of it */
  paid: number | null;
  method: Method | null;
  file_id: string | null;
};

type Made = { card: ShownCard };
const send = (path: string, method: string, requestId: string, body: object) =>
  sendWith<Made>(path, method, { request_id: requestId, ...body });

export function listPurchases(query: { from: string; to: string; state: SaleState; offset: number }) {
  const params = new URLSearchParams({ from: query.from, to: query.to, state: query.state, limit: "50", offset: String(query.offset) });
  return tsRequest<Page<PurchaseRow> & { sum: number; open: number }>(`/business/purchases?${params}`);
}
/** The products that fit best; also for accounts, who have no page of products. */
export const findProducts = async (query: string) =>
  (await tsRequest<{ rows: Goods[] }>(`/business/purchases/products?${new URLSearchParams({ query })}`)).rows;
export const getPurchase = (no: number) => tsRequest<Purchase>(`/business/purchases/${no}`);
export const getBillPhoto = (no: number) => readPicture(`/business/purchases/${no}/photo`);

export function listSuppliers(query: { query: string; owing: boolean; offset: number; limit?: number }) {
  const params = new URLSearchParams({ query: query.query, owing: String(query.owing), limit: String(query.limit ?? 50), offset: String(query.offset) });
  return tsRequest<Page<Supplier> & { owed: number }>(`/business/suppliers?${params}`);
}
export const getSupplierLedger = (id: string, timezone: string) =>
  tsRequest<SupplierLedger>(`/business/suppliers/${id}/ledger?${new URLSearchParams({ timezone })}`);

/** These four only make the card. It is saved with its own Save button. */
export const checkPurchase = (requestId: string, form: PurchaseForm) => send("/business/purchases", "POST", requestId, form);
export const checkPurchaseReturn = (
  requestId: string,
  no: number,
  body: { items: { product_id: string; qty: number; unit: string }[]; note: string | null; date: string },
) => send(`/business/purchases/${no}/return`, "POST", requestId, body);
export const checkPurchaseCancel = (requestId: string, no: number, body: { reason: string; date: string }) =>
  send(`/business/purchases/${no}/cancel`, "POST", requestId, body);
export const checkSupplierPayment = (requestId: string, id: string, body: { amount: number; method: Method; date: string; note: string | null }) =>
  send(`/business/suppliers/${id}/payment`, "POST", requestId, body);

type SupplierForm = { name: string; phone: string | null };
export const addSupplier = (requestId: string, form: SupplierForm, opening: number | null) =>
  send("/business/suppliers", "POST", requestId, { ...form, opening_balance: opening, date: today() });
export const editSupplier = (requestId: string, { id, rev }: Supplier, form: SupplierForm) =>
  send(`/business/suppliers/${id}`, "PUT", requestId, { ...form, rev, date: today() });
