import { goodsText } from "./rules/variants.js";
import { emptyCard, orDash, type Cell } from "./cards.js";
import type { BuyPriceInput, ThaansInput } from "./inputs.js";
import { problem, type Problem } from "./problems.js";
import { money, qty, roundMoney, roundQty } from "./rules/money.js";
import { costPerBase } from "./rules/per.js";
import type { Product } from "./store.js";
import { groupName, sizesText, stockName, which, type StockGroup } from "./thaanWork.js";
import { NO_PRODUCT, unknownUnit, type Desk, type WorkedOut } from "./workOut.js";

/** Two cards about goods that are in the shop already: how they are divided into thaans, and what they cost. */

const sum = (list: readonly number[]) => roundQty(list.reduce((all, one) => all + one, 0));
const looseOf = (group: StockGroup) => sum(group.lots.map((lot) => lot.loose));
const free = (group: StockGroup) => group.thaans.filter((thaan) => thaan.place_id === null && thaan.given_id === null);
const oneStyle = (products: readonly Product[]) => (products.length > 0 && products.every((row) => row.style_id !== undefined && row.style_id === products[0]!.style_id) ? products[0]!.style! : products.length === 1 ? products[0]!.name : null);
const label = (product: Product, style: string | null) => (style !== null && product.style === style ? (product.colour ?? product.size ?? product.name) : product.name);

/** The stock of today is divided by the owner, never by the app: he says how long the thaans are. The quantity stays. */
export async function thaans(input: ThaansInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  const ids = [...new Set(input.items.map((item) => item.product_id))];
  const [found, parts] = await Promise.all([desk.shop.products(ids), desk.shop.parts(ids)]);
  const products = new Map(found.map((row) => [row.id, row]));
  const style = oneStyle(ids.flatMap((id) => products.get(id) ?? []));
  const card = emptyCard("Divide this stock into thaans?", style);
  const rows: Cell[][] = [], colours: (string | null)[] = [];
  const items = new Map<string, { id: string; groups: { cost: number | null; loose: number; was: number; again: boolean; thaans: number[] }[] }>();
  let many = 0;
  let split = false;
  const rest: string[] = [];
  for (const item of input.items) {
    const product = products.get(item.product_id);
    if (product === undefined) return NO_PRODUCT;
    const groups = parts[product.id]?.groups ?? [];
    if (groups.length === 0) return problem("empty", `${product.name} has no stock.`, "Say so. Goods that come in can be written with their thaans at once.");
    let at = groups.length === 1 ? 0 : -1;
    if (item.rate !== null) at = groups.findIndex((group) => typeof group.cost === "number" && Math.abs(group.cost - item.rate!) < 0.005);
    else if (item.which !== null && groups.length > 1) {
      const fit = groups.flatMap((_, nth) => (which(groups, nth) === item.which ? [nth] : []));
      at = fit.length === 1 ? fit[0]! : -1;
    }
    const each = item.each === null ? null : roundQty(item.each);
    // "every thaan is 25 gaz" is true for each rate
    const which_ = at >= 0 ? [at] : each !== null && item.rate === null && item.which === null ? groups.map((_, nth) => nth) : [];
    if (which_.length === 0) return problem("which_stock", `${product.name}: ${groups.map((_, nth) => `${groupName(groups, nth, currency)}: ${qty(groups[nth]!.qty)} ${product.base_unit}`).join(". ")}.`, "Ask which stock these thaans are.");
    for (const nth of which_) {
      const group = groups[nth]!;
      const was = sum(free(group).map((thaan) => thaan.gaz)), loose = looseOf(group);
      const there = roundQty(loose + (input.again ? was : 0));
      if (there <= 0 && which_.length > 1) continue;
      if (there <= 0) return problem("is_divided", `${product.name} is divided already: ${sizesText(group.thaans.map((thaan) => thaan.gaz), product.base_unit)}.`, "Say so. To divide it again send again: true.");
      if (each !== null && each <= 0) return problem("wrong_quantity", "This length is too small.", "Ask how long one thaan is.");
      const lengths = each !== null ? Array<number>(Math.min(500, Math.floor(there / each))).fill(each) : (item.thaans ?? []).map(roundQty);
      if (lengths.length === 0 || lengths.some((gaz) => gaz <= 0)) return problem("missing_thaans", `${product.name}: how long are its thaans?`, "Ask how many thaans there are and how long each one is.");
      if (sum(lengths) > there) return problem("too_little", `${product.name}: these thaans are ${qty(sum(lengths))} ${product.base_unit}, but only ${qty(there)} ${product.base_unit} are here.`, "Say it and ask again. The quantity in stock is changed with a stock count, not here.");
      const left = roundQty(there - sum(lengths));
      if (left > 0) rest.push(`${label(product, style)} ${qty(left)} ${product.base_unit}`);
      const one = items.get(product.id) ?? { id: product.id, groups: [] };
      const cost = group.cost ?? null;
      if (one.groups.some((other) => other.cost === cost)) return problem("twice", `${product.name} is in the list twice.`, "Send every stock once, with all its thaans.");
      one.groups.push({ cost, loose, was, again: input.again, thaans: lengths });
      items.set(product.id, one);
      many += lengths.length;
      split ||= groups.length > 1;
      rows.push([`${label(product, style)}${groups.length > 1 ? `, ${stockName(which(groups, nth)).toLowerCase()}` : ""}`, orDash(group.cost, (value) => money(value, currency)), `${qty(there)} ${product.base_unit}`, sizesText(lengths, product.base_unit)]);
      colours.push(product.colour ?? null);
    }
  }
  if (rows.length === 0) return problem("is_divided", "This stock is divided already.", "Say so.");
  // the rate stands there only where it tells two stocks apart: the thaans must fit on a phone
  card.table = {
    columns: [{ label: "Product", number: false }, ...(split ? [{ label: "Purchase rate", number: true }] : []), { label: "In stock", number: true }, { label: "Thaans", number: false }],
    rows: split ? rows : rows.map(([name, , ...others]) => [name!, ...others]), more: 0,
  };
  card.colours = colours;
  card.lines.push({ label: "Thaans", value: qty(many) }, { label: "Stock and value", value: "Stay the same" });
  if (input.again) card.lines.push({ label: "The old division", value: "Is replaced" });
  if (rest.length > 0) card.warnings.push(`Not divided: ${rest.slice(0, 8).join(", ")}${rest.length > 8 ? ` and ${rest.length - 8} more` : ""}.`);
  return { payload: { name: style ?? goodsText([...items.keys()].map((id) => products.get(id)!)), items: [...items.values()] }, card, facts: { products: items.size, thaans: many, not_divided: rest } };
}

