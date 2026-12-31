import { emptyCard, orDash } from "./cards.js";
import type { SaleInput, SetInput } from "./inputs.js";
import { problem, type Problem } from "./problems.js";
import { MAX_MONEY, money, qty, roundMoney, roundQty } from "./rules/money.js";
import { findUnit } from "./rules/units.js";
import { noRate, rateFixed, rateFor, otherKind } from "./rules/rates.js";
import { partText, sameWord, tidyColour, tidySize } from "./rules/variants.js";
import type { GoodsSet, Product, SetLine } from "./store.js";
import { NO_PRODUCT, squash, unknownUnit, type Desk, type Extra, type WorkedOut } from "./workOut.js";

/** Sets: several products with one price. A set has no stock; what can be sold now follows from its products. */

type Which = "retail" | "wholesale";
const one = (product: Product, unit: string) => findUnit(product, unit)?.contains ?? 1;

/** The colour of this line is chosen while selling. */
const isOpen = (item: SetLine) => item.colour === null && item.rows.some((row) => (row.colour ?? null) !== null);

/** The colours a set can be sold in: those that every open line has. [null]: there is nothing to choose. */
export function setColours(set: Pick<GoodsSet, "items">): (string | null)[] {
  const open = set.items.filter(isOpen);
  if (open.length === 0) return set.items.every((item) => item.rows.length > 0) ? [null] : [];
  if (set.items.some((item) => item.rows.length === 0)) return [];
  const [first, ...others] = open.map((item) => item.rows.map((row) => row.colour!));
  return first!.filter((colour) => others.every((words) => words.some((word) => sameWord(word, colour))));
}

/** The products of one set in this colour, each once per line; null when one of them is not there. */
export function setParts(set: Pick<GoodsSet, "items">, colour: string | null): { product: Product; qty: number; unit: string }[] | null {
  const parts = set.items.map((item) => {
    const product = isOpen(item) ? item.rows.find((row) => sameWord(row.colour ?? null, colour)) : item.rows[0];
    return product === undefined ? null : { product, qty: item.qty, unit: item.unit };
  });
  return parts.some((part) => part === null) ? null : (parts as { product: Product; qty: number; unit: string }[]);
}

/** How many full sets the stock is enough for. */
export function setsLeft(parts: readonly { product: Product; qty: number; unit: string }[]): number {
  const need = new Map<string, { stock: number; base: number }>();
  for (const { product, qty: count, unit } of parts) {
    const before = need.get(product.id) ?? { stock: product.stock - (product.with_others ?? 0), base: 0 };
    need.set(product.id, { ...before, base: before.base + count * one(product, unit) });
  }
  return Math.max(0, Math.min(...[...need.values()].map(({ stock, base }) => Math.floor(roundQty(stock) / roundQty(base) + 1e-9))));
}

/** The same goods bought one by one; null when one of them has no price. */
export function singly(parts: readonly { product: Product; qty: number; unit: string }[], which: Which | "cost"): number | null {
  let sum = 0;
  for (const { product, qty: count, unit } of parts) {
    const price = product[which];
    if (price === null || price === undefined) return null;
    sum += roundMoney(count * price * one(product, unit));
  }
  return roundMoney(sum);
}

/** "S, M, L, XL, 1 of each, any colour" or "Lawn Suit M, Black Cotton cloth 2.5 gaz" */
export function setText(set: Pick<GoodsSet, "items">): string {
  const [first] = set.items;
  if (first !== undefined && first.style_id !== null && first.size !== null && set.items.every((item) => item.style_id === first.style_id && item.qty === first.qty && sameWord(item.colour, first.colour))) {
    return [...set.items.map((item) => item.size), ...(set.items.length > 1 ? [`${qty(first.qty)} of each`] : first.qty === 1 ? [] : [`${qty(first.qty)} of it`]), ...(isOpen(first) ? ["any colour"] : first.colour === null ? [] : [first.colour])].join(", ");
  }
  return set.items.map((item) => [item.colour, item.name, item.size, item.unit === "piece" && item.qty === 1 ? null : `${qty(item.qty)} ${item.unit}`].filter((part) => part !== null).join(" ")).join(", ");
}

