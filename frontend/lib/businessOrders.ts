import { t } from "./businessWords";
import { tsRequest } from "./api";
import type { MyBusiness, Role } from "./business";
import type { Customer, Method, Page, SaleItem } from "./businessSales";
import { coloursIn, joined } from "./businessStyles";
import { downloadFile, zone, send as sendWith, type ShownCard } from "./businessWork";

/** Orders, quotations, price lists and areas of dYna Business: the shapes and the calls. */

export type OrderKind = "order" | "quotation";
export type OrderState = "open" | "delivered" | "cancelled";
export type OrderRow = {
  no: number;
  kind: OrderKind;
  state: OrderState;
  day: string;
  /** the day the goods are wanted, or the last day of a quotation */
  for_day: string | null;
  person: string | null;
  total: number;
  sale_no: number | null;
  by: string;
  /** how many lines there are; items holds the first ones */
  lines: number;
  items: { name: string; qty: number; unit: string }[];
};
export type OrderList = Page<OrderRow> & { sum: number; due: number };
export type Order = Omit<OrderRow, "person" | "lines" | "items"> & {
  price_kind: "retail" | "wholesale";
  person: Customer | null;
  note: string | null;
  closed_by: string | null;
  /** goods that are not there; with one of them the order cannot be delivered */
  short?: { name: string; colour: string | null; ordered: string; there: string; missing: string }[];
  items: Pick<SaleItem, "product_id" | "name" | "qty" | "unit" | "base_qty" | "base_unit" | "price" | "discount" | "net" | "set">[];
};
export type OrderForm = {
  kind: OrderKind;
  person_id: string | null;
  price_kind: "retail" | "wholesale";
  items: { product_id: string; qty: number; unit: string; price: number | null; discount: number | null }[];
  sets?: { set_id: string; colour: string | null; qty: number; price: number | null }[];
  for_day: string | null;
  date: string;
  note: string | null;
  /** the offer that the customer accepted: the server takes its prices */
  from_quotation?: number;
};
export type RateListRow = { id: string; name: string; prices: number; customers: number };
/** price: of one base unit; cost only for a role that may see purchase rates */
export type RateItem = { product_id: string; name: string; base_unit: string; price: number; retail: number | null; wholesale: number | null; cost?: number | null; style_id?: string; style?: string };
export type RateList = { id: string; name: string; rev: number; items: RateItem[]; people: { id: string; name: string }[] };
export type Area = { name: string; customers: number; owed: number; seller_id: string | null; seller: string | null };
export type Areas = { rows: Area[]; without: number; members: { user_id: string; name: string; role: Role }[] };

export const PAPER: Record<OrderKind, string> = { get order() { return t("Order"); }, get quotation() { return t("Price offer"); } };

const seller = ({ me }: MyBusiness) => me.role !== "accounts";
const heads = ({ me }: MyBusiness) => me.role === "owner" || me.role === "manager";
export const takesOrders = (business: MyBusiness) => seller(business) && business.shop.sections.includes("orders");
export const quotes = (business: MyBusiness) => seller(business) && business.shop.sections.includes("quotations");
export const hasAreas = (business: MyBusiness) => heads(business) && business.shop.sections.includes("salesmen");

type Made = { card: ShownCard };
const send = (path: string, requestId: string, body: object) =>
  sendWith<Made>(`/business/${path}`, "POST", { request_id: requestId, ...body });

export const listOrders = (query: { kind: OrderKind; state: OrderState | "all"; offset: number }) =>
  tsRequest<OrderList>(`/business/orders?${new URLSearchParams({ kind: query.kind, state: query.state, timezone: zone(), limit: "50", offset: String(query.offset) })}`);
export const getOrder = (kind: OrderKind, no: number) => tsRequest<Order>(`/business/orders/${kind}/${no}`);
export const downloadOrder = (kind: OrderKind, no: number) => downloadFile(`/business/orders/${kind}/${no}/paper`, `${kind}-${no}.pdf`);
export const listRates = () => tsRequest<{ rows: RateListRow[] }>("/business/rates");
export const getRates = (id: string) => tsRequest<RateList>(`/business/rates/${id}`);
export const listAreas = () => tsRequest<Areas>("/business/areas");

/** These only make the card. It is saved with its own Save button. */
export const checkOrder = (requestId: string, form: OrderForm) => send("orders", requestId, form);
export const checkStatus = (requestId: string, no: number, body: { link_sale_no?: number; status: "delivered" | "cancelled"; paid: number | null; method: Method | null; date: string }) =>
  send(`orders/order/${no}/status`, requestId, body);
export const checkRates = (
  requestId: string,
  list: RateList | null,
  body: { name: string; person_ids: string[]; items: { product_id: string; price: number }[]; remove?: boolean },
) => send("rates", requestId, { list_id: list?.id ?? null, rev: list?.rev ?? null, ...body });

export const saveArea = (requestId: string, body: { from: string | null; name: string; seller_id: string | null }) => send("areas", requestId, body);

/** "20 piece Blue mug, 2 carton Old plate and 3 more" */
export function goodsText({ items, lines }: Pick<OrderRow, "items" | "lines">, most = 2): string {
  const shown = items.slice(0, most).map((item) => `${item.qty.toLocaleString("en-US", { maximumFractionDigits: 3 })} ${item.unit} ${item.name}`);
  return `${shown.join(", ")}${lines > shown.length ? t` and ${lines - shown.length} more` : ""}`;
}

/** The colours of the goods of an order, also of those that the text does not name. */
export const goodsColours = ({ items }: Pick<OrderRow, "items">): string[] => joined(items.flatMap((item) => coloursIn(item.name)));

/** The pill of an order: an open one also says when it is late. */
export function orderPill({ kind, state, for_day }: Pick<OrderRow, "kind" | "state" | "for_day">, today: string): { text: string; bad: boolean } | null {
  if (kind === "quotation") return for_day !== null && for_day < today ? { text: t("Over"), bad: true } : null;
  if (state === "delivered") return { text: t("Delivered"), bad: false };
  if (state === "cancelled") return { text: t("Cancelled"), bad: true };
  if (for_day === null || for_day > today) return { text: t("Open"), bad: false };
  return { text: for_day === today ? t("Today") : t("Late"), bad: true };
}
