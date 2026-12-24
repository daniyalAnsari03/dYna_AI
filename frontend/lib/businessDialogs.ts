import { useSyncExternalStore } from "react";
import type { Expense } from "./businessMoney";
import type { Area, Order, OrderKind, RateList } from "./businessOrders";
import type { Purchase, Supplier } from "./businessPurchases";
import type { Customer, Sale } from "./businessSales";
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
  | { kind: "new-sale"; person: Customer | null }
  | { kind: "sale"; no: number }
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
  | { kind: "area-form"; area: Area | null };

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