/** A set as the page gets it. Every figure comes finished. */
export function shownSet(set: GoodsSet) {
  const colours = setColours(set);
  const can = colours.flatMap((colour) => {
    const parts = setParts(set, colour);
    return parts === null ? [] : [{ colour, count: setsLeft(parts), products: parts.map((part) => part.product.id) }];
  });
  const sample = colours.length === 0 ? null : setParts(set, colours[0]!);
  const pieces = set.items.every((item) => item.unit === "piece") ? set.items.reduce((sum, item) => sum + item.qty, 0) : null;
  return {
    id: set.id, name: set.name, rev: set.rev, retail: set.retail, wholesale: set.wholesale, text: setText(set), pieces,
    can, singly: { retail: sample === null ? null : singly(sample, "retail"), wholesale: sample === null ? null : singly(sample, "wholesale") },
    items: set.items.map(({ rows, ...item }) => ({ ...item, any: isOpen({ ...item, rows }), gone: rows.length === 0, product: item.product_id === null ? null : (rows[0] ?? null) })),
  };
}

/** Shares that add up to the price of the sets to the paisa. The last line takes the rounding. */
export function shares(total: number, weights: readonly number[]): number[] {
  const all = weights.reduce((sum, weight) => sum + weight, 0);
  const parts = all > 0 ? weights : weights.map(() => 1);
  const sum = parts.reduce((so, part) => so + part, 0);
  let until = 0;
  let given = 0;
  return parts.map((part, i) => {
    until += part;
    const upTo = i === parts.length - 1 ? total : roundMoney((total * until) / sum);
    const share = roundMoney(upTo - given);
    given = upTo;
    return share;
  });
}

/** Every set of a bill as ordinary lines, each with its share of the price. */
export async function openSets(asked: NonNullable<SaleInput["sets"]>, which: Which, desk: Desk): Promise<{ items: SaleInput["items"]; warnings: string[]; at_other: string[] } | Problem> {
  const items: SaleInput["items"] = [];
  const warnings: string[] = [];
  /** sets that have only the other rate */
  const at_other: string[] = [];
  if (asked.length === 0) return { items, warnings, at_other };
  const sets = new Map((await desk.shop.sets()).map((set) => [set.id, set]));
  for (const [at, wanted] of asked.entries()) {
    const set = sets.get(wanted.set_id);
    if (set === undefined) return problem("not_found", "This set is not in the shop.", "Call find_product and use a set_id from its answer.");
    const colours = setColours(set);
    if (colours.length === 0) return problem("set_broken", `A product of ${set.name} is not there any more.`, "Say so. The set has to be changed first.");
    const word = wanted.colour === null ? null : tidyColour(wanted.colour);
    const colour = colours.length === 1 && (word === null || colours[0] === null || sameWord(colours[0]!, word)) ? colours[0]! : colours.find((item) => word !== null && sameWord(item, word));
    if (colour === undefined) {
      return problem(word === null ? "missing_part" : "wrong_part", word === null ? `Which colour of ${set.name} is it?` : `${set.name} is not there in ${word}.`, `Ask for the colour. It can be: ${colours.join(", ")}.`);
    }
    const parts = setParts(set, colour)!;
    const count = roundQty(wanted.qty);
    if (count <= 0 || !Number.isInteger(count)) return problem("wrong_quantity", "Write how many full sets it is.", "Ask how many sets it is.");
    const agreed = wanted.agreed === true && wanted.price !== null;
    const own = rateFor(set, which);
    if (own === null && !agreed) return noRate(set.name, "set");
    if (!agreed && own!.kind !== which) at_other.push(set.name);
    if (!agreed && wanted.price !== null && Math.abs(wanted.price - own!.rate) >= 0.01) {
      return rateFixed({ name: set.name, rate: money(own!.rate, desk.currency), unit: "set", value: wanted.price * count, usual: own!.rate * count, other: set[otherKind(which)] === wanted.price ? otherKind(which) : null }, desk.currency, "set");
    }
    const price = agreed ? wanted.price! : own!.rate;
    const total = roundMoney(roundMoney(price) * count);
    if (total > MAX_MONEY) return problem("wrong_quantity", "This bill is too large.", "Ask for the quantity and price again.");
    const cost = singly(parts, "cost");
    if (cost !== null && roundMoney(price) < cost) warnings.push(`${set.name}: this price is below the purchase rate ${money(cost, desk.currency)} for 1 set.`);
    const weights = parts.map(({ product, qty: each, unit }) => (product[which] ?? product.retail ?? product.wholesale ?? 0) * each * one(product, unit));
    // shared out for one set, so that one of several sets can come back at exactly its price
    const split = shares(roundMoney(price), weights).map((share) => roundMoney(share * count));
    const name = colour === null ? set.name : `${set.name}, ${colour}`;
    parts.forEach(({ product, qty: each, unit }, i) => {
      const amount = roundQty(each * count);
      items.push({
        product_id: product.id, qty: amount, unit, price: roundMoney(split[i]! / amount), discount: null,
        ...(agreed ? {} : { set_rate: own!.kind }),
        as_set: { id: set.id, no: at + 1, name, qty: count, price: roundMoney(price), total: split[i]! },
      });
    });
  }
  return { items, warnings, at_other };
}

