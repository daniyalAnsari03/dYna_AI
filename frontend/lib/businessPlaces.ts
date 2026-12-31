import { t } from "./businessWords";
import { tsRequest } from "./api";
import { leads, type MyBusiness } from "./business";
import type { Page } from "./businessSales";
import { zone, send as sendWith, type ShownCard } from "./businessWork";

/** Places of goods and expiry dates of dYna Business: the shapes and the calls. */

/** main: the shop itself, where goods are bought, sold and counted */
export type Place = { id: string; name: string; main: boolean; products: number };
export type PlaceQty = Pick<Place, "id" | "name" | "main"> & { qty: number };
export type PlaceGoods = { product_id: string; name: string; base_unit: string; qty: number; stock: number };
export type PlaceStock = Page<PlaceGoods> & Pick<Place, "id" | "name" | "main">;
export type PlaceMove = { at: string; name: string; qty: number; unit: string; from: string; to: string; by: string };
/** value, purchase_no and supplier are not sent to a salesman */
export type ExpiryRow = {
  product_id: string;
  name: string;
  base_unit: string;
  qty: number;
  expiry: string;
  days_left: number;
  value?: number | null;
  purchase_no?: number;
  supplier?: string;
};
export type ExpiryList = Page<ExpiryRow> & { expired: number };

const seesGoods = ({ me }: MyBusiness) => me.role !== "accounts";
export const hasPlaces = (business: MyBusiness) => seesGoods(business) && business.shop.sections.includes("warehouse");
export const hasExpiry = (business: MyBusiness) => seesGoods(business) && business.shop.sections.includes("expiry");
export const movesGoods = (business: MyBusiness) => leads(business) && hasPlaces(business);

type Made = { card: ShownCard };
const send = (path: string, requestId: string, body: object) =>
  sendWith<Made>(`/business/${path}`, "POST", { request_id: requestId, ...body });
const page = (offset: number) => ({ limit: "50", offset: String(offset) });

export const listPlaces = () => tsRequest<{ rows: Place[] }>("/business/places");
export const listPlaceGoods = (id: string, query: string, offset: number) =>
  tsRequest<PlaceStock>(`/business/places/${id}?${new URLSearchParams({ query, ...page(offset) })}`);
export const listMoves = (offset: number) => tsRequest<Page<PlaceMove>>(`/business/places/moves?${new URLSearchParams(page(offset))}`);
/** Where one product lies; the shop itself is always in the list. */
export const productPlaces = (id: string) => tsRequest<{ rows: PlaceQty[] }>(`/business/products/${id}/places`);
export const listExpiry = (days: number, offset: number) =>
  tsRequest<ExpiryList>(`/business/expiry?${new URLSearchParams({ days: String(days), timezone: zone(), ...page(offset) })}`);

export const savePlace = (requestId: string, body: { warehouse_id: string | null; name: string; remove?: boolean }) => send("places", requestId, body);
/** This only makes the card. It is saved with its own Save button. */
export const checkTransfer = (requestId: string, body: { product_id: string; qty: number; unit: string; from_id: string; to_id: string }) =>
  send("places/move", requestId, body);

/** "3 days left", "Last day today", "Expired 2 days ago" */
export function leftText(days: number): string {
  if (days === 0) return t("Last day today");
  const count = Math.abs(days);
  const text = `${count.toLocaleString("en-US")} ${count === 1 ? "day" : "days"}`;
  return days > 0 ? t`${text} left` : t`Expired ${text} ago`;
}
