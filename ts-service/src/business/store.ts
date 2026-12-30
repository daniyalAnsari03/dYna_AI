import type { InSet } from "./rules/billRows.js";
import type { Card } from "./cards.js";
import type { AttendanceInput, Method } from "./inputs.js";
import type { Report } from "./reports.js";
import type { Kind, Role, Section, StaffRole } from "./rules/roles.js";
import type { Unit } from "./rules/units.js";
import type { StockParts } from "./thaanWork.js";

/**
 * The only file of dYna Business that talks to Supabase (plan, section 4).
 *
 * `forShop` is the one door to the data of a shop. The four methods beside it
 * run before a shop is known: they answer only about the signed-in user, or
 * about the one link whose secret that user holds. Every call is a function in
 * the database that checks the membership again.
 */

export type Shop = {
  name: string;
  kind: Kind;
  city: string | null;
  currency: string;
  sections: Section[];
  created_at: string;
};
/** discount_limit: only while the shop watches the prices, never for the owner */
export type Me = { user_id: string; name: string; email: string | null; role: Role; discount_limit?: number | null };
/** The id of the shop stays in the backend. */
export type Mine = { shop_id: string; shop: Shop; me: Me };

/** discount_limit: percent off the normal price of a bill; null: no limit */
export type Member = { user_id: string; name: string; email: string | null; role: Role; joined_at: string; discount_limit: number | null };
export type Invite = { id: string; name: string; role: StaffRole; expires_at: string; expired: boolean };
export type Team = { members: Member[]; invites: Invite[] };
export type Change = {
  id: string;
  actor: string;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
};
export type InvitePreview = {
  shop_name: string;
  role: StaffRole;
  state: "ready" | "already_member" | "has_business";
};

/** `cost` is missing for a role that may not see purchase prices. */
export type Product = {
  id: string;
  name: string;
  category: string | null;
  base_unit: string;
  units: Unit[];
  nicknames: string[];
  stock: number;
  low_stock_at: number | null;
  state: "ok" | "low" | "out";
  retail: number | null;
  wholesale: number | null;
  rev: number;
  cost?: number | null;
  /** every purchase rate that is in stock, when there is more than one; never for a role without `cost` */
  costs?: number[];
  /** only of a size or colour of a style */
  style_id?: string; style?: string; size?: string | null; colour?: string | null;
  /** base units that other shops have to show; still in stock, but not free. Missing when there are none. */
  with_others?: number;
  description?: string;
};
/** One product in sizes and colours; every row is a product with its own stock. */
export type Style = {
  id: string; name: string; category: string | null; sizes: string[]; colours: string[]; rev: number; rows: Product[]; description?: string | null;
};
/** One line of a set. rows: what it can be now; several while the colour is open, none when the product is gone. */
export type SetLine = {
  style_id: string | null; product_id: string | null; name: string; size: string | null; colour: string | null; qty: number; unit: string; rows: Product[];
};
export type GoodsSet = { id: string; name: string; retail: number | null; wholesale: number | null; rev: number; items: SetLine[] };
export type StyleWords = { colours: string[]; sizes: string[]; units: string[]; categories: string[] };
export type GoodsPage = { total: number; rows: (Product | Style)[]; categories: string[] };
export type ProductFilter = "all" | "low" | "out";
export type ProductQuery = {
  filter: ProductFilter; query: string | null; category: string | null; limit: number; offset: number;
};
export type ProductPage = { total: number; rows: Product[]; categories: string[] };
export type StockMove = {
  at: string; change: number; stock_after: number; reason: string; note: string | null; by: string;
};
export type StockHistory = { product: Product; total: number; rows: StockMove[] };
export type Overview = {
  stock: null | {
    products: number;
    low: number;
    out: number;
    /** parts: the sizes and colours of a product that are low or out */
    attention: (Pick<Product, "id" | "name" | "stock" | "low_stock_at" | "base_unit"> & { parts?: { colour: string | null; size: string | null; stock: number }[] })[];
    value?: number;
    value_unknown?: number;
  };
};

/** balance above zero: the person owes the shop. What the shop owes a supplier is below zero, see weOwe. */
export type Customer = {
  id: string; kind: "customer" | "supplier"; name: string; phone: string | null; area: string | null;
  credit_limit: number | null; balance: number; rev: number;
  /** the special prices this customer gets */
  rate_list?: { id: string; name: string } | null;
};
export type LedgerRow = {
  day: string; kind: "opening" | "sale" | "payment" | "return" | "refund" | "cancel"; sale_no: number | null;
  amount: number; balance: number; note: string | null;
};
export type Ledger = { person: Customer; opening: number; closing: number; total: number; rows: LedgerRow[] };
export type SaleState = "all" | "paid" | "unpaid" | "cancelled";
export type SaleRow = {
  no: number; kind: "sale" | "return"; day: string; person_id: string | null; person: string | null; total: number; open: number;
  due_on: string | null; cancelled: boolean; by: string;
};
/** A sale with its goods and its note; who sold it is asked by name. */
export type SoldRow = SaleRow & {
  note: string | null; price_kind: "retail" | "wholesale" | null; paid_now: number;
  items: (Pick<SaleItem, "name" | "qty" | "unit" | "base_qty" | "price" | "discount" | "set"> & { base_unit?: string; colour?: string })[];
};
export type Seller = { name: string; role: Role; joined_on: string; here: boolean };
export type SaleItem = {
  id: string; product_id: string; name: string; qty: number; unit: string; base_qty: number; price: number; discount: number; net: number;
  returned_qty: number; returned_value: number; set?: InSet;
  /** the smallest unit and the colour of the product */
  base_unit?: string; colour?: string;
};
export type Sale = {
  order_no?: number | null;
  no: number; kind: "sale" | "return"; day: string; price_kind: "retail" | "wholesale" | null; of_sale: number | null; returns: number[];
  person: Customer | null; subtotal: number; bill_discount: number; total: number; paid_now: number; returned: number; open: number;
  due_on: string | null; note: string | null; cancelled: boolean; cancel_reason: string | null; by: string;
  /** percent of GST inside the total; null when the shop had no rate that day */
  tax_rate: number | null; tax: number; tax_no: string | null;
  /** the sale whose goods came back when this one was made */
  exchange_of?: number;
  /** who allowed it above the limit of the seller */
  approver?: string | null;
  items: SaleItem[]; payments: { day: string; amount: number; method: string }[];
  /** for the owner and managers: which goods went and what they cost; cost null when a purchase rate is missing */
  stock?: { cost: number | null; lines: { item_id: string; which: "old" | "new" | null; thaan: number | null; qty: number; cost: number | null; waiting: boolean }[] };
};

