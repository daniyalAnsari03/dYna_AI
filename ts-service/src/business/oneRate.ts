import type { Run } from "./registry.js";
import { bothRates, type Rates, type Sold } from "./rules/rates.js";

/**
 * "Wholesale or retail?" is only a question where a product has both rates (owner, 2026-12-31). The rate to use when
 * nothing on the card has both; null when the person has to say it, or when the goods are not known.
 */
export async function onlyRate(run: Pick<Run, "shop">, input: Record<string, unknown>): Promise<Sold | null> {
  const items = (input.items ?? []) as { product_id?: string; given_id?: string }[];
  const sets = (input.sets ?? []) as { set_id: string }[];
  const given = items.flatMap((item) => (typeof item.given_id === "string" ? [item.given_id] : []));
  const rows = given.length === 0 ? [] : (await run.shop.given({ state: "all", ids: given })).rows;
  const ids = [...new Set([...items.flatMap((item) => (typeof item.product_id === "string" ? [item.product_id] : [])), ...rows.map((row) => row.product_id)])];
  const wanted = [...new Set(sets.map((set) => set.set_id))];
  const goods: Rates[] = [...(ids.length === 0 ? [] : await run.shop.products(ids)), ...(wanted.length === 0 ? [] : (await run.shop.sets()).filter((set) => wanted.includes(set.id)))];
  return goods.length < ids.length + wanted.length ? null : oneRateOf(goods);
}
export function oneRateOf(goods: readonly Rates[]): Sold | null {
  if (goods.length === 0 || goods.some(bothRates)) return null;
  // without any rate the card is refused for that; nothing to ask here either
  return goods.some((one) => (one.retail ?? 0) > 0) || goods.every((one) => (one.wholesale ?? 0) <= 0) ? "retail" : "wholesale";
}
