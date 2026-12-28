import { emptyCard, type Card, type Cell } from "./cards.js";
import type { GivenBackInput, GivenOutInput, GivenSoldInput } from "./inputs.js";
import { isProblem, problem, type Problem } from "./problems.js";
import { isDay, shortDay } from "./rules/dates.js";
import { MAX_QTY, qty, roundQty } from "./rules/money.js";
import { findUnit } from "./rules/units.js";
import { goesOut, movedTake, type Take as ThaanTake } from "./thaanWork.js";
import { clean, customerOf, NO_DAY, NO_PERSON, sale, squash } from "./salesWork.js";
import type { Customer, Given, Product } from "./store.js";
import type { View } from "./views.js";
import { amountText, NO_PRODUCT, unknownUnit, type Desk, type WorkedOut } from "./workOut.js";

/**
 * Goods that another shop took to show to a customer. They stay in the stock of
 * this shop until they are sold (an ordinary sale) or come back. What is away
 * cannot leave the stock in any other way; the database refuses that too.
 */

/** What can really go out of the shop now. */
export const freeOf = ({ stock, with_others }: Pick<Product, "stock" | "with_others">): number => roundQty(stock - (with_others ?? 0));

/** null while enough is here; otherwise why these goods cannot go. */
export function awayProblem(product: Pick<Product, "name" | "stock" | "with_others" | "base_unit">, base: number): Problem | null {
  const away = product.with_others ?? 0;
  if (away <= 0 || base <= freeOf(product)) return null;
  return problem("with_others", `${product.name}: ${qty(away)} ${product.base_unit} are with another shop. Only ${qty(Math.max(freeOf(product), 0))} ${product.base_unit} are free here.`,
    "Say this. If the other shop sold them, use prepare_given_sold; if they are back, prepare_given_back first. Otherwise ask for a smaller quantity.");
}
/** For a product that is taken off the list. */
export function stillAway(rows: readonly Pick<Product, "name" | "with_others" | "base_unit">[]): Problem | null {
  const row = rows.find((item) => (item.with_others ?? 0) > 0);
  return row === undefined ? null : problem("with_others", `${row.name}: ${qty(row.with_others!)} ${row.base_unit} are with another shop. Write them as sold or came back first.`,
    "Say this. list_given_goods shows which shop has them.");
}

/** "1 thaan (25 gaz)"; in base units when it is no simple share of the unit it was given in. */
export function givenText(row: Pick<Given, "qty" | "unit" | "base_qty" | "base_unit">, base: number): string {
  const count = (base * row.qty) / row.base_qty;
  return Math.abs(count * 4 - Math.round(count * 4)) < 1e-6 && count > 0 ? amountText(count, row.unit, base, row.base_unit) : `${qty(base)} ${row.base_unit}`;
}
export const awayText = (away: readonly { qty: number; unit: string; base: number; base_unit: string }[]): string =>
  away.length === 0 ? "Nothing" : away.map((sum) => amountText(sum.qty, sum.unit, sum.base, sum.base_unit)).join(", ");

const NO_GIVEN = problem("not_found", "These goods are not with another shop any more.", "Call list_given_goods and use a given_id from its answer.");