/** A purchase rate that was never written, or is wrong. Goods that are sold already keep their figures. */
export async function buyPrice(input: BuyPriceInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  const ids = [...new Set(input.items.map((item) => item.product_id))];
  const [found, parts] = await Promise.all([desk.shop.products(ids), desk.shop.parts(ids)]);
  const products = new Map(found.map((row) => [row.id, row]));
  const style = oneStyle(ids.flatMap((id) => products.get(id) ?? []));
  const card = emptyCard("Change this purchase rate?", style);
  const items: { id: string; stock: number; last: number | null; price: number; newest: boolean; groups: { cost: number | null; qty: number }[] }[] = [];
  const rows: Cell[][] = [], colours: (string | null)[] = [];
  for (const item of input.items) {
    const product = products.get(item.product_id);
    if (product === undefined) return NO_PRODUCT;
    if (items.some((other) => other.id === product.id)) return problem("twice", `${product.name} is in the list twice.`, "Send every product once.");
    const groups = parts[product.id]?.groups ?? [];
    const price = costPerBase(item.price, item.price_per, 1, 1, product);
    if (price === null) return unknownUnit(product, item.price_per ?? "");
    let chosen = groups.map((_, nth) => nth);
    if (item.rate !== null) chosen = chosen.filter((nth) => typeof groups[nth]!.cost === "number" && Math.abs(groups[nth]!.cost! - item.rate!) < 0.005);
    else if (item.which === "old" || item.which === "new") chosen = chosen.filter((nth) => groups.length === 1 || which(groups, nth) === item.which);
    if (groups.length > 0 && chosen.length === 0 || (chosen.length > 1 && item.which !== "all")) {
      return problem("which_stock", `${product.name}: ${groups.map((_, nth) => `${groupName(groups, nth, currency)}: ${qty(groups[nth]!.qty)} ${product.base_unit}`).join(". ")}.`,
        "Ask in one short question for which stock the new purchase rate is: the old, the new or all of it.");
    }
    if (chosen.length > 0 && chosen.every((nth) => groups[nth]!.cost === price)) {
      if (input.items.length === 1) return problem("no_change", `${product.name} already has this purchase rate.`, "Tell the person that it is already like this.");
      continue;
    }
    const newest = groups.length === 0 || chosen.includes(groups.length - 1);
    items.push({ id: product.id, stock: product.stock, last: product.cost ?? null, price, newest, groups: chosen.map((nth) => ({ cost: groups[nth]!.cost ?? null, qty: groups[nth]!.qty })) });
    const to = money(price, currency);
    for (const nth of chosen) {
      rows.push([`${label(product, style)}${groups.length > 1 ? `, ${stockName(which(groups, nth)).toLowerCase()}` : ""}`, `${qty(groups[nth]!.qty)} ${product.base_unit}`, { from: orDash(groups[nth]!.cost, (value) => money(value, currency)), to }]);
      colours.push(product.colour ?? null);
    }
    if (chosen.length === 0) {
      rows.push([label(product, style), `0 ${product.base_unit}`, { from: orDash(product.cost, (value) => money(value, currency)), to }]);
      colours.push(product.colour ?? null);
    }
    if (roundMoney(price) > (product.wholesale ?? Infinity) || roundMoney(price) > (product.retail ?? Infinity)) card.warnings.push(`${product.name}: this is above its selling rate.`);
  }
  if (items.length === 0) return problem("no_change", "These products already have this purchase rate.", "Tell the person that nothing changes.");
  const unit = products.get(items[0]!.id)!.base_unit;
  card.table = { columns: [{ label: "Product", number: false }, { label: "In stock", number: true }, { label: `Purchase rate${[...products.values()].every((row) => row.base_unit === unit) ? ` per ${unit}` : ""}`, number: true }], rows: rows.slice(0, 60), more: Math.max(0, rows.length - 60) };
  card.colours = colours.slice(0, 60);
  card.lines.push({ label: "Earlier sales", value: "Keep their profit" });
  return { payload: { name: style ?? goodsText(items.map(({ id }) => products.get(id)!)), items }, card, facts: { products: items.length, supplier_balance_and_cash: "do not change" } };
}