/** A set for the owner's list: new, changed, or taken off. */
export async function set(input: SetInput, desk: Desk, extra: Extra): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  const sets = await desk.shop.sets();
  const old = input.set_id === null ? null : sets.find((row) => row.id === input.set_id);
  if (old === undefined) return problem("not_found", "This set is not in the shop.", "Call find_product and use a set_id from its answer.");
  if (old !== null && extra.rev !== undefined && extra.rev !== old.rev) return problem("changed", `${old.name} was changed.`, "Open it again to see the new details.");
  if (input.remove === true) {
    if (old === null) return problem("not_found", "This set is not in the shop.", "Ask which set it is.");
    const card = emptyCard("Remove this set?", old.name);
    card.lines.push({ label: "In 1 set", value: setText(old) });
    return { payload: { id: old.id, rev: old.rev, name: old.name, retail: old.retail, wholesale: old.wholesale, items: [], gone: true }, card, facts: { name: old.name, its_products: "stay in the shop" } };
  }
  const name = squash(input.name).slice(0, 80);
  if (name === "") return problem("missing_name", "Write the name of the set.", "Ask for the name of the set.");
  if (sets.some((row) => row.id !== old?.id && sameWord(row.name, name))) return problem("name_taken", `A set with the name "${name}" is already there.`, "Change that set, or take another name.");
  if (old === null || !sameWord(old.name, name)) {
    if ((await desk.shop.takenNames([name])).length > 0) return problem("name_taken", `"${name}" is the name of a product.`, "Take another name for the set, for example with the word set in it.");
  }
  if (input.items.length === 0) return problem("nothing_in_it", "Add what is in the set.", "Ask which products are in one set, with sizes and quantities.");

  const [styles, products] = await Promise.all([
    desk.shop.styles([...new Set(input.items.flatMap((item) => (item.style_id === null ? [] : [item.style_id])))]),
    desk.shop.products([...new Set(input.items.flatMap((item) => (item.product_id === null ? [] : [item.product_id])))]),
  ]);
  const lines: SetLine[] = [];
  for (const item of input.items) {
    const count = roundQty(item.qty);
    if (count <= 0) return problem("wrong_quantity", "Write how many are in 1 set.", "Ask how many of each are in one set.");
    let line: SetLine;
    if (item.style_id === null) {
      const product = products.find((row) => row.id === item.product_id);
      if (product === undefined) return NO_PRODUCT;
      line = { style_id: null, product_id: product.id, name: product.name, size: null, colour: null, qty: count, unit: item.unit, rows: [product] };
    } else {
      const style = styles.find((row) => row.id === item.style_id);
      if (style === undefined) return NO_PRODUCT;
      if (item.size === null && style.sizes.length > 0) return problem("missing_part", `Which size of ${style.name} is in the set?`, `Its sizes are: ${style.sizes.join(", ")}.`);
      const size = item.size === null ? null : tidySize(item.size, style.sizes);
      const colour = item.colour === null ? null : tidyColour(item.colour, style.colours);
      const rows = style.rows.filter((row) => sameWord(row.size ?? null, size) && (colour === null || sameWord(row.colour ?? null, colour)));
      if (rows.length === 0) return problem("wrong_part", `${style.name} is not there in ${partText({ colour, size })}.`, `Its sizes are: ${style.sizes.join(", ") || "none"}. Its colours are: ${style.colours.join(", ") || "none"}.`);
      line = { style_id: style.id, product_id: null, name: style.name, size: rows[0]!.size ?? null, colour: colour === null ? null : (rows[0]!.colour ?? null), qty: count, unit: item.unit, rows };
    }
    const unit = findUnit(line.rows[0]!, item.unit);
    if (unit === null) return unknownUnit(line.rows[0]!, item.unit);
    line.unit = unit.name;
    if (lines.some((other) => other.product_id === line.product_id && other.style_id === line.style_id && sameWord(other.size, line.size) && sameWord(other.colour, line.colour))) {
      return problem("twice", `${[line.name, partText(line)].filter((part) => part !== "").join(", ")} is in the set twice.`, "Send it once, with the whole quantity.");
    }
    lines.push(line);
  }
  const colours = setColours({ items: lines });
  if (colours.length === 0) return problem("no_colour", "These products have no colour that is the same. Choose the colours.", "Ask which colour each product of the set has.");
  const sample = setParts({ items: lines }, colours[0]!)!;
  const retail = input.retail === null ? null : roundMoney(input.retail);
  const wholesale = input.wholesale === null ? null : roundMoney(input.wholesale);

  const card = emptyCard(old === null ? "Save this set?" : "Change this set?", name);
  card.table = {
    columns: [{ label: "In 1 set", number: false }, { label: "Quantity", number: true }], more: 0,
    rows: lines.map((line) => [[line.name, isOpen(line) ? "any colour" : line.colour, line.size].filter((part) => part !== null).join(", "), `${qty(line.qty)} ${line.unit}`]),
  };
  card.lines.push(
    { label: "Retail for 1 set", value: orDash(retail, (value) => money(value, currency)) }, { label: "Wholesale for 1 set", value: orDash(wholesale, (value) => money(value, currency)) },
    { label: "One by one", value: orDash(singly(sample, "retail") ?? singly(sample, "wholesale"), (value) => money(value, currency)) },
    { label: "Sets you can sell now", value: colours.map((colour) => `${colour === null ? "" : `${colour} `}${qty(setsLeft(setParts({ items: lines }, colour)!))}`).join(", ") },
  );
  const cost = singly(sample, "cost");
  const lowest = Math.min(retail ?? Infinity, wholesale ?? Infinity);
  if (cost !== null && lowest < cost) card.warnings.push(`This price is below the purchase rate ${money(cost, currency)} for 1 set.`);
  if (retail === null && wholesale === null) card.warnings.push("This set has no price yet.");
  return {
    payload: {
      id: old?.id ?? null, rev: old?.rev ?? null, name, retail, wholesale, gone: false,
      items: lines.map(({ style_id, product_id, size, colour, qty: count, unit }) => ({ style_id, product_id, size, colour, qty: count, unit })),
    },
    card, facts: { name, retail, wholesale, colours: colours.filter((colour) => colour !== null) },
  };
}
