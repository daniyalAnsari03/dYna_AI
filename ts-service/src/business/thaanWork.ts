import { problem, type Problem, type StockQuestion } from "./problems.js";
import { money, qty, roundMoney, roundQty } from "./rules/money.js";
import { unitKey, type Units } from "./rules/units.js";
import type { Product } from "./store.js";

/**
 * Which thaan is cut. Every thaan has its own gaz and its own purchase rate, and the person chooses: the app only
 * takes one by itself when there is no difference (same rate and same gaz) or when everything goes.
 */

export type StockPart = {
  stock: number;
  /** base units in open orders */
  held: number;
  /** whose order; a salesman gets only his own */
  orders: { no: number; qty: number; name: string | null }[];
  /** one per purchase rate, the oldest first; cost is missing for a role that may not see it */
  groups: StockGroup[];
};
export type StockGroup = {
  qty: number; cost?: number | null; known: boolean;
  lots: { id: string; seq: number; loose: number; item: string | null }[];
  thaans: Thaan[];
};
export type Thaan = { id: string; gaz: number; lot: string; place_id: string | null; given_id: string | null; place: string | null; given: string | null };
export type StockParts = Record<string, StockPart>;

/** What the person said about it; everything empty when nothing was said. */
export type StockChoice = {
  which?: "old" | "new" | null;
  /** the purchase rate of the stock */
  rate?: number | null;
  /** how long the thaan is that is cut; 0 for goods that are in no thaan */
  thaan_gaz?: number | null;
  /** exact ones, from a form */
  thaans?: string[] | null;
};
/** An entry as the database takes it. */
export type Take = { thaan?: string; lot?: string; qty: number; before: number; given?: string; which?: "old" | "new" };
export type Taken = {
  take: Take[];
  base: number;
  /** what these goods cost all together; null when a rate is not known, undefined for a role that may not see it */
  cost: number | null | undefined;
  /** not in the shop */
  waiting: number;
  lines: { label: string; value: string | { from: string; to: string } }[];
};

const PIECES = new Set(["thaan", "roll", "bolt"]);
/** The unit in which one piece of cloth is counted. */
export const thaanUnit = (product: Units) => product.units.find((unit) => PIECES.has(unitKey(unit.name))) ?? null;
export const isThaan = (unit: string) => PIECES.has(unitKey(unit));
export const hasThaans = (product: Units, part: StockPart | undefined): boolean =>
  thaanUnit(product) !== null || (part?.groups.some((group) => group.thaans.length > 0) ?? false);

export const which = (groups: readonly unknown[], at: number): "old" | "new" | null => (groups.length < 2 ? null : at === groups.length - 1 ? "new" : "old");
export const stockName = (name: "old" | "new" | null) => (name === "new" ? "New stock" : name === "old" ? "Old stock" : "Stock");
/** "New stock, Rs 550"; without the rate for a role that may not see it */
export function groupName(groups: readonly StockGroup[], at: number, currency: string): string {
  const { cost, known } = groups[at]!;
  const rate = cost === undefined ? "" : known && cost !== null ? `, ${money(cost, currency)}` : ", purchase rate not known";
  return `${stockName(which(groups, at))}${rate}`;
}
const sum = (list: readonly number[]) => roundQty(list.reduce((all, one) => all + one, 0));
/** "3 of 25 gaz and 1 of 18 gaz" */
export function sizesText(sizes: readonly number[], unit: string, word = "thaan"): string {
  const count = new Map<number, number>();
  for (const size of sizes) count.set(size, (count.get(size) ?? 0) + 1);
  return [...count].sort(([a], [b]) => b - a).map(([size, many]) => `${many} ${word} of ${qty(size)} ${unit}`).join(", ");
}
const FULL = 0.0005;

export type Shelf = { parts: StockParts; currency: string };
export type Wanted = {
  product: Product;
  /** in base units */
  base: number;
  /** whole thaans were said: how many, and how long one is by the unit */
  pieces: { count: number; size: number } | null;
  choice: StockChoice | null | undefined;
  /** where the goods lie: null is the main shop */
  place?: string | null;
  /** the goods that are with another shop, by the entries of that shop */
  given?: readonly string[] | null;
  /** only goods of this purchase */
  item?: string;
  /** more than there is may go: the rest is waited for */
  short?: boolean;
  delivery?: boolean;
  /** the quantity is fixed, as in an order */
  fixed?: boolean;
};

