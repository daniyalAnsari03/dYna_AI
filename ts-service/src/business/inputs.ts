import { z } from "zod";
import { MAX_MONEY, MAX_QTY } from "./rules/money.js";

/** Input of the cards. The tools add their descriptions, the screens use them as they are. */

export const Id = z.string().uuid();
export const Money = z.number().min(0).max(MAX_MONEY);
export const Qty = z.number().positive().max(MAX_QTY);
export const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const REASONS = ["received", "found", "damaged", "lost", "own_use", "expired"] as const;
export type Reason = (typeof REASONS)[number];

export type ProductInput = {
  product_id: string | null;
  name: string;
  category: string | null;
  base_unit: string;
  units: { name: string; contains: number }[] | null;
  nicknames: string[] | null;
  low_stock_at: number | null;
  opening: { qty: number; unit: string; cost: number | null } | null;
  retail: number | null;
  wholesale: number | null;
};
export type PricesInput = {
  items: { product_id: string; retail: number | null; wholesale: number | null }[];
  by_percent: { percent: number; which: "retail" | "wholesale" | "both" } | null;
};
export type AdjustInput = {
  product_id: string; change: number; unit: string; reason: Reason; cost: number | null; note: string | null;
};
export type CountInput = { items: { product_id: string; counted: number; unit: string }[] };
export type ArchiveInput = { product_id: string };
export type ImportInput = {
  file_id: string;
  columns: {
    name: string; category: string | null; unit: string | null; qty: string | null;
    cost: string | null; retail: string | null; wholesale: string | null;
  };
};
export const METHODS = ["cash", "bank", "easypaisa", "jazzcash", "cheque"] as const;
export type Method = (typeof METHODS)[number];
export type CustomerInput = {
  person_id: string | null; name: string; phone: string | null; area: string | null;
  credit_limit: number | null; opening_balance: number | null; date: string;
};
export type SaleInput = {
  person_id: string | null;
  price_kind: "retail" | "wholesale";
  items: { product_id: string; qty: number; unit: string; price: number | null; discount: number | null }[];
  bill_discount: number | null;
  /** null: all of it */
  paid: number | null;
  method: Method | null;
  due_on: string | null;
  date: string;
  note: string | null;
};
export type SaleReturnInput = {
  sale_no: number; items: { product_id: string; qty: number; unit: string }[];
  refund: "cash" | "bank" | "credit"; note: string | null; date: string;
};
export type SaleCancelInput = { sale_no: number; reason: string; date: string };
export type CustomerPaymentInput = { person_id: string; amount: number; method: Method; date: string; note: string | null };
export type SupplierInput = { person_id: string | null; name: string; phone: string | null; opening_balance: number | null; date: string };
export type PurchaseInput = {
  person_id: string;
  /** the number on the supplier's paper */
  bill_no: string | null;
  date: string;
  items: {
    /** exactly one of these two is set */
    product_id: string | null;
    new_product: { name: string; category: string | null; retail: number | null; wholesale: number | null } | null;
    qty: number; unit: string; cost: number; discount: number | null; expiry: string | null;
  }[];
  extra_cost: number | null;
  tax: number | null;
  /** null: all of it */
  paid: number | null;
  method: Method | null;
  file_id: string | null;
};
export type PurchaseReturnInput = { purchase_no: number; items: { product_id: string; qty: number; unit: string }[]; note: string | null; date: string };
export type PurchaseCancelInput = { purchase_no: number; reason: string; date: string };
export type SupplierPaymentInput = CustomerPaymentInput;
export type ExpenseInput = { category: string; amount: number; method: Method; date: string; note: string | null };
export type ExpenseCancelInput = { expense_no: number; reason: string };
export type MoneyMoveInput = { from_id: string; to_id: string; amount: number; date: string; note: string | null };
export type OwnerMoneyInput = { kind: "in" | "out"; amount: number; method: Method; date: string; note: string | null };
/** cash: the day closing; another method: the balance as the bank or the wallet shows it */
export type DayClosingInput = { method: Method; date: string; counted: number; note: string | null };
export type Inputs = {
  expense: ExpenseInput; expense_cancel: ExpenseCancelInput; money_move: MoneyMoveInput; owner_money: OwnerMoneyInput; day_closing: DayClosingInput;
  supplier: SupplierInput; purchase: PurchaseInput; purchase_return: PurchaseReturnInput; purchase_cancel: PurchaseCancelInput;
  supplier_payment: SupplierPaymentInput;
  customer: CustomerInput; sale: SaleInput; sale_return: SaleReturnInput; sale_cancel: SaleCancelInput; customer_payment: CustomerPaymentInput;
  product: ProductInput; prices: PricesInput; adjust: AdjustInput;
  count: CountInput; archive: ArchiveInput; import: ImportInput;
};
