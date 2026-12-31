import { t } from "./businessWords";
import { tsRequest } from "./api";
import { leads, type MyBusiness } from "./business";
import type { Method, Page } from "./businessSales";
import { amount, send as sendWith, type ShownCard } from "./businessWork";

/** Goods another shop took to show to a customer: the shapes and the calls. They stay in stock until they are sold there or come back. */

export type GivenMove = { what: "sold" | "back"; qty: number; day: string; sale_no: number | null };
/** sold, back, left and the moves are in the base unit */
export type Given = {
  id: string;
  no: number;
  person_id: string;
  person: string;
  phone: string | null;
  product_id: string;
  name: string;
  qty: number;
  unit: string;
  base_qty: number;
  base_unit: string;
  sold: number;
  back: number;
  left: number;
  day: string;
  note: string | null;
  by: string;
  moves: GivenMove[];
};
export type Away = { qty: number; unit: string; base: number; base_unit: string };
export type GivenList = Page<Given> & { shops: number; away: Away[] };

/** Only the owner and managers see who has the goods. */
export const givesGoods = (business: MyBusiness) => leads(business) && business.shop.sections.includes("sales");

type Item = { given_id: string; qty: number | null; unit: string | null };
const send = (path: string, requestId: string, body: object) =>
  sendWith<{ card: ShownCard }>(`/business/given${path}`, "POST", { request_id: requestId, ...body });

export const listGiven = (state: "open" | "done", offset: number) =>
  tsRequest<GivenList>(`/business/given?${new URLSearchParams({ state, limit: "50", offset: String(offset) })}`);
/** These only make the card. It is saved with its own Save button. */
export const checkGive = (requestId: string, body: { person_id: string | null; new_name: string | null; date: string; note: string | null; items: { product_id: string; qty: number; unit: string }[] }) => send("", requestId, body);
export const checkBack = (requestId: string, body: { date: string; note: string | null; items: Item[] }) => send("/back", requestId, body);
export const checkSold = (requestId: string, body: {
  date: string; note: string | null; items: (Item & { price: number | null })[]; price_kind: "retail" | "wholesale";
  bill_discount: number | null; paid: number | null; method: Method | null; due_on: string | null;
}) => send("/sold", requestId, body);

const withBase = (count: number, unit: string, base: number, baseUnit: string) =>
  unit.toLowerCase() === baseUnit.toLowerCase() ? `${amount(base)} ${baseUnit}` : `${amount(count)} ${unit} (${amount(base)} ${baseUnit})`;
/** "1 thaan (25 gaz)"; only "10 gaz" when it is no simple part of a thaan */
export function givenText(row: Pick<Given, "qty" | "unit" | "base_qty" | "base_unit">, base: number): string {
  const count = (base * row.qty) / row.base_qty;
  const simple = count > 0 && Math.abs(count * 4 - Math.round(count * 4)) < 1e-6;
  return simple ? withBase(count, row.unit, base, row.base_unit) : `${amount(base)} ${row.base_unit}`;
}
export const awayText = (away: readonly Away[]) => (away.length === 0 ? t("Nothing") : away.map((sum) => withBase(sum.qty, sum.unit, sum.base, sum.base_unit)).join(", "));
export const moveText = (row: Given, move: GivenMove) => `${move.what === "sold" ? t("Sold") : t("Came back")} ${givenText(row, move.qty)}${move.sale_no === null ? "" : t`, sale ${move.sale_no}`}`;
/** The unit it was given in and the base unit, to write a part of it. */
export const givenUnits = (row: Pick<Given, "unit" | "base_unit">) => [...new Set([row.unit, row.base_unit])];