/** Takes the goods off the shelf copy, so that a second line of the same product sees what is left. */
export function takeFrom(shelf: Shelf, wanted: Wanted): Taken | Problem {
  const { product, choice } = wanted;
  const { currency } = shelf;
  const unit = product.base_unit;
  const part = shelf.parts[product.id];
  const groups = part?.groups ?? [];
  const place = wanted.place ?? null, given = wanted.given ?? null;
  const here = groups.map((group, at) => {
    const lots = group.lots.filter((lot) => wanted.item === undefined || lot.item === wanted.item);
    return {
      at, group,
      thaans: group.thaans.filter((one) => one.place_id === place && (given === null ? one.given_id === null : one.given_id !== null && given.includes(one.given_id)) && lots.some((lot) => lot.id === one.lot)),
      // nobody wrote down where goods without a thaan lie
      lots: given === null || !groups.some((other) => other.thaans.some((one) => one.given_id !== null && given.includes(one.given_id))) ? lots.filter((lot) => lot.loose > 0) : [],
    };
  }).filter(({ thaans, lots }) => thaans.length > 0 || lots.length > 0);
  type Here = (typeof here)[number];
  const loose = ({ lots }: Here) => sum(lots.map((lot) => lot.loose));
  const all = (one: Here) => roundQty(sum(one.thaans.map((thaan) => thaan.gaz)) + loose(one));
  const total = sum(here.map(all));
  const list = (some: readonly Here[]) => some.map((one) => `${groupName(groups, one.at, currency)}: ${[
    ...(one.thaans.length === 0 ? [] : [sizesText(one.thaans.map((thaan) => thaan.gaz), unit)]), ...(loose(one) > 0 ? [`${qty(loose(one))} ${unit} not divided into thaans`] : []),
  ].join(", ")}`).join(". ");
  const about: StockQuestion = { product_id: product.id, name: product.name, unit, need: wanted.base, place, given, count: wanted.pieces !== null && wanted.fixed !== true ? wanted.pieces.count : null };
  const ask = (code: string, what: string, how: string, some: readonly Here[] = here) => ({ ...problem(code, `${product.name}: ${what} ${list(some)}.`, how), about });

  const out: Taken = { take: [], base: wanted.base, cost: 0, waiting: 0, lines: [] };
  const costs: { cost: number | null | undefined; qty: number }[] = [];
  const use = (one: Here, thaans: { thaan: Thaan; cut: number }[], fromLoose: number) => {
    const name = which(groups, one.at);
    const mark = name === null ? {} : { which: name };
    const label = `${product.name}, ${groupName(groups, one.at, currency).replace(/^\w/, (letter) => letter.toLowerCase())}`;
    const whole = thaans.filter(({ thaan, cut }) => Math.abs(thaan.gaz - cut) < FULL);
    if (whole.length > 0) out.lines.push({ label, value: `${sizesText(whole.map(({ cut }) => cut), unit)}${whole.length === 1 ? ", all of it" : ""}` });
    for (const { thaan, cut } of thaans) {
      if (!whole.some((other) => other.thaan === thaan)) out.lines.push({ label, value: { from: `thaan of ${qty(thaan.gaz)} ${unit}`, to: `${qty(roundQty(thaan.gaz - cut))} ${unit}` } });
      out.take.push({ thaan: thaan.id, qty: cut, before: thaan.gaz, ...(thaan.given_id === null ? {} : { given: thaan.given_id }), ...mark });
      thaan.gaz = roundQty(thaan.gaz - cut);
      costs.push({ cost: one.group.cost, qty: cut });
    }
    let left = fromLoose;
    if (left > 0) out.lines.push({ label, value: `${qty(left)} ${unit}, not divided into thaans yet` });
    for (const lot of one.lots) {
      if (left <= 0) break;
      const cut = Math.min(left, lot.loose);
      if (cut <= 0) continue;
      out.take.push({ lot: lot.id, qty: cut, before: lot.loose, ...mark });
      lot.loose = roundQty(lot.loose - cut);
      left = roundQty(left - cut);
      costs.push({ cost: one.group.cost, qty: cut });
    }
    one.group.qty = roundQty(one.group.qty - sum(thaans.map(({ cut }) => cut)) - fromLoose);
  };
  const done = (): Taken => {
    if (out.waiting > 0) costs.push({ cost: product.cost, qty: out.waiting });
    out.cost = costs.some(({ cost }) => cost === undefined) ? undefined : costs.some(({ cost }) => cost === null) ? null : roundMoney(costs.reduce((all, { cost, qty: many }) => all + cost! * many, 0));
    for (const group of groups) group.thaans = group.thaans.filter((thaan) => thaan.gaz > 0);
    return out;
  };

  // exact ones of a form
  if (choice?.thaans && choice.thaans.length > 0) {
    const picked = choice.thaans.map((id) => here.flatMap((one) => one.thaans.map((thaan) => ({ one, thaan }))).find(({ thaan }) => thaan.id === id));
    if (picked.some((one) => one === undefined)) return { ...problem("changed", `The thaans of ${product.name} have changed.`, "Look at its stock again."), about };
    const sure = picked as { one: Here; thaan: Thaan }[];
    const there = sum(sure.map(({ thaan }) => thaan.gaz));
    if (wanted.delivery && (new Set(choice.thaans).size !== sure.length || there !== wanted.base ||
        (wanted.pieces && sure.length !== wanted.pieces.count))) {
      return ask("which_thaan", "the chosen thaans do not match the order.", "Match both count and length to the order.");
    }
    if (wanted.pieces !== null && wanted.fixed !== true && wanted.pieces.count === sure.length) out.base = there;
    if (out.base > there) return { ...problem("too_little", `${product.name}: the chosen thaans hold ${qty(there)} ${unit}, but ${qty(out.base)} ${unit} are needed.`, "Choose another thaan or one more."), about };
    let left = out.base;
    for (const { one, thaan } of sure) {
      const cut = Math.min(left, thaan.gaz);
      if (cut > 0) use(one, [{ thaan, cut }], 0);
      left = roundQty(left - cut);
    }
    return done();
  }

  const useAll = (some: readonly Here[]) => { for (const one of some) use(one, one.thaans.map((thaan) => ({ thaan, cut: thaan.gaz })), loose(one)); };
  // everything goes: nothing to choose
  const chosenStock = wanted.delivery && (choice?.which != null || choice?.rate != null || choice?.thaan_gaz != null);
  if (wanted.delivery && wanted.base > total) {
    return problem("too_little", `${product.name}: only ${qty(total)} ${unit} are here.`, "Check the stock before delivery.");
  }
  if (wanted.delivery && wanted.pieces && total === wanted.base && here.every(one => loose(one) === 0) &&
      here.flatMap(one => one.thaans).length !== wanted.pieces.count) {
    return ask("which_thaan", "the number of thaans does not match the order.", "Check the thaans and the order.");
  }
  if (!chosenStock && wanted.base >= total && !(wanted.pieces !== null && wanted.fixed !== true && here.some((one) => one.thaans.some((thaan) => thaan.gaz !== wanted.pieces!.size)) && wanted.pieces.count < here.flatMap((one) => one.thaans).length)) {
    if (wanted.base > total && wanted.short !== true) {
      return problem("too_little", `${product.name}: only ${qty(total)} ${unit} are here, ${qty(roundQty(wanted.base - total))} ${unit} short.`, "Say how much there is and ask for the right quantity.");
    }
    useAll(here);
    out.waiting = roundQty(wanted.base - total);
    return done();
  }

  let some = here;
  const said = choice?.rate ?? null;
  if (said !== null) {
    some = here.filter((one) => one.group.cost !== undefined && one.group.cost !== null && Math.abs(one.group.cost - said) < 0.005);
    if (some.length === 0) return ask("which_stock", `no stock has the purchase rate ${money(said, currency)}.`, "Say which rates there are and ask from which one.");
  } else if (choice?.which) {
    some = here.filter((one) => groups.length < 2 || which(groups, one.at) === choice.which);
    if (some.length === 0) return ask("which_stock", `nothing of the ${choice.which} stock is here.`, "Say what there is and ask from which one.");
  }
  // the length of the thaan can name the stock as well
  const size = choice?.thaan_gaz ?? null;
  if (size !== null && some.length > 1) {
    const fitting = some.filter((one) => (size === 0 ? loose(one) > 0 : one.thaans.some((thaan) => Math.abs(thaan.gaz - size) < FULL)));
    if (fitting.length > 0) some = fitting;
  }
  if (some.length > 1) return ask("which_stock", "there is old stock and new stock.", "Ask in one short question from which stock it is, with these rates and thaans, and ask in the same question for everything else that is missing. Never choose yourself.", some);
  const one = some[0]!;

  const equal = (thaans: readonly Thaan[]) => thaans.every((thaan) => Math.abs(thaan.gaz - thaans[0]!.gaz) < FULL);
  const askThaan = () => ask("which_thaan", "the thaans are not the same.", "Ask in one short question which thaan it is, with their gaz, and ask in the same question for everything else that is missing. Never choose yourself.", [one]);
  if (wanted.pieces !== null) {
    const { count, size: long } = wanted.pieces;
    const match = (gaz: number) => one.thaans.filter((thaan) => Math.abs(thaan.gaz - gaz) < FULL);
    // "2 thaan" with "1 thaan = 25 gaz": the whole ones are meant, not a rest of 18 gaz
    const picked = size !== null && size > 0 ? match(size) : match(long);
    if (picked.length >= count && !(wanted.fixed === true && size !== null && size !== long)) {
      const chosen = picked.slice(0, count);
      out.base = sum(chosen.map((thaan) => thaan.gaz));
      use(one, chosen.map((thaan) => ({ thaan, cut: thaan.gaz })), 0);
      return done();
    }
    const rest = roundQty(wanted.base - picked.length * long);
    if ((size === null || size === long || size === 0) && loose(one) >= rest) {
      use(one, picked.map((thaan) => ({ thaan, cut: thaan.gaz })), rest);
      return done();
    }
    if (size === null && wanted.fixed !== true && loose(one) === 0 && one.thaans.length >= count && (equal(one.thaans) || one.thaans.length === count)) {
      const chosen = one.thaans.slice(0, count);
      out.base = sum(chosen.map((thaan) => thaan.gaz));
      use(one, chosen.map((thaan) => ({ thaan, cut: thaan.gaz })), 0);
      return done();
    }
    if (all(one) < wanted.base && one.thaans.length < count) {
      return ask("too_little_here", `${groupName(groups, one.at, currency)} has only ${qty(all(one))} ${unit}, ${qty(roundQty(wanted.base - all(one)))} ${unit} short.`, "Say this and ask from where the rest comes. Two stocks on one bill are two items of the same product.");
    }
    return askThaan();
  }

  if (wanted.base > all(one)) {
    return ask("too_little_here", `${groupName(groups, one.at, currency)} has only ${qty(all(one))} ${unit}, ${qty(roundQty(wanted.base - all(one)))} ${unit} short.`, "Say this and ask from where the rest comes. Two stocks on one bill are two items of the same product.");
  }
  if (wanted.base === all(one)) {
    useAll([one]);
    return done();
  }
  let thaans = one.thaans;
  if (size !== null && size > 0 && thaans.length > 0) {
    thaans = thaans.filter((thaan) => Math.abs(thaan.gaz - size) < FULL);
    if (thaans.length === 0) return ask("which_thaan", `there is no thaan of ${qty(size)} ${unit}.`, "Say which thaans there are and ask which one it is.", [one]);
  } else if (size === 0 || thaans.length === 0) {
    if (loose(one) < wanted.base) return askThaan();
    use(one, [], wanted.base);
    return done();
  } else if (loose(one) > 0 || !equal(thaans)) return askThaan();
  if (sum(thaans.map((thaan) => thaan.gaz)) < wanted.base) return askThaan();
  const cuts: { thaan: Thaan; cut: number }[] = [];
  let left = wanted.base;
  for (const thaan of thaans) {
    if (left <= 0) break;
    const cut = Math.min(left, thaan.gaz);
    cuts.push({ thaan, cut });
    left = roundQty(left - cut);
  }
  use(one, cuts, 0);
  return done();
}