/** What the shop owes this supplier; below zero it paid in advance. */
export const weOwe = (person: Pick<Customer, "balance">): number => (person.balance === 0 ? 0 : -person.balance);
/** Amounts and balances from the side of the shop: above zero it owes. */
export type SupplierLedgerRow = {
  day: string; kind: "opening" | "purchase" | "payment" | "return" | "refund" | "cancel"; purchase_no: number | null;
  amount: number; balance: number; note: string | null;
};
export type SupplierLedger = { person: Customer; opening: number; closing: number; total: number; rows: SupplierLedgerRow[] };
export type PurchaseRow = {
  no: number; kind: "purchase" | "return"; day: string; person_id: string; person: string; bill_no: string | null; total: number; open: number;
  cancelled: boolean; by: string;
};
export type PurchaseItem = {
  id: string; product_id: string; name: string; qty: number; unit: string; base_qty: number; base_unit?: string; colour?: string; price: number; discount: number; net: number;
  /** with its share of the tax: what the supplier takes off for it */
  value: number;
  /** of one base unit, with tax and delivery */
  cost: number;
  expiry: string | null; returned_qty: number; returned_value: number;
};
export type Purchase = {
  no: number; kind: "purchase" | "return"; day: string; bill_no: string | null; of_purchase: number | null; returns: number[];
  person: Customer; subtotal: number; extra_cost: number; tax: number; total: number; paid_now: number; returned: number; open: number;
  note: string | null; photo: boolean; cancelled: boolean; cancel_reason: string | null; by: string;
  items: PurchaseItem[]; payments: { day: string; amount: number; method: string }[];
};

export type MoneyAccount = {
  id: string; method: Method;
  /** null: nobody has counted it yet, which is not zero */
  balance: number | null;
  used: boolean;
  /** difference is null for the first count */
  last_count: { day: string; counted: number; difference: number | null; by: string; at: string } | null;
};
/** total: of the accounts whose balance is known, null when there is none */
export type Balances = { total: number | null; accounts: MoneyAccount[] };
export type MoneyKind =
  | "sale" | "sale_cancel" | "refund" | "collection" | "purchase" | "purchase_cancel" | "supplier_payment" | "expense"
  | "move_in" | "move_out" | "owner_in" | "owner_out" | "count" | "start";
export type CashRow = {
  day: string; at: string; method: Method; kind: MoneyKind; no: number | null; name: string | null; note: string | null;
  amount: number; balance: number | null; by: string;
};
export type CashBook = {
  accounts: { id: string; method: Method; opening: number | null; closing: number | null; in: number; out: number; difference: number }[];
  kinds: { kind: MoneyKind; sum: number; count: number }[];
  total: number;
  /** the newest ones, oldest first */
  rows: CashRow[];
};
export type Expense = {
  no: number; category: string; amount: number; day: string; note: string | null; cancelled: boolean; cancel_reason: string | null;
  account_id: string; method: Method; by: string;
  /** this money was a salary or an advance on one */
  staff: { is: "salary" | "advance"; employee_id: string; name: string; month: string | null } | null;
};
export type ExpenseList = {
  total: number; sum: number; kinds: { category: string; sum: number; count: number }[];
  /** every kind that was ever used, the most used first */
  used: string[];
  rows: Expense[];
};
/** part is one size and colour of a product; only for a shop with sizes and colours */
export type ProfitGroup = "none" | "day" | "month" | "product" | "category" | "customer" | "size" | "colour" | "part";
export type SalesGroup = "day" | "month" | "product" | "category" | "customer" | "salesman" | "size" | "colour" | "part" | "set";
export type ProfitFigures = {
  sales: number; cost: number; returned: number; expenses: number; bills: number;
  unknown_pieces: number; waiting_pieces: number; unknown_products: string[]; first_day: string | null;
  expense_kinds: { category: string; sum: number }[];
  /** expenses is null where they cannot be split */
  rows: { label: string | null; sales: number; cost: number; expenses: number | null; unknown_pieces: number }[];
};
export type SalesFigures = {
  sales: number; returned: number; bills: number; first_day: string | null;
  rows: { label: string | null; sales: number; bills: number; qty: number | null; unit: string | null }[];
};
export type Dues = {
  total: number; owed: number;
  rows: {
    person_id: string; name: string; phone: string | null; area: string | null; owed: number; to_30: number; to_60: number; over_60: number;
    oldest_day: string; due_on: string | null; parts: { day: string; amount: number }[]; last_payment: { day: string; amount: number } | null;
  }[];
};
export type StockWorth = {
  /** products: a product counts once with all its sizes and colours */
  total: number; products?: number; value: number; unknown_products: number;
  rows: { product_id: string; name: string; stock: number; base_unit: string; value: number; unknown: number; last_sale: string | null; since: string }[];
};
export type RunningOut = {
  total: number; too_little_history: string[];
  rows: { product_id: string; name: string; stock: number; base_unit: string; per_day: number; days_left: number; need_30: number }[];
};

