import { emptyCard, type Card } from "./cards.js";
import type { TransferInput, WarehouseInput } from "./inputs.js";
import { problem, type Problem } from "./problems.js";
import { MAX_QTY, qty, roundQty } from "./rules/money.js";
import { findUnit, unitKey, unitNames } from "./rules/units.js";
import { goesOut, movedTake } from "./thaanWork.js";
import type { Place, PlaceQty, Product } from "./store.js";
import type { Desk, WorkedOut } from "./workOut.js";

/** Places of goods: the shop itself and the godowns. Moving goods changes neither stock nor value. */

const squash = (text: string) => text.replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, " ").trim();
const NO_PLACE = problem("not_found", "This place is not in the shop.", "Take the id of a place from the facts.");

/** "5 piece in Shop, 20 piece in Back store" */
export const placesText = (places: readonly PlaceQty[], unit: string): string =>
  places.map((place) => `${qty(place.qty)} ${unit} in ${place.name}`).join(", ");

/** Sales, losses and returns happen in the shop itself: says when the goods lie somewhere else. */
export async function warnElsewhere(leaving: readonly { product: Pick<Product, "id" | "name" | "stock" | "base_unit" | "with_others">; base: number }[], desk: Desk, card: Card): Promise<void> {
  // more than the whole stock has its own warning
  const enough = leaving.filter(({ product, base }) => base <= product.stock);
  if (!desk.places || enough.length === 0) return;
  const lies = await desk.shop.productPlaces(enough.map(({ product }) => product.id));
  for (const { product, base } of enough) {
    const places = lies[product.id] ?? [];
    const here = places.find((place) => place.main);
    const free = here === undefined ? 0 : roundQty(here.qty - (product.with_others ?? 0));
    if (here === undefined || base <= free) continue;
    card.warnings.push(`${product.name}: only ${qty(Math.max(free, 0))} ${product.base_unit} are in ${here.name}, ${placesText(places.filter((place) => !place.main), product.base_unit)}.`);
  }
}

export async function warehouse(input: WarehouseInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { rows } = await desk.shop.places();
  const old = input.warehouse_id === null ? null : rows.find((row) => row.id === input.warehouse_id);
  if (old === undefined) return NO_PLACE;
  const name = squash(input.name).slice(0, 60).trim();
  if (name === "") return problem("missing_name", "A place needs a name.", "Ask for the name.");
  if (rows.some((row) => row.id !== old?.id && row.name.toLowerCase() === name.toLowerCase())) {
    return problem("name_taken", `There is a place with the name "${name}" already.`, "Ask for another name.");
  }
  if (input.remove) {
    if (old === null) return NO_PLACE;
    if (old.main) return problem("main_place", "You cannot remove your main shop.", "Say so.");
    if (old.products > 0) return problem("not_empty", `There are goods in ${old.name}. Move them first.`, "Offer to move them.");
  }
  const card = emptyCard(old === null ? "Add this place?" : input.remove ? "Remove this place?" : "Save this name?", old?.name ?? name);
  if (old !== null && !input.remove) {
    if (old.name === name) return problem("no_change", `It is already called ${name}.`, "Say so.");
    card.lines.push({ label: "Name", value: { from: old.name, to: name } });
  }
  return { payload: { id: old?.id ?? null, name: input.remove ? old!.name : name, gone: input.remove }, card, facts: { name } };
}

export async function transfer(input: TransferInput, desk: Desk): Promise<WorkedOut | Problem> {
  const [found, { rows }] = await Promise.all([desk.shop.products([input.product_id]), desk.shop.places()]);
  const product = found[0];
  if (product === undefined) return problem("not_found", "This product is not in the shop.", "Call find_product and use a product_id from its answer.");
  const [from, to] = [input.from_id, input.to_id].map((id) => rows.find((row) => row.id === id)) as [Place | undefined, Place | undefined];
  if (from === undefined || to === undefined) return NO_PLACE;
  if (from.id === to.id) return problem("same_place", "Choose a different place.", "Ask from where and to where.");
  const unit = findUnit(product, input.unit);
  if (unit === null) {
    return problem("unknown_unit", `${product.name} is kept in ${unitNames(product).join(", ")}; "${squash(input.unit).slice(0, 30)}" is not one of its units.`, "Ask how many of a known unit it is.");
  }
  const count = roundQty(input.qty);
  const base = roundQty(count * unit.contains);
  if (count <= 0 || base <= 0 || base > MAX_QTY) return problem("wrong_quantity", "This quantity is too small or too large.", "Ask for the quantity again.");
  const lies = (await desk.shop.productPlaces([product.id]))[product.id] ?? [];
  const at = (place: Place) => lies.find((row) => row.id === place.id)?.qty ?? 0;
  const [fromQty, toQty] = [at(from), at(to)];
  const text = (value: number) => `${qty(value)} ${product.base_unit}`;
  if (base > fromQty) {
    return problem("too_little", `Only ${text(Math.max(fromQty, 0))} of ${product.name} are in ${from.name}.`, `Tell the person where the goods are (${placesText(lies, product.base_unit)}) and ask for the right quantity or place.`);
  }
  // what other shops have counts as goods of the shop itself
  if (from.main && base > roundQty(fromQty - (product.with_others ?? 0))) {
    return problem("with_others", `${text(product.with_others!)} of ${product.name} are with another shop. Only ${text(Math.max(roundQty(fromQty - product.with_others!), 0))} can be moved.`, "Say this and ask for a smaller quantity.");
  }
  const goods = await goesOut([{ product, count, unit, base, choice: input.stock, place: from.main ? null : from.id }], desk.shop, desk.currency, true);
  if ("problem" in goods) return goods;
  const take = goods[0] ? movedTake(goods[0], count, unit) : [];
  const after = { from: roundQty(fromQty - base), to: roundQty(toQty + base) };
  const card = emptyCard("Move these goods?", product.name);
  card.lines.push(
    { label: "Quantity", value: unitKey(unit.name) === unitKey(product.base_unit) ? text(base) : `${qty(count)} ${unit.name} (${text(base)})` },
    { label: "From", value: from.name }, { label: "To", value: to.name },
    { label: `In ${from.name}`, value: { from: text(fromQty), to: text(after.from) } },
    { label: `In ${to.name}`, value: { from: text(toQty), to: text(after.to) } },
    { label: "Stock in all", value: `${text(product.stock)}, no change` }, ...(goods[0]?.lines ?? []),
  );
  return {
    payload: { id: product.id, qty: base, from_id: from.id, to_id: to.id, from_qty: fromQty, to_qty: toQty, ...(take.length === 0 ? {} : { take }) },
    card,
    facts: { name: product.name, moved: base, unit: product.base_unit, from: from.name, from_after: after.from, to: to.name, to_after: after.to, stock_in_all: product.stock },
  };
}