/** Goods without thaans, such as mugs: the oldest first, as always. Only the cost is wanted here. */
export function oldestCost(shelf: Shelf, product: Product, base: number): number | null | undefined {
  const lots = (shelf.parts[product.id]?.groups ?? []).flatMap((group) => group.lots.map((lot) => ({ lot, cost: group.cost }))).sort((a, b) => a.lot.seq - b.lot.seq);
  let left = base, all: number | null | undefined = 0;
  const add = (cost: number | null | undefined, many: number) => {
    all = cost === undefined || all === undefined ? undefined : cost === null || all === null ? null : all + cost * many;
  };
  for (const { lot, cost } of lots) {
    const cut = Math.min(left, lot.loose);
    if (cut <= 0) continue;
    lot.loose = roundQty(lot.loose - cut);
    left = roundQty(left - cut);
    add(cost, cut);
  }
  if (left > 0) add(product.cost, left);
  return typeof all === "number" ? roundMoney(all) : all;
}

/** "order 3 of Example Store: 50 gaz"; a salesman reads names only on his own orders */
export function heldText(part: StockPart, unit: string): string {
  const named = part.orders.map((row) => `order ${row.no}${row.name === null ? "" : ` of ${row.name}`}: ${qty(row.qty)} ${unit}`);
  const others = roundQty(part.held - sum(part.orders.map((row) => row.qty)));
  return [...named.slice(0, 5), ...(named.length > 5 ? [`${named.length - 5} more orders`] : []), ...(others > 0 ? [`${named.length === 0 ? "" : "other orders: "}${qty(others)} ${unit}${named.length === 0 ? " in open orders" : ""}`] : [])].join(", ");
}
export const freeOf = (product: Pick<Product, "stock" | "with_others">, part: StockPart | undefined): number =>
  roundQty(product.stock - (product.with_others ?? 0) - (part?.held ?? 0));