export type OrderKind = "order" | "quotation";
export type OrderState = "open" | "delivered" | "cancelled";
export type OrderRow = {
  no: number; kind: OrderKind; state: OrderState; day: string; for_day: string | null; person_id: string | null; person: string | null;
  total: number; sale_no: number | null; by: string;
  /** how many lines there are; items holds the first five */
  lines: number;
  items: { name: string; qty: number; unit: string }[];
};
/** due: open orders that are wanted today or were wanted before */
export type OrderList = { total: number; sum: number; due: number; rows: OrderRow[] };
export type OrderItem = Pick<SaleItem, "product_id" | "name" | "qty" | "unit" | "base_qty" | "price" | "discount" | "net" | "set" | "base_unit" | "colour">;
export type Order = {
  no: number; kind: OrderKind; state: OrderState; day: string;
  /** the day the goods are wanted, or the last day of an offer */
  for_day: string | null;
  price_kind: "retail" | "wholesale"; person: Customer | null; total: number; note: string | null; sale_no: number | null;
  by: string; closed_by: string | null; items: OrderItem[];
};
export type RateListRow = { id: string; name: string; prices: number; customers: number };
/** price: of one base unit; cost is missing for a role that may not see purchase prices */
export type RateItem = Pick<Product, "name" | "base_unit" | "retail" | "wholesale" | "cost" | "style_id" | "style" | "size" | "colour"> & { product_id: string; price: number };
export type RateList = { id: string; name: string; rev: number; items: RateItem[]; people: Pick<Customer, "id" | "name" | "area">[] };
export type Areas = {
  rows: { name: string; customers: number; owed: number; seller_id: string | null; seller: string | null }[];
  without: number;
  members: { user_id: string; name: string; role: Role }[];
};

/** A place of goods; main is the shop itself, where goods are bought, sold and counted. */
export type Place = { id: string; name: string; main: boolean; products: number };
/** main can be below zero: goods were sold that still lie in another place */
export type PlaceQty = Pick<Place, "id" | "name" | "main"> & { qty: number };
export type PlaceStock = Pick<Place, "id" | "name" | "main"> & {
  total: number; rows: { product_id: string; name: string; base_unit: string; qty: number; stock: number }[];
};
export type PlaceMove = { at: string; name: string; qty: number; unit: string; from: string; to: string; by: string };
/** value, purchase_no and supplier are missing for a salesman */
export type ExpiryRow = {
  product_id: string; name: string; base_unit: string; qty: number; expiry: string; days_left: number;
  value?: number | null; purchase_no?: number; supplier?: string;
};
export type ExpiryList = { total: number; expired: number; rows: ExpiryRow[] };

export type AttendanceState = AttendanceInput["items"][number]["state"];
export type Employee = {
  id: string; name: string; phone: string | null; job: string | null; salary: number; started_on: string; left_on: string | null; rev: number;
  /** advances that no salary has taken off yet */
  advance_open: number;
  /** of the days that were asked for */
  days: Record<string, AttendanceState>;
  present: number; absent: number; half: number; leave: number;
  /** days up to today that have no entry */
  missing: string[];
  salaries: { month: string; paid: number }[];
};
export type SalarySheet = {
  employee_id: string; name: string; job: string | null; month: string; salary: number; days: number; days_not_here: number; days_absent: number;
  off_not_here: number; off_absent: number; earned: number; advance_open: number; entries: number; missing: string[];
  paid: null | {
    id: string; salary: number; days_not_here: number; days_absent: number; off_not_here: number; off_absent: number; bonus: number; advance: number; paid: number; cut?: "days" | "none" | "own" | null;
    day: string; method: Method | null; expense_no: number | null; by: string;
  };
};
export type TaxSettings = { rate: number | null; tax_no: string | null; rev: number };
type TaxBill = { no: number; day: string; person: string; bill_no: string | null; total: number };
export type GstReport = TaxSettings & {
  collected: number; sales: number; bills: number; paid: number; purchases: number;
  rates: { rate: number; sales: number; tax: number }[];
  sales_without: { count: number; total: number };
  purchases_with: (TaxBill & { kind: "purchase" | "return"; tax: number })[];
  purchases_without: { count: number; rows: TaxBill[] };
};

/** One product that another shop took to show. sold, back, left and the moves are in base units. */
export type Given = {
  id: string; no: number; person_id: string; person: string; phone: string | null; product_id: string; name: string;
  qty: number; unit: string; base_qty: number; base_unit: string; sold: number; back: number; left: number;
  day: string; note: string | null; by: string;
  moves: { what: "sold" | "back"; qty: number; day: string; sale_no: number | null }[];
};
/** away: what is with other shops, one sum for each unit */
export type GivenList = { total: number; shops: number; away: { qty: number; unit: string; base: number; base_unit: string }[]; rows: Given[] };

