import { useSyncExternalStore } from "react";
import type { Given } from "./businessGiven";
import type { Expense } from "./businessMoney";
import type { Area, Order, OrderKind, RateList } from "./businessOrders";
import type { Place } from "./businessPlaces";
import type { Purchase, Supplier } from "./businessPurchases";
import type { Customer, Sale } from "./businessSales";
import type { Person, Salary, TaxReport } from "./businessStaff";
import type { GoodsSet } from "./businessSets";
import type { Style } from "./businessStyles";
import type { Check } from "./businessWatch";
import type { Product } from "./businessWork";

/** The one dialog of the business pages; every page and the phone's "+" open it here. */
export type BusinessDialogState =
  | { kind: "add" }
  | { kind: "form"; product: Product | null }
  | { kind: "product"; product: Product }
  | { kind: "stock"; product: Product }
  | { kind: "count"; product: Product }
  | { kind: "history"; product: Product }
  | { kind: "import" }
  /** one product in sizes and colours */
  | { kind: "style"; style: Style }
  /** the owner writes how his cloth lies in thaans; id: the product, or all its colours */
  | { kind: "divide"; id: string; name: string; rows: Product[] }
  | { kind: "style-form"; style: Style }
  | { kind: "style-stock"; style: Style }
  | { kind: "style-count"; style: Style }
  | { kind: "style-history"; style: Style }
  | { kind: "set-form"; set: GoodsSet | null }
  | { kind: "exchange"; sale: Sale }
  | { kind: "new-sale"; person: Customer | null }
  | { kind: "sale"; no: number }
  /** a sale below the normal price */
  | { kind: "check"; check: Check }
  /** somebody asks for an OK */
  | { kind: "ask"; id: string }
  | { kind: "return"; sale: Sale }
  | { kind: "cancel"; sale: Sale }
  | { kind: "customer"; person: Customer }
  | { kind: "customer-form"; person: Customer | null }
  | { kind: "payment"; person: Customer }
  | { kind: "ledger"; person: Customer }
  | { kind: "add-buying" }
  | { kind: "new-purchase"; person: Supplier | null }
  | { kind: "purchase"; no: number }
  | { kind: "purchase-photo"; no: number }
  | { kind: "purchase-return"; bill: Purchase }
  | { kind: "purchase-cancel"; bill: Purchase }
  | { kind: "supplier"; person: Supplier }
  | { kind: "supplier-form"; person: Supplier | null }
  | { kind: "supplier-payment"; person: Supplier }
  | { kind: "supplier-ledger"; person: Supplier }
  | { kind: "add-money" }
  | { kind: "expense-form" }
  | { kind: "expense"; expense: Expense }
  | { kind: "expense-cancel"; expense: Expense }
  | { kind: "money-move" }
  | { kind: "owner-money" }
  | { kind: "count-money"; closing: boolean }
  | { kind: "add-order" }
  /** from: a quotation that the customer took */
  | { kind: "new-order"; paper: OrderKind; person: Customer | null; from: Order | null }
  | { kind: "order"; paper: OrderKind; no: number }
  | { kind: "order-status"; order: Order; status: "delivered" | "cancelled" }
  | { kind: "rates"; id: string; name: string }
  | { kind: "rates-form"; list: RateList | null }
  | { kind: "rates-remove"; list: RateList }
  | { kind: "area-form"; area: Area | null }
  | { kind: "add-place" }
  | { kind: "place-form"; place: Place | null }
  /** one product in all places */
  | { kind: "goods"; product: Goods }
  /** goods another shop takes to show */
  | { kind: "give-goods" }
  | { kind: "given"; row: Given }
  | { kind: "given-sold"; row: Given }
  | { kind: "given-back"; row: Given }
  | { kind: "move-goods"; product: Goods | null; from: string | null }
  | { kind: "person"; person: Person }
  | { kind: "person-form"; person: Person | null }
  | { kind: "advance"; person: Person }
  | { kind: "pay-salary"; person: Person }
  | { kind: "salary"; salary: Salary }
  | { kind: "salary-cancel"; salary: Salary }
  | { kind: "tax-form"; tax: Pick<TaxReport, "rate" | "tax_no" | "rev"> };

type Goods = Pick<Product, "id" | "name" | "base_unit"> & { units?: Product["units"] };

let shown: BusinessDialogState | null = null;
/** a short line after saving, "Saved. ..." */
let said: { id: number; text: string } | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useBusinessDialog = () => useSyncExternalStore(subscribe, () => shown, () => null);
export const useSaid = () => useSyncExternalStore(subscribe, () => said, () => null);

export function openDialog(next: BusinessDialogState): void {
  shown = next;
  tell();
}
export function closeDialog(): void {
  shown = null;
  tell();
}

export function say(text: string): void {
  clearTimeout(timer);
  said = { id: (said?.id ?? 0) + 1, text };
  timer = setTimeout(() => {
    said = null;
    tell();
  }, 5000);
  tell();
}