export async function givenOut(input: GivenOutInput, desk: Desk): Promise<WorkedOut | Problem> {
  if (!isDay(input.date)) return NO_DAY;
  let taker: Customer | null = null;
  let name = input.new_name === null ? "" : squash(input.new_name).slice(0, 80).trim();
  const card = emptyCard("Give these goods to show?");
  if (input.person_id !== null) {
    taker = await customerOf(desk, input.person_id);
    if (taker === null) return NO_PERSON;
  } else {
    if (name === "") return problem("missing_name", "Write which shop takes the goods.", "Ask for the name of the shop or person.");
    const { rows } = await desk.shop.findPeople("customer", name, 5);
    const same = rows.filter((row) => row.name.toLowerCase() === name.toLowerCase());
    if (same.length > 1) return problem("which_person", `There are ${same.length} customers with the name ${name}.`, "Ask which one, with the area or the phone, and send the person_id.");
    taker = same[0] ?? null;
    if (taker === null) for (const other of rows) if (other.match >= 0.8) card.warnings.push(`A customer with a similar name is already there: ${[other.name, other.area, other.phone].filter((part) => part !== null).join(", ")}.`);
  }
  name = taker?.name ?? name;
  card.name = name;
  if (taker === null) card.lines.push({ label: "New customer", value: name });

  const found = new Map((await desk.shop.products([...new Set(input.items.map((item) => item.product_id))])).map((row) => [row.id, row]));
  const going = new Map<string, number>();
  const items: { id: string; name: string; qty: number; unit: string; base_qty: number }[] = [];
  const texts: string[] = [];
  for (const item of input.items) {
    const product = found.get(item.product_id);
    if (product === undefined) return NO_PRODUCT;
    const unit = findUnit(product, item.unit);
    if (unit === null) return unknownUnit(product, item.unit);
    const count = roundQty(item.qty);
    const base = roundQty(count * unit.contains);
    if (count <= 0 || base <= 0 || base > MAX_QTY) return problem("wrong_quantity", "This quantity is too small or too large.", "Ask for the quantity again.");
    const all = roundQty((going.get(product.id) ?? 0) + base);
    going.set(product.id, all);
    const away = awayProblem(product, all);
    if (away !== null) return away;
    if (all > product.stock) {
      return problem("too_little", `Only ${qty(Math.max(product.stock, 0))} ${product.base_unit} of ${product.name} are in stock.`, "Tell the person the stock and ask for the right quantity, or offer a stock count.");
    }
    items.push({ id: product.id, name: product.name, qty: count, unit: unit.name, base_qty: base });
    texts.push(amountText(count, unit.name, base, product.base_unit));
  }
  if (items.length === 0) return problem("nothing_given", "Add at least one product.", "Ask what was given.");
  const goods = await goesOut(items.map((item, at) => ({ product: found.get(item.id)!, count: item.qty, unit: findUnit(found.get(item.id)!, item.unit)!, base: item.base_qty, choice: input.items[at]!.stock })), desk.shop, desk.currency, true);
  if (isProblem(goods)) return goods;
  card.lines.push({ label: "Day", value: shortDay(input.date) }, { label: "Money", value: "Nothing now. Only when it is sold." });
  card.table = {
    columns: [{ label: "Product", number: false }, { label: "Goes out", number: true }, { label: "Free here after", number: true }],
    rows: items.map((item, at): Cell[] => {
      const product = found.get(item.id)!;
      return [item.name, texts[at]!, `${qty(roundQty(freeOf(product) - going.get(item.id)!))} ${product.base_unit}`];
    }), more: 0,
  };
  card.colours = items.map((item) => found.get(item.id)!.colour ?? null);
  card.lines.push(...goods.flatMap((one) => one?.lines ?? []));
  if (taker !== null) {
    const { away } = await desk.shop.given({ state: "open", person: taker.id });
    if (away.length > 0) card.warnings.push(`${name} still has ${awayText(away)} from before.`);
  }
  const note = clean(input.note, 300);
  if (note !== null) card.lines.push({ label: "Note", value: note });
  return {
    payload: { person_id: taker?.id ?? null, name, date: input.date, note, items: items.map((item, at) => {
      const take = goods[at] ? movedTake(goods[at], item.qty, findUnit(found.get(item.id)!, item.unit)!) : [];
      return take.length === 0 ? item : { ...item, take };
    }) }, card,
    facts: { given_to: name, new_customer: taker === null, stock_and_balance: "do not change; the goods still belong to this shop" },
  };
}