export const DRAFT_KINDS = ["product", "prices", "adjust", "count", "archive", "import", "customer", "sale", "sale_return", "sale_cancel", "customer_payment",
  "supplier", "purchase", "purchase_return", "purchase_cancel", "supplier_payment",
  "expense", "expense_cancel", "money_move", "owner_money", "day_closing",
  "order", "order_status", "quotation", "rate_list", "area",
  "warehouse", "transfer", "employee", "attendance", "staff_advance", "salary", "salary_cancel", "gst", "style", "set", "exchange",
  "given_out", "given_sold", "given_back", "thaans", "buy_price", "expenses", "shop", "member", "sale_due", "payment_cancel", "person_archive", "check_seen", "ask_answer", "notice_settings", "notices_read", "chat_delete"] as const;
export type DraftKind = (typeof DRAFT_KINDS)[number];
export type DraftState = "open" | "saved" | "denied" | "replaced" | "expired";
export type SavedResult = { product_id?: string; set_id?: string; style_id?: string; name?: string; new?: boolean; count?: number; stock?: number; unit?: string;
  sale_no?: number; of_sale?: number; total?: number; balance?: number; person_id?: string;
  purchase_no?: number; of_purchase?: number; expense_no?: number; order_no?: number; gone?: boolean; to?: string; day?: string; month?: string; rate?: number | null; do?: "limit" | "role" | "remove"; allowed?: boolean };
/** How far the bill of an open card is below the normal prices; null while nobody watches. */
export type Watch = {
  cut: number; percent: number; limit: number | null; over: boolean;
  /** the price alone is above the limit of this person */
  price_over: boolean;
  /** what the customer would owe, when that is above the credit limit and this person may not decide it */
  credit: { owed: number; limit: number } | null;
};
export type AskState = "waiting" | "late" | "allowed" | "refused";
/** left: seconds until the question, or the yes to it, is over */
export type Ask = {
  id: string; state: AskState; cut: number; percent: number;
  /** the discount limit; null when the price is no reason to ask */
  limit: number | null;
  /** what the customer would owe, and the credit limit; null when udhaar is no reason to ask */
  owed: number | null; credit_limit: number | null;
  asked_at: string; until: string; left: number;
  answer: "allowed" | "refused" | null; answered_at: string | null; by: string | null;
};
export type Draft = {
  id: string; kind: DraftKind; card: Card; hash: string; state: DraftState; result: SavedResult | null; watch?: Watch | null; ask?: Ask;
};
/** A question as its own person gets it, or as somebody who may answer it. */
export type OpenAsk =
  | { mine: true; draft: Draft; ask: Ask }
  /** open: the card still waits; loss: how much below the purchase rate */
  | { mine: false; ask: Ask; kind: DraftKind; card: Card; open: boolean; name: string; loss: number };
export type AskRow = Ask & { name: string; person: string | null; total: string | null };
/** A sale that the owner should look at. cut: below the normal price; loss: below the purchase rate. */
export type Check = {
  no: number; day: string; at: string; total: number; by: string; person: string | null; cut: number | null; percent: number | null; loss: number | null;
  cancelled: boolean; approver: string | null; seen_by: string | null; seen_at: string | null; note: string | null;
};
export type CheckList = { open: number; total: number; cut: number; members: { user_id: string; name: string }[]; rows: Check[] };
/** What one person sold, how far below the normal price, and what they asked for, in a range of days. */
export type PersonRow = {
  user_id: string; name: string; role: Role; gone: boolean; discount_limit: number | null;
  bills: number; sales: number; returned: number; cancelled: number;
  low_bills: number; cut: number; most_percent: number | null; loss_bills: number; loss: number; not_checked: number;
  asked: number; allowed: number; refused: number; no_answer: number;
};
export type DraftDetails = Draft & { input: unknown; chat_id: string | null; message_id: string | null };
export type NewDraft = {
  id: string; chatId: string | null; answerId: string | null; kind: DraftKind;
  input: unknown; payload: unknown; card: Card; hash: string; replaces: string | null;
};

export type ChatRow = { id: string; title: string; updated_at: string };
export type ChatMessage = {
  id: string; seq: number; role: "user" | "assistant"; text: string; parts: Record<string, unknown>;
  status: "running" | "done" | "failed"; created_at: string; cards: Draft[];
};
export type Chat = { id: string; title: string; more: boolean; messages: ChatMessage[] };
export type StoredFile = { id: string; name: string; mime: string; path: string };

export type ShopInput = Pick<Shop, "name" | "kind" | "city" | "currency" | "sections">;
export type Person = { userId: string; name: string; email: string | null };
export type Scope = { shopId: string; userId: string; role: Role };

const PROBLEMS = [
  "not_found", "not_allowed", "has_business", "already_member", "link_invalid", "owner_fixed",
  "busy", "already_sent", "changed", "name_taken", "too_little", "unit_fixed", "card_differs", "over_limit", "with_others", "choose_thaan",
  "check_order", "check_bill", "bad_link",
] as const;
export type ProblemCode = (typeof PROBLEMS)[number];

/** Refused by the database; nothing was changed. */
export class BusinessProblem extends Error {
  constructor(readonly code: ProblemCode) {
    super(code);
    this.name = "BusinessProblem";
  }
}

/** The migration of this step was not run yet. */
export class BusinessNotReady extends Error {
  constructor() {
    super("business_not_ready");
    this.name = "BusinessNotReady";
  }
}

/** The part of the Supabase client that is used here. */
export type RpcClient = {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{
    data: unknown;
    error: { code?: string; message: string } | null;
  }>;
};