/** The thaans of goods that come in: as they were counted, or "4 thaan" by the length of the unit. null: only gaz were said. */
export function thaansIn(count: number, unit: Units["units"][number], base: number, said?: readonly number[] | null): number[] | null | Problem {
  if (said && said.length > 0) {
    const thaans = said.map(roundQty);
    if (thaans.some((gaz) => gaz <= 0) || thaans.length > 500) return problem("wrong_quantity", "A thaan is too short or there are too many.", "Ask for the lengths again.");
    if (sum(thaans) > base) return problem("wrong_quantity", `The thaans together are ${qty(sum(thaans))}, more than ${qty(base)}.`, "Ask how long the thaans are and how much came in all together.");
    return thaans;
  }
  const whole = Math.abs(count);
  return isThaan(unit.name) && Number.isInteger(whole) && whole >= 1 && whole <= 500 ? Array<number>(whole).fill(unit.contains) : null;
}

const LENGTHS = new Set(["gaz", "metre"]);
/** Goods that are measured by length, or counted in thaans: only these are asked for their thaans. */
export const isCloth = (units: Units): boolean => LENGTHS.has(unitKey(units.base_unit)) || isThaan(units.base_unit) || thaanUnit(units) !== null;

/** As it was said: "3 of 100 and 2 of 75", "all of 100", "5 altogether". */
export type Rolls = readonly { count: number | null; length: number | null }[];
/**
 * The length of every thaan in base units, worked out from what was said. `total` is the quantity in base units, or null
 * when the goods were counted in thaans; then `many` is that count. Nothing is guessed: what does not come out is asked.
 */