type Take = { row: Given; base: number };
type Part = { product: Product; qty: number; unit: string; base: number; takes: Take[] };
/** Which goods are meant: the row that was named, and then older rows of the same shop and product when more was said. */
async function partsOf(items: GivenBackInput["items"], desk: Desk): Promise<{ person_id: string; person: string; parts: Part[] } | Problem> {
  if (items.length === 0) return problem("nothing_given", "Choose the goods.", "Ask which goods are meant.");
  const { rows } = await desk.shop.given({ state: "open", ids: [...new Set(items.map((item) => item.given_id))] });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const [first] = rows;
  if (first === undefined || items.some((item) => !byId.has(item.given_id))) return NO_GIVEN;
  if (rows.some((row) => row.person_id !== first.person_id)) return problem("two_shops", "These goods are with two different shops. Write one shop at a time.", "Make one card for each shop.");
  const products = new Map((await desk.shop.products([...new Set(rows.map((row) => row.product_id))])).map((product) => [product.id, product]));
  const left = new Map<string, number>();
  const parts: Part[] = [];
  for (const item of items) {
    const row = byId.get(item.given_id)!;
    const product = products.get(row.product_id);
    if (product === undefined) return NO_PRODUCT;
    const free = (one: Given) => left.get(one.id) ?? one.left;
    let base = free(row);
    let [count, unit] = [base, product.base_unit];
    if (item.qty === null) {
      // all of it, in the unit it was given in while that is a round number and still has its size
      const own = findUnit(product, row.unit);
      const whole = own === null ? 0 : roundQty(base / own.contains);
      if (own !== null && Number.isInteger(whole) && roundQty(whole * own.contains) === base) [count, unit] = [whole, own.name];
    } else {
      const said = findUnit(product, item.unit ?? row.unit);
      if (said === null) return unknownUnit(product, item.unit ?? row.unit);
      [count, unit, base] = [roundQty(item.qty), said.name, roundQty(item.qty * said.contains)];
    }
    if (base <= 0) return problem("wrong_quantity", "This quantity is too small.", "Ask for the quantity again.");
    let rest = base;
    const takes: Take[] = [];
    const take = (one: Given) => {
      const part = Math.min(rest, free(one));
      if (part <= 0) return;
      takes.push({ row: one, base: part });
      left.set(one.id, roundQty(free(one) - part));
      rest = roundQty(rest - part);
    };
    take(row);
    if (rest > 0) for (const one of (await desk.shop.given({ state: "open", person: row.person_id, product: row.product_id })).rows) if (one.id !== row.id) take(one);
    if (rest > 0) {
      return problem("too_much", `${row.person} has only ${qty(roundQty(base - rest))} ${product.base_unit} of ${row.name}.`, "Tell the person and ask for the right quantity.");
    }
    parts.push({ product, qty: count, unit, base, takes });
  }
  return { person_id: first.person_id, person: first.person, parts };
}
/** One entry for each row, with what was away when this card was made. */
function takesOf(parts: readonly Part[]): { id: string; qty: number; left: number }[] {
  const all = new Map<string, { id: string; qty: number; left: number }>();
  for (const { row, base } of parts.flatMap((part) => part.takes)) {
    all.set(row.id, { id: row.id, left: row.left, qty: roundQty((all.get(row.id)?.qty ?? 0) + base) });
  }
  return [...all.values()];
}

export async function givenBack(input: GivenBackInput, desk: Desk): Promise<WorkedOut | Problem> {
  if (!isDay(input.date)) return NO_DAY;
  const read = await partsOf(input.items, desk);
  if (isProblem(read)) return read;
  const { person_id, person, parts } = read;
  const takes: (ReturnType<typeof takesOf>[number] & { thaans?: ThaanTake[] })[] = takesOf(parts);
  // a part of the goods came back: which thaan is it
  const stockLines: Card["lines"] = [];
  for (const take of takes) {
    if (take.qty >= take.left) continue;
    const at = parts.findIndex((part) => part.takes.some(({ row }) => row.id === take.id));
    const { product, qty: many, unit, takes: rows } = parts[at]!;
    const said = rows.length === 1 ? findUnit(product, unit)! : { name: product.base_unit, contains: 1 };
    const gone = await goesOut([{ product, count: rows.length === 1 ? many : take.qty, unit: said, base: take.qty, choice: input.items[at]!.stock, given: [take.id] }], desk.shop, desk.currency, true);
    if (isProblem(gone)) return gone;
    if (!gone[0]) continue;
    take.thaans = gone[0].take;
    stockLines.push(...gone[0].lines);
  }
  const card = emptyCard("Did these goods come back?", person);
  card.lines.push({ label: "Day", value: shortDay(input.date) }, { label: "Money", value: "Nothing to pay" });
  card.table = {
    columns: [{ label: "Product", number: false }, { label: "Came back", number: true }],
    rows: parts.map((part) => [part.product.name, amountText(part.qty, part.unit, part.base, part.product.base_unit)]), more: 0,
  };
  card.colours = parts.map((part) => part.product.colour ?? null);
  card.lines.push(...stockLines);
  const { away } = await desk.shop.given({ state: "open", person: person_id });
  const units = new Map<string, number>();
  for (const sum of away) units.set(sum.base_unit, roundQty((units.get(sum.base_unit) ?? 0) + sum.base));
  for (const part of parts) units.set(part.product.base_unit, roundQty((units.get(part.product.base_unit) ?? 0) - part.base));
  const rest = [...units].filter(([, base]) => base > 0).map(([unit, base]) => `${qty(base)} ${unit}`).join(", ");
  card.lines.push({ label: `Still with ${person}`, value: rest === "" ? "Nothing" : rest });
  const note = clean(input.note, 300);
  if (note !== null) card.lines.push({ label: "Note", value: note });
  return {
    payload: { person_id, date: input.date, note, takes, items: parts.map((part) => ({ id: part.product.id, name: part.product.name, qty: part.qty, unit: part.unit, base_qty: part.base })) },
    card, facts: { came_back_from: person, still_there: rest === "" ? "nothing" : rest },
  };
}

