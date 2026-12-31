import { problem, type Problem } from "./problems.js";
import type { SaleInput } from "./inputs.js";
import { BusinessProblem, type Order, type ShopDoor } from "./store.js";

/**
 * Goods that go out, or are ordered, as an accepted price offer has them: what stands in it is settled, so its rate and its
 * prices are read from the record and never taken from a chat or a screen.
 */

type Item = { product_id: string; unit: string; price: number | null; discount: number | null };
type Sets = NonNullable<SaleInput["sets"]>;

export async function openOffer(shop: ShopDoor, no: number, person: string | null): Promise<Order | Problem> {
  const old = await shop.order("quotation", no).catch((error: unknown) => {
    if (error instanceof BusinessProblem && error.code === "not_found") return null;
    throw error;
  });
  if (old === null) return problem("not_found", `There is no quotation ${no}.`, "Look for it with list_orders, kind quotation. When there is none, send null in from_quotation.");
  if (old.person !== null && old.person.id !== person) return problem("other_customer", `Quotation ${no} belongs to ${old.person.name}.`, "Take the quotation of this customer, or send null in from_quotation.");
  return old;
}

const same = (said: number | null, price: number) => said === null || Math.abs(said - price) < 0.01;
/** The prices of the offer on the lines that stand in it. A line in another unit, or with another amount, is not of the offer. */
export const offered = <T extends Item>(old: Order, items: readonly T[]): (T & { agreed?: boolean })[] => items.map((item) => {
  const line = old.items.find((one) => one.set === undefined && one.product_id === item.product_id && one.unit === item.unit);
  return line === undefined || !same(item.price, line.price) ? item : { ...item, price: line.price, discount: item.discount ?? line.discount, agreed: true };
});
export const offeredSets = (old: Order, sets: Sets): Sets => sets.map((set) => {
  const line = old.items.find((one) => one.set?.id === set.set_id)?.set;
  return line === undefined || !same(set.price, line.price) ? set : { ...set, price: line.price, agreed: true };
});