export function rollsOf(name: string, rolls: Rolls, { total, many, factor, units, loose }: { total: number | null; many: number | null; factor: number; units: Units; loose: boolean }): number[] | Problem {
  const unit = units.base_unit;
  const ask = (say: string) => problem("wrong_quantity", say, "Say this in one short line and ask how many thaans there are, how long each one is, and how much came in all together. Never choose yourself which number is right.");
  const list = rolls.map(({ count, length }) => ({ count, length: length === null ? null : roundQty(length * factor) }));
  const own = total === null ? thaanUnit(units)?.contains ?? null : null;
  for (const one of list) if (one.length === null && own !== null) one.length = own;
  const open = list.filter((one) => one.count === null || one.length === null);
  if (open.length > 1 || open.some((one) => one.count === null && one.length === null)) return ask(`${name}: it is not clear how many thaans there are and how long each one is.`);
  const [last] = open;
  if (last !== undefined) {
    const known = list.filter((one) => one !== last);
    if (last.length === null) {
      if (total === null) return ask(`${name}: nobody said how long the thaans are.`);
      const rest = roundQty(total - sum(known.map((one) => one.count! * one.length!)));
      if (rest <= 0) return ask(`${name}: the thaans are more than ${qty(total)} ${unit}.`);
      last.length = roundQty(rest / last.count!);
    } else {
      const rest = total === null ? many! - known.reduce((all, one) => all + one.count!, 0) : roundQty(total - sum(known.map((one) => one.count! * one.length!))) / last.length;
      const whole = Math.round(rest);
      if (whole < 1 || Math.abs(rest - whole) * last.length > 0.01 * Math.max(whole, 1)) {
        if (!(loose && rest >= 1)) return ask(total === null ? `${name}: the thaans do not come to ${qty(many!)}.` : `${name}: ${qty(total)} ${unit} do not divide evenly into thaans of ${qty(last.length)} ${unit}.`);
        last.count = Math.floor(rest);
      } else last.count = whole;
    }
  }
  const count = list.reduce((all, one) => all + one.count!, 0);
  if (count > 500 || list.some((one) => one.length! <= 0)) return ask(`${name}: a thaan is too short, or there are too many.`);
  if (total === null && count !== many) return ask(`${name}: ${qty(many!)} thaan came in, but the lengths are for ${qty(count)}.`);
  const thaans = list.flatMap((one) => Array<number>(one.count!).fill(one.length!));
  if (total === null) return thaans;
  const off = roundQty(total - sum(thaans));
  // a metre in gaz, or a third of the whole, misses it by a hair
  if (off !== 0 && Math.abs(off) <= 0.01 * thaans.length) thaans[thaans.length - 1] = roundQty(thaans.at(-1)! + off);
  else if (off < 0 || (off > 0 && !loose)) return ask(`${name}: the thaans come to ${qty(sum(thaans))} ${unit}, but ${qty(total)} ${unit} came in.`);
  return thaans;
}