/** Sold by the other shop: an ordinary sale to it, of goods that are with it. */
export async function givenSold(input: GivenSoldInput, desk: Desk): Promise<WorkedOut | Problem> {
  const read = await partsOf(input.items, desk);
  if (isProblem(read)) return read;
  const { person_id, person, parts } = read;
  for (const [at, { price, price_per, qty: said }] of input.items.entries()) {
    const part = parts[at]!;
    // "800" was said for a thaan, but what is left is no round number of thaan
    if (price !== null && (price_per ?? null) === null && said === null && part.unit !== part.takes[0]!.row.unit) {
      return problem("which_unit", `${qty(part.base)} ${part.product.base_unit} of ${part.product.name} are left. Is the price for one ${part.product.base_unit} or one ${part.takes[0]!.row.unit}?`, "Ask, and send the answer in price_per.");
    }
  }
  const sold = new Map<string, number>();
  for (const { product, base } of parts) sold.set(product.id, roundQty((sold.get(product.id) ?? 0) + base));
  // these goods are the ones that may leave now
  const shop: Desk["shop"] = {
    ...desk.shop,
    products: async (ids) => (await desk.shop.products(ids)).map((row) => (row.with_others === undefined ? row : { ...row, with_others: Math.max(0, roundQty(row.with_others - (sold.get(row.id) ?? 0))) })),
  };
  const made = await sale({
    person_id, price_kind: input.price_kind, bill_discount: input.bill_discount, paid: input.paid, paid_percent: input.paid_percent ?? null, method: input.method, due_on: input.due_on,
    date: input.date, note: input.note,
    items: parts.map((part, at) => ({ product_id: part.product.id, qty: part.qty, unit: part.unit, price: input.items[at]!.price, price_per: input.items[at]!.price_per ?? null, discount: null,
      stock: input.items[at]!.stock ?? null, fixed: true, given_ids: part.takes.map(({ row }) => row.id) })),
  }, { ...desk, shop });
  if (isProblem(made)) return made;
  const card: Card = { ...made.card, title: "Save these goods as sold?", lines: [{ label: "Given on", value: [...new Set(parts.flatMap((part) => part.takes.map((take) => shortDay(take.row.day))))].join(", ") }, ...made.card.lines] };
  return { payload: { takes: takesOf(parts), sale: made.payload }, card, facts: { sold_by: person, becomes: "a sale to this shop, when Allow is pressed", ...made.facts } };
}

/** What became of it: "Sold 1 thaan (25 gaz), sale 12". */
const fate = (row: Given): string => row.moves.map((move) => `${move.what === "sold" ? "Sold" : "Came back"} ${givenText(row, move.qty)}${move.sale_no === null ? "" : `, sale ${move.sale_no}`}`).join("; ");

export function givenTable(title: string, rows: readonly Given[], total: number, note: string | null): View {
  const more = rows.some((row) => row.moves.length > 0);
  const noted = rows.some((row) => row.note !== null);
  return {
    type: "table", title, note, total,
    columns: [
      { label: "Shop", number: false }, { label: "Product", number: false }, { label: "With them", number: true }, { label: "Given on", number: false },
      ...(more ? [{ label: "What happened", number: false }] : []),
      ...(noted ? [{ label: "Note", number: false }] : []),
    ],
    rows: rows.map((row) => [row.person, row.name, row.left > 0 ? givenText(row, row.left) : "Nothing", shortDay(row.day), ...(more ? [fate(row) || "—"] : []), ...(noted ? [row.note ?? "—"] : [])]),
    marks: rows.map(() => null),
  };
}
export const givenForModel = (row: Given) => ({
  given_id: row.id, shop: row.person, person_id: row.person_id, product_id: row.product_id, product: row.name, given: givenText(row, row.base_qty), given_on: row.day,
  still_with_them: row.left > 0 ? givenText(row, row.left) : "nothing", ...(row.moves.length === 0 ? {} : { what_happened: fate(row) }), note: row.note, given_by: row.by,
});