export const NOTICE_KINDS = ["ask", "answer", "cheap_sale", "stock", "sale_undone", "joined", "summary", "udhaar_old", "supplier_due", "sale"] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];
type NoticeRow = { id: string; kind: NoticeKind; details: Record<string, unknown>; at: string; read: boolean };
export type NoticeSettings = {
  /** what this job can be told at all */
  kinds: NoticeKind[]; off: NoticeKind[]; quiet: boolean; quiet_from: string; quiet_to: string; ask_in_quiet: boolean; summary_at: string; zone: string;
  /** how many phones and browsers ring */
  devices: number;
};
type PushDevice = { endpoint: string; p256dh: string; auth: string };
/** What may ring now for one person: one question, or several notes of one kind. */
export type TakenNotices = {
  user_id: string; kind: NoticeKind; currency: string; shop: string; devices: PushDevice[]; rows: { id: string; details: Record<string, unknown>; at: string }[];
};

export class BusinessStore {
  constructor(private readonly client: RpcClient) {}

  private async call<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.client.rpc(name, args);
    if (error !== null) {
      if (error.code === "PGRST202" || error.code === "42883") throw new BusinessNotReady();
      // the message can hold names, so only the code goes on
      throw new Error(`${name} failed (${error.code ?? "unknown"})`);
    }
    const code = (data as { error?: unknown } | null)?.error;
    if (code !== undefined) {
      const known = PROBLEMS.find((problem) => problem === code);
      throw known === undefined ? new Error(`${name} failed (unknown answer)`) : new BusinessProblem(known);
    }
    return data as T;
  }

  /** The one active membership of this user, read fresh for every request. */
  mine(userId: string): Promise<Mine | null> {
    return this.call("biz_my_shop", { p_user: userId });
  }

  create(owner: Person, shop: ShopInput): Promise<Mine> {
    return this.call("biz_create_shop", {
      p_user: owner.userId, p_person: owner.name, p_email: owner.email,
      p_name: shop.name, p_kind: shop.kind, p_city: shop.city, p_currency: shop.currency, p_sections: shop.sections,
    });
  }

  previewInvite(userId: string, tokenHash: string): Promise<InvitePreview> {
    return this.call("biz_invite_preview", { p_user: userId, p_token_hash: tokenHash });
  }

  join(user: Omit<Person, "name">, tokenHash: string): Promise<Mine> {
    return this.call("biz_join", { p_user: user.userId, p_email: user.email, p_token_hash: tokenHash });
  }

  /** Takes what may ring now, for all shops; only for sending. */
  takeNotices(now: Date): Promise<TakenNotices[]> {
    return this.call("biz_notices_take", { p_now: now.toISOString() });
  }

  noticesSent(ids: readonly string[], gone: readonly string[], now: Date): Promise<unknown> {
    return this.call("biz_notices_sent", { p_ids: ids, p_gone: gone, p_now: now.toISOString() });
  }

  forShop(scope: Scope) {
    const who = { p_shop: scope.shopId, p_user: scope.userId };
    return {
      update: (changes: Partial<ShopInput>) =>
        this.call<Mine>("biz_update_shop", { ...who, p_changes: changes }),
      team: () => this.call<Team>("biz_team", who),
      addInvite: (name: string, role: StaffRole, tokenHash: string) =>
        this.call<Invite>("biz_add_invite", { ...who, p_name: name, p_role: role, p_token_hash: tokenHash }),
      renewInvite: (id: string, role: StaffRole | null, tokenHash: string) =>
        this.call<Invite>("biz_renew_invite", { ...who, p_invite: id, p_role: role, p_token_hash: tokenHash }),
      cancelInvite: (id: string) => this.call<{ ok: true }>("biz_cancel_invite", { ...who, p_invite: id }),
      changeRole: (member: string, role: StaffRole) =>
        this.call<{ ok: true }>("biz_change_role", { ...who, p_member: member, p_role: role }),
      setLimit: (member: string, limit: number | null) =>
        this.call<{ ok: true }>("biz_set_limit", { ...who, p_member: member, p_limit: limit }),
      removeMember: (member: string) => this.call<{ ok: true }>("biz_remove_member", { ...who, p_member: member }),
      changes: (limit: number, offset: number) =>
        this.call<{ total: number; rows: Change[] }>("biz_change_list", { ...who, p_limit: limit, p_offset: offset }),

      overview: () => this.call<Overview>("biz_overview", who),
      findProducts: (query: string, limit: number) =>
        this.call<{ rows: (Product & { match: number })[] }>("biz_product_find", { ...who, p_query: query, p_limit: limit }),
      products: (ids: readonly string[]) => this.call<Product[]>("biz_product_get", { ...who, p_ids: ids }),
      takenNames: (names: readonly string[]) => this.call<string[]>("biz_product_taken", { ...who, p_names: names }),
      listProducts: (page: ProductQuery) =>
        this.call<ProductPage>("biz_product_list", {
          ...who, p_filter: page.filter, p_query: page.query, p_category: page.category, p_limit: page.limit, p_offset: page.offset,
        }),
      /** products page: a style with all its sizes and colours is one row */
      goods: (page: ProductQuery) =>
        this.call<GoodsPage>("biz_goods_list", {
          ...who, p_filter: page.filter, p_query: page.query, p_category: page.category, p_limit: page.limit, p_offset: page.offset,
        }),
      styles: (ids: readonly string[]) => this.call<Style[]>("biz_style_get", { ...who, p_ids: ids }),
      sets: () => this.call<GoodsSet[]>("biz_set_list", who),
      styleWords: () => this.call<StyleWords>("biz_style_words", who),
      styleHistory: (style: string, from: string, to: string, zone: string, limit: number) =>
        this.call<{ name: string; total: number; rows: (StockMove & { part: string })[] }>("biz_style_history", {
          ...who, p_style: style, p_from: from, p_to: to, p_zone: zone, p_limit: limit,
        }),
      stockHistory: (product: string, from: string, to: string, zone: string, limit: number) =>
        this.call<StockHistory>("biz_stock_history", {
          ...who, p_product: product, p_from: from, p_to: to, p_zone: zone, p_limit: limit,
        }),

      findPeople: (kind: Customer["kind"], query: string, limit: number) =>
        this.call<{ rows: (Customer & { match: number })[] }>("biz_person_find", { ...who, p_kind: kind, p_query: query, p_limit: limit }),
      person: (id: string) => this.call<Customer>("biz_person_get", { ...who, p_person: id }),
      customers: (query: string | null, owing: boolean, limit: number, offset: number) =>
        this.call<{ total: number; owed: number; rows: Customer[] }>("biz_customer_list", { ...who, p_query: query, p_owing: owing, p_limit: limit, p_offset: offset }),
      ledger: (person: string, from: string, to: string, limit: number) =>
        this.call<Ledger>("biz_customer_ledger", { ...who, p_person: person, p_from: from, p_to: to, p_limit: limit }),
      sales: (list: { from: string; to: string; person: string | null; state: SaleState; limit: number; offset: number }) =>
        this.call<{ total: number; sum: number; open: number; rows: SaleRow[] }>("biz_sale_list", {
          ...who, p_from: list.from, p_to: list.to, p_person: list.person, p_state: list.state, p_limit: list.limit, p_offset: list.offset,
        }),
      /** seller: the name of somebody of the team; `sellers` holds who that is */
      sold: (list: { from: string; to: string; person: string | null; seller: string | null; state: SaleState; limit: number; offset: number }) =>
        this.call<{ sellers: Seller[]; total: number; sum: number; open: number; rows: SoldRow[] }>("biz_sold_goods", {
          ...who, p_from: list.from, p_to: list.to, p_person: list.person, p_seller: list.seller, p_state: list.state, p_limit: list.limit, p_offset: list.offset,
        }),
      payments: (person: string, amount: number | null, day: string | null) =>
        this.call<{ rows: { id: string; amount: number; method: string; day: string; note: string | null }[] }>("biz_payment_find", { ...who, p_person: person, p_amount: amount, p_day: day }),
      sale: (no: number) => this.call<Sale>("biz_sale_get", { ...who, p_no: no }),

      suppliers: (query: string | null, owing: boolean, limit: number, offset: number) =>
        this.call<{ total: number; owed: number; rows: Customer[] }>("biz_supplier_list", { ...who, p_query: query, p_owing: owing, p_limit: limit, p_offset: offset }),
      supplierLedger: (person: string, from: string, to: string, limit: number) =>
        this.call<SupplierLedger>("biz_supplier_ledger", { ...who, p_person: person, p_from: from, p_to: to, p_limit: limit }),
      purchases: (list: { from: string; to: string; person: string | null; state: SaleState; limit: number; offset: number }) =>
        this.call<{ total: number; sum: number; open: number; rows: PurchaseRow[] }>("biz_purchase_list", {
          ...who, p_from: list.from, p_to: list.to, p_person: list.person, p_state: list.state, p_limit: list.limit, p_offset: list.offset,
        }),
      purchase: (no: number) => this.call<Purchase>("biz_purchase_get", { ...who, p_no: no }),
      /** bills that could be the same paper */
      purchaseTwice: (bill: { person: string; bill_no: string | null; day: string; total: number }) =>
        this.call<{ rows: { no: number; day: string; total: number; bill_no: string | null; same_number: boolean }[] }>("biz_purchase_twice", {
          ...who, p_person: bill.person, p_bill: bill.bill_no, p_day: bill.day, p_total: bill.total,
        }),
      purchasePhoto: (no: number) => this.call<StoredFile>("biz_purchase_photo", { ...who, p_no: no }),

      orders: (list: { kind: OrderKind; state: OrderState | "all"; person: string | null; today: string; limit: number; offset: number }) =>
        this.call<OrderList>("biz_order_list", {
          ...who, p_kind: list.kind, p_state: list.state, p_person: list.person, p_today: list.today, p_limit: list.limit, p_offset: list.offset,
        }),
      /** has this customer an open order with exactly these goods for this day, whoever wrote it? */
      sameOrder: async (person: string, day: string | null, items: readonly { product_id: string | undefined; base_qty: number }[]): Promise<boolean> =>
        (await this.call<{ same: boolean }>("biz_order_same", { ...who, p_person: person, p_for_day: day, p_items: items })).same,
      deliveryMatch: (order: number | null, person: string | null, items: readonly { id: string; base_qty: number }[], day: string | null) =>
        this.call<{ stamp?: string | null; order_no?: number | null; bills?: number[] }>("biz_delivery_match",
          { ...who, p_order: order, p_person: person, p_items: items, p_day: day })
          // a database from before this change does not know the question: nothing is compared, and it saves by its old rules
          .catch((error: unknown) => { if (error instanceof BusinessNotReady) return {} as { stamp?: string | null; order_no?: number | null; bills?: number[] }; throw error; }),
      order: (kind: OrderKind, no: number) => this.call<Order>("biz_order_get", { ...who, p_kind: kind, p_no: no }),
      /** base units that open orders hold, by product id */
      /** every purchase rate and every thaan in stock, and what open orders hold */
      /** Goods that came at several purchase rates show them all in a list. */
      withRates: async <T extends Product | Style>(rows: readonly T[]): Promise<T[]> => {
        const each = rows.flatMap((row) => ("rows" in row ? row.rows : [row as Product])).filter((row) => typeof row.cost === "number" && row.stock > 0);
        const parts = each.length === 0 ? {} : await this.call<StockParts>("biz_stock_parts", { ...who, p_ids: each.map((row) => row.id) });
        const rated = <P extends Product>(row: P): P => {
          const costs = [...new Set((parts[row.id]?.groups ?? []).flatMap(({ cost }) => (typeof cost === "number" ? [cost] : [])))];
          return row.cost === undefined || costs.length < 2 ? row : { ...row, costs };
        };
        return rows.map((row) => ("rows" in row ? { ...row, rows: row.rows.map(rated) } : rated(row as Product)) as T);
      },
      parts: async (ids: readonly string[]): Promise<StockParts> => (ids.length === 0 ? {} : this.call<StockParts>("biz_stock_parts", { ...who, p_ids: ids })),
      promised: (ids: readonly string[]) => this.call<Record<string, number>>("biz_order_promised", { ...who, p_ids: ids }),
      /** product: also the id of a product in sizes and colours, for all of them */
      given: (list: { state: "open" | "done" | "all"; person?: string | null; product?: string | null; ids?: readonly string[]; limit?: number; offset?: number }) =>
        this.call<GivenList>("biz_given_list", {
          ...who, p_state: list.state, p_person: list.person ?? null, p_product: list.product ?? null, p_ids: list.ids ?? null, p_limit: list.limit ?? 200, p_offset: list.offset ?? 0,
        }),
      rateLists: () => this.call<{ rows: RateListRow[] }>("biz_rate_list_all", who),
      rateList: (id: string) => this.call<RateList>("biz_rate_list_get", { ...who, p_list: id }),
      areas: () => this.call<Areas>("biz_area_list", who),

      places: () => this.call<{ rows: Place[] }>("biz_place_list", who),
      placeStock: (place: string, query: string | null, limit: number, offset: number) =>
        this.call<PlaceStock>("biz_place_stock", { ...who, p_place: place, p_query: query, p_limit: limit, p_offset: offset }),
      /** where these products lie, by product id; the shop itself is always in the list */
      productPlaces: (ids: readonly string[]) => this.call<Record<string, PlaceQty[]>>("biz_product_places", { ...who, p_ids: ids }),
      placeMoves: (limit: number, offset: number) =>
        this.call<{ total: number; rows: PlaceMove[] }>("biz_place_moves", { ...who, p_limit: limit, p_offset: offset }),
      expiring: (list: { today: string; days: number; category: string | null; limit: number; offset: number }) =>
        this.call<ExpiryList>("biz_expiry_list", {
          ...who, p_today: list.today, p_days: list.days, p_category: list.category, p_limit: list.limit, p_offset: list.offset,
        }),

      staff: (list: { employee: string | null; from: string; to: string; today: string }) =>
        this.call<{ rows: Employee[] }>("biz_staff_list", { ...who, p_employee: list.employee, p_from: list.from, p_to: list.to, p_today: list.today }),
      /** month: the first day of it */
      salarySheet: (employee: string, month: string, today: string) =>
        this.call<SalarySheet>("biz_salary_sheet", { ...who, p_employee: employee, p_month: month, p_today: today }),
      salaries: (month: string, today: string) =>
        this.call<{ month: string; rows: SalarySheet[] }>("biz_salary_list", { ...who, p_month: month, p_today: today }),
      tax: () => this.call<TaxSettings>("biz_tax_get", who),
      gstReport: (from: string, to: string) => this.call<GstReport>("biz_gst_report", { ...who, p_from: from, p_to: to }),

      balances: () => this.call<Balances>("biz_balances", who),
      cashBook: (account: string | null, from: string, to: string, limit: number) =>
        this.call<CashBook>("biz_cash_book", { ...who, p_account: account, p_from: from, p_to: to, p_limit: limit }),
      expenses: (list: { from: string; to: string; category: string | null; limit: number; offset: number }) =>
        this.call<ExpenseList>("biz_expense_list", {
          ...who, p_from: list.from, p_to: list.to, p_category: list.category, p_limit: list.limit, p_offset: list.offset,
        }),
      /** in_balance: today's balance still holds it, nobody counted since */
      expense: (no: number) => this.call<Expense & { in_balance: boolean }>("biz_expense_get", { ...who, p_no: no }),

      profitReport: (from: string, to: string, group: ProfitGroup) =>
        this.call<ProfitFigures>("biz_profit_report", { ...who, p_from: from, p_to: to, p_group: group }),
      salesReport: (from: string, to: string, group: SalesGroup) =>
        this.call<SalesFigures>("biz_sales_report", { ...who, p_from: from, p_to: to, p_group: group }),
      duesReport: (kind: "collect" | "pay", today: string) => this.call<Dues>("biz_dues_report", { ...who, p_kind: kind, p_today: today }),
      stockWorth: (kind: "value" | "not_selling", days: number, today: string, zone: string) =>
        this.call<StockWorth>("biz_stock_report", { ...who, p_kind: kind, p_days: days, p_today: today, p_zone: zone }),
      runningOut: (days: number, today: string, zone: string) =>
        this.call<RunningOut>("biz_stock_report", { ...who, p_kind: "running_out", p_days: days, p_today: today, p_zone: zone }),
      changeReport: (list: { from: string; to: string; zone: string; member: string | null; limit: number; offset: number }) =>
        this.call<{ total: number; members: string[]; rows: Change[] }>("biz_change_report", {
          ...who, p_from: list.from, p_to: list.to, p_zone: list.zone, p_member: list.member, p_limit: list.limit, p_offset: list.offset,
        }),
      personReport: (list: { from: string; to: string; zone: string; member: string | null }) =>
        this.call<{ members: string[]; rows: PersonRow[] }>("biz_person_report", { ...who, p_from: list.from, p_to: list.to, p_zone: list.zone, p_member: list.member }),
      /** a report of an own chat, exactly as it was shown there */
      chatReport: (chat: string, report: string) => this.call<Report>("biz_chat_report", { ...who, p_chat: chat, p_report: report }),

      startChat: (chat: { id: string; messageId: string; title: string; text: string; files: readonly string[] }) =>
        this.call<{ answer_id: string }>("biz_chat_start", {
          ...who, p_chat: chat.id, p_message: chat.messageId, p_title: chat.title, p_text: chat.text, p_files: chat.files,
        }),
      finishChat: (answer: { id: string; text: string; parts: unknown; status: "done" | "failed"; usage: unknown }) =>
        this.call<{ ok: true }>("biz_chat_finish", {
          ...who, p_answer: answer.id, p_text: answer.text, p_parts: answer.parts, p_status: answer.status, p_usage: answer.usage,
        }),
      chats: (limit: number, offset: number) =>
        this.call<{ total: number; rows: ChatRow[] }>("biz_chat_list", { ...who, p_limit: limit, p_offset: offset }),
      chat: (id: string, limit: number, before: number | null) =>
        this.call<Chat>("biz_chat_read", { ...who, p_chat: id, p_limit: limit, p_before: before }),
      hideChat: (id: string) => this.call<{ ok: true }>("biz_chat_hide", { ...who, p_chat: id }),
      addFile: (file: { id: string; name: string; mime: string; size: number; path: string }) =>
        this.call<{ id: string; name: string }>("biz_file_add", {
          ...who, p_file: file.id, p_name: file.name, p_mime: file.mime, p_size: file.size, p_path: file.path,
        }),
      file: (id: string) => this.call<StoredFile>("biz_file_get", { ...who, p_file: id }),

      addDraft: (draft: NewDraft) =>
        this.call<Draft>("biz_draft_add", {
          ...who, p_draft: draft.id, p_chat: draft.chatId, p_answer: draft.answerId, p_kind: draft.kind, p_input: draft.input,
          p_payload: draft.payload, p_card: draft.card, p_hash: draft.hash, p_replaces: draft.replaces,
        }),
      draft: (id: string) => this.call<DraftDetails>("biz_draft_get", { ...who, p_draft: id }),
      denyDraft: (id: string) => this.call<Draft>("biz_draft_deny", { ...who, p_draft: id }),
      checks: (list: { state: "open" | "seen" | "all"; member: string | null; from: string | null; to: string | null; no: number | null; zone: string; limit: number; offset: number }) =>
        this.call<CheckList>("biz_check_list", {
          ...who, p_state: list.state, p_member: list.member, p_from: list.from, p_to: list.to, p_zone: list.zone, p_no: list.no, p_limit: list.limit, p_offset: list.offset,
        }),
      /** first: this press closed it; otherwise somebody was faster */
      closeCheck: (no: number, note: string | null) =>
        this.call<{ first: boolean; seen_by: string; seen_at: string; note: string | null }>("biz_check_close", { ...who, p_no: no, p_note: note }),
      notices: (limit: number, offset: number) =>
        this.call<{ unread: number; total: number; rows: NoticeRow[] }>("biz_notice_list", { ...who, p_limit: limit, p_offset: offset }),
      /** null: everything */
      readNotice: (id: string | null) => this.call<{ ok: true }>("biz_notice_read", { ...who, p_notice: id }),
      noticeSettings: (zone: string, changes: Partial<Omit<NoticeSettings, "kinds" | "zone" | "devices">>) =>
        this.call<NoticeSettings>("biz_notice_set", { ...who, p_zone: zone, p_changes: changes }),
      addDevice: (device: PushDevice) =>
        this.call<{ new: boolean }>("biz_device_add", { ...who, p_endpoint: device.endpoint, p_p256dh: device.p256dh, p_auth: device.auth }),
      removeDevice: (endpoint: string) => this.call<{ ok: true }>("biz_device_off", { ...who, p_endpoint: endpoint }),
      askFor: (draft: string, hash: string) => this.call<Draft>("biz_ask", { ...who, p_draft: draft, p_hash: hash }),
      asks: () => this.call<{ rows: AskRow[] }>("biz_ask_list", who),
      openAsk: (id: string) => this.call<OpenAsk>("biz_ask_get", { ...who, p_ask: id }),
      answerAsk: (id: string, allow: boolean) => this.call<OpenAsk>("biz_ask_answer", { ...who, p_ask: id, p_allow: allow }),
      saveDraft: (id: string, hash: string) => this.call<Draft>("biz_draft_save", { ...who, p_draft: id, p_hash: hash }),
    };
  }
}

/** Everything one person may do with the data of one shop. */
export type ShopDoor = ReturnType<BusinessStore["forShop"]>;
