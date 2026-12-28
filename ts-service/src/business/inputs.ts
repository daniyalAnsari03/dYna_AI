import { z } from "zod";
import { MAX_MONEY, MAX_QTY } from "./rules/money.js";

/** Input of the cards. The tools add their descriptions, the screens use them as they are. */

export const Id = z.string().uuid();
export const Money = z.number().min(0).max(MAX_MONEY);
export const Qty = z.number().positive().max(MAX_QTY);
export const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const REASONS = ["received", "found", "damaged", "lost", "own_use", "expired"] as const;
export type Reason = (typeof REASONS)[number];

/** What a price is for when it is not the unit beside the quantity: another unit, or "total" for all of it. */
export type Per = string | null;
export type ProductInput = {
  product_id: string | null;
  name: string;
  category: string | null;
  base_unit: string;
  units: { name: string; contains: number }[] | null;
  nicknames: string[] | null;
  low_stock_at: number | null;
  opening: { qty: number; unit: string; cost: number | null; cost_per?: Per } | null;
  retail: number | null;
  wholesale: number | null;
};
export type PricesInput = {
  items: { product_id: string; retail: number | null; wholesale: number | null }[];
  by_percent: { percent: number; which: "retail" | "wholesale" | "both" } | null;
};
export type AdjustInput = {
  product_id: string; change: number; unit: string; reason: Reason; cost: number | null; cost_per?: Per; note: string | null;
  /** several sizes and colours of one product on one card; the three fields above are then the first of them */
  items?: { product_id: string; change: number; unit: string }[];
};
export type CountInput = { items: { product_id: string; counted: number; unit: string }[] };
/** product_id is the id of a style when style is true */
export type ArchiveInput = { product_id: string; style?: boolean };
/** One product in sizes and colours; every size and colour becomes a product of its own below it. */
export type StyleInput = {
  style_id: string | null;
  name: string;
  category: string | null;
  /** null: piece for a new one, otherwise as it is */
  base_unit: string | null;
  units: { name: string; contains: number }[] | null;
  /** the full lists in their order; null: none for a new one, otherwise as they are */
  sizes: string[] | null;
  colours: string[] | null;
  retail: number | null;
  wholesale: number | null;
  /** sizes with another price; null inside: the price of the whole product */
  size_prices: { size: string; retail: number | null; wholesale: number | null }[] | null;
  low_stock_at: number | null;
  opening: {
    /** the same amount for every size and colour that cells does not name */
    each: number | null;
    cells: { size: string | null; colour: string | null; qty: number }[];
    unit: string; cost: number | null; cost_per?: Per;
  } | null;
};
export type ImportInput = {
  file_id: string;
  columns: {
    name: string; category: string | null; unit: string | null; qty: string | null;
    cost: string | null; retail: string | null; wholesale: string | null;
    /** only for a shop that uses sizes and colours */
    size?: string | null; colour?: string | null;
  };
};
export const METHODS = ["cash", "bank", "easypaisa", "jazzcash", "cheque"] as const;
export type Method = (typeof METHODS)[number];
export type CustomerInput = {
  person_id: string | null; name: string; phone: string | null; area: string | null;
  credit_limit: number | null; opening_balance: number | null; date: string;
  /** take the udhaar limit away; without it a null limit means "as it is" */
  no_limit?: boolean;
  /** said, but not for this role to save: named on the card, never saved with it */
  left_out?: { limit: number | null; opening: number | null };
};
export type SaleInput = {
  person_id: string | null;
  price_kind: "retail" | "wholesale";
  items: {
    product_id: string; qty: number; unit: string; price: number | null; price_per?: Per; discount: number | null;
    /** made by the server only: this line is part of a set, with its share of the price */
    as_set?: { id: string; no: number; name: string; qty: number; price: number; total: number };
  }[];
  /** price: of one set, null for the saved one; colour: null when there is nothing to choose */
  sets?: { set_id: string; colour: string | null; qty: number; price: number | null }[];
  bill_discount: number | null;
  /** null: all of it */
  paid: number | null;
  /** a share of the bill in place of paid: 50 for half */
  paid_percent?: number | null;
  method: Method | null;
  due_on: string | null;
  date: string;
  note: string | null;
};
export type SaleReturnInput = {
  sale_no: number; items: { product_id: string; qty: number; unit: string }[];
  refund: Method | "credit"; note: string | null; date: string;
};
/** settle: the difference is paid now, or goes on what the customer owes */
export type ExchangeInput = {
  sale_no: number; back: { product_id: string; qty: number; unit: string }[];
  out: SaleInput["items"]; sets?: SaleInput["sets"];
  settle: "money" | "credit"; method: Method; note: string | null; date: string;
};
/** size and colour only with a style_id; colour null: chosen while selling */
export type SetInput = {
  set_id: string | null; name: string; retail: number | null; wholesale: number | null;
  items: { style_id: string | null; product_id: string | null; size: string | null; colour: string | null; qty: number; unit: string }[];
  remove?: boolean;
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
    new_product: {
      name: string; category: string | null; retail: number | null; wholesale: number | null;
      /** with one of them, name is the whole product and this line is one size and colour of it, also when the product is there already */
      size?: string | null; colour?: string | null;
    } | null;
    qty: number; unit: string; cost: number; cost_per?: Per; discount: number | null; expiry: string | null;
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
export type OrderInput = Pick<SaleInput, "price_kind" | "items" | "sets" | "date" | "note"> & { person_id: string; deliver_on: string | null };
export type QuotationInput = Pick<SaleInput, "person_id" | "price_kind" | "items" | "sets" | "date" | "note"> & { valid_until: string | null };
export type OrderStatusInput = {
  order_no: number; status: "delivered" | "cancelled";
  /** null: all of it */
  paid: number | null;
  paid_percent?: number | null;
  method: Method | null; date: string;
};
export type RateListInput = {
  /** null: the list with this name, or a new one */
  list_id: string | null;
  name: string; person_ids: string[]; items: { product_id: string; price: number }[];
  /** true: this is the whole list; false: these prices and customers come to what is there */
  full: boolean;
  /** the version the page had open */
  rev: number | null;
  /** take the whole list away */
  remove: boolean;
};
/** from: the area as it is written now, null for a new one */
export type AreaInput = { from: string | null; name: string; seller_id: string | null };
/** remove: take an empty place away */
export type WarehouseInput = { warehouse_id: string | null; name: string; remove: boolean };
export type TransferInput = { product_id: string; qty: number; unit: string; from_id: string; to_id: string };
export type EmployeeInput = {
  employee_id: string | null; rev: number | null; name: string; phone: string | null; job: string | null;
  /** for one month */
  salary: number;
  started_on: string; left_on: string | null;
};
export type AttendanceInput = { date: string; items: { employee_id: string; state: "present" | "absent" | "half" | "leave" }[] };
export type StaffAdvanceInput = { employee_id: string; amount: number; method: Method; date: string; note: string | null };
/** month: YYYY-MM */
export type SalaryInput = { employee_id: string; month: string; bonus: number | null; method: Method; date: string };
export type SalaryCancelInput = { employee_id: string; month: string; reason: string };
/** rate: percent inside the prices, null for no GST */
export type GstInput = { rate: number | null; tax_no: string | null; rev: number };
/** Goods for another shop to show. new_name: a shop that is no customer yet; used when person_id is null. */
export type GivenOutInput = { person_id: string | null; new_name: string | null; items: { product_id: string; qty: number; unit: string }[]; date: string; note: string | null };
/** qty null: all that is left of it; unit null: the unit it was given in */
type GivenItem = { given_id: string; qty: number | null; unit: string | null };
export type GivenBackInput = { items: GivenItem[]; date: string; note: string | null };
export type GivenSoldInput = Pick<SaleInput, "price_kind" | "bill_discount" | "paid" | "paid_percent" | "method" | "due_on" | "date" | "note"> & {
  items: (GivenItem & { price: number | null; price_per?: Per })[];
};
export type Inputs = {
  given_out: GivenOutInput; given_back: GivenBackInput; given_sold: GivenSoldInput;
  warehouse: WarehouseInput; transfer: TransferInput;
  employee: EmployeeInput; attendance: AttendanceInput; staff_advance: StaffAdvanceInput; salary: SalaryInput; salary_cancel: SalaryCancelInput; gst: GstInput;
  order: OrderInput; order_status: OrderStatusInput; quotation: QuotationInput; rate_list: RateListInput; area: AreaInput;
  expense: ExpenseInput; expense_cancel: ExpenseCancelInput; money_move: MoneyMoveInput; owner_money: OwnerMoneyInput; day_closing: DayClosingInput;
  supplier: SupplierInput; purchase: PurchaseInput; purchase_return: PurchaseReturnInput; purchase_cancel: PurchaseCancelInput;
  supplier_payment: SupplierPaymentInput;
  customer: CustomerInput; sale: SaleInput; sale_return: SaleReturnInput; sale_cancel: SaleCancelInput; customer_payment: CustomerPaymentInput;
  style: StyleInput;
  set: SetInput;
  exchange: ExchangeInput;
  product: ProductInput; prices: PricesInput; adjust: AdjustInput;
  count: CountInput; archive: ArchiveInput; import: ImportInput;
};