export type Leaving = { product: Product; count: number; unit: Units["units"][number]; base: number; choice?: StockChoice | null; place?: string | null; given?: readonly string[] | null; item?: string };
/** Goods that leave without a sale. The quantity is fixed; only goods with thaans need a choice. */
export async function goesOut(goods: readonly Leaving[], shop: { parts: (ids: readonly string[]) => Promise<StockParts> }, currency: string, moves = false): Promise<(Taken | null)[] | Problem> {
  const shelf: Shelf = { parts: await shop.parts([...new Set(goods.map(({ product }) => product.id))]), currency };
  const all: (Taken | null)[] = [];
  for (const { product, count, unit, base, choice, ...where } of goods) {
    const part = shelf.parts[product.id];
    // goods that only change their place need a thaan only when thaans were said or lie there
    const there = where.given !== undefined || moves ? part?.groups.some((group) => group.thaans.some((thaan) => thaan.place_id === (where.place ?? null)
      && (where.given == null ? thaan.given_id === null : where.given.includes(thaan.given_id ?? "")))) === true || (where.given == null && isThaan(unit.name)) : true;
    if (!hasThaans(product, part) || !there) {
      all.push(null);
      continue;
    }
    const taken = takeFrom(shelf, { product, base, pieces: isThaan(unit.name) && Number.isInteger(count) ? { count, size: unit.contains } : null, choice, fixed: true, ...where });
    if ("problem" in taken) return taken;
    all.push(taken);
  }
  return all;
}

/** Goods that move to a place or to another shop: goods without a thaan become thaans there only when whole thaans were said. */
export function movedTake(taken: Taken, count: number, unit: Units["units"][number]): Take[] {
  if (!isThaan(unit.name) || !Number.isInteger(count)) return taken.take.filter((one) => one.thaan !== undefined);
  return taken.take.flatMap((one) => {
    if (one.thaan !== undefined) return [one];
    const out: Take[] = [];
    let left = one.qty, before = one.before;
    while (left > 0) {
      const cut = Math.min(left, unit.contains);
      out.push({ ...one, qty: cut, before });
      left = roundQty(left - cut);
      before = roundQty(before - cut);
    }
    return out;
  });
}
