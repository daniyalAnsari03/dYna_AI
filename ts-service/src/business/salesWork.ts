import { emptyCard, orDash, type Card, type Cell } from "./cards.js";
import type { CustomerInput, CustomerPaymentInput, SaleCancelInput, SaleInput, SaleReturnInput } from "./inputs.js";
import { isProblem, problem, type Problem } from "./problems.js";
import { MAX_MONEY, MAX_QTY, money, qty, roundMoney, roundQty } from "./rules/money.js";
import { countText, rateText, type RateKind } from "./rules/lineText.js";
import { noRate, otherKind, rateFixed, rateFor, type Sold } from "./rules/rates.js";
import { isTotal, rateOf, valueOf } from "./rules/per.js";
import { findUnit, unitKey, unitNames } from "./rules/units.js";
import { freeOf, hasThaans, heldText, isThaan, oldestCost, takeFrom, type Shelf, type StockChoice, type Take } from "./thaanWork.js";
import { warnTogether } from "./rules/variants.js";
import { awayProblem } from "./givenWork.js";
import { warnElsewhere } from "./placeWork.js";
import { BusinessProblem, type Customer, type Product, type Sale } from "./store.js";
import { isDay, shortDay } from "./rules/dates.js";
import { balanceText } from "./views.js";
import { billRows, type InSet } from "./rules/billRows.js";
import { openSets } from "./setWork.js";
import type { Desk, Extra, WorkedOut } from "./workOut.js";

/** The cards of sales, returns, customers and their payments: every figure is worked out here. */

export const squash = (text: string) => text.replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, " ").trim();
export const clean = (text: string | null, max: number) => (text === null ? null : squash(text).slice(0, max) || null);

export const NO_PERSON = problem("not_found", "This customer is not in the shop.", "Call find_person and use a person_id from its answer.");
const NO_SALE = problem("not_found", "There is no sale with this number.", "Ask for the number on the bill, or look for it with list_sales.");

export const NO_DAY = problem("wrong_dates", "This day does not exist.", "Work the day out again from today's date in the facts.");

/** null for "not there"; everything else is a real failure. */
export async function orNull<T>(asked: Promise<T>): Promise<T | null> {
  try {
    return await asked;
  } catch (error) {
    if (error instanceof BusinessProblem && error.code === "not_found") return null;
    throw error;
  }
}
export const customerOf = async (desk: Desk, id: string): Promise<Customer | null> => {
  const person = await orNull(desk.shop.person(id));
  return person?.kind === "customer" ? person : null;
};

/** Who the card is for; `fresh` is somebody who is added together with it and has no id yet. */
export type Party = Customer & { fresh?: { name: string; phone: string | null } };
/**
 * The person of a card by id, or by the name of somebody new. A name that is there already is that person, so nobody is
 * added twice; a similar one is a warning on the card.
 */
export async function partyOf(desk: Desk, kind: "customer" | "supplier", input: { person_id: string | null; new_name?: string | null; new_phone?: string | null }): Promise<{ party: Party | null; near: string[] } | Problem> {
  if (input.person_id !== null) {
    const person = await orNull(desk.shop.person(input.person_id));
    return { party: person?.kind === kind ? person : null, near: [] };
  }
  const name = squash(input.new_name ?? "").slice(0, 80).trim();
  if (name === "") return { party: null, near: [] };
  const { rows } = await desk.shop.findPeople(kind, name, 5);
  const same = rows.filter((row) => row.name.toLowerCase() === name.toLowerCase());
  if (same.length > 1) return problem("which_person", `There are ${same.length} ${kind}s with the name ${name}.`, "Ask which one, with the area or the phone, and send the person_id.");
  if (same[0] !== undefined) return { party: same[0], near: [] };
  const phone = clean(input.new_phone ?? null, 30);
  return {
    party: { id: "", kind, name, phone, area: null, credit_limit: null, balance: 0, rev: 1, fresh: { name, phone } },
    near: [...rows.filter((other) => other.match >= 0.8).map((other) => `A ${kind} with a similar name is already there: ${[other.name, other.area, other.phone].filter((part) => part !== null).join(", ")}.`), ...phoneWarning(phone)],
  };
}
/** The line that says who is added with this card. */
export const newPersonLine = (kind: "customer" | "supplier", { name, phone }: { name: string; phone: string | null }) => ({ label: `New ${kind}`, value: [name, phone].filter((part) => part !== null).join(", ") });
/** What the card saves about its person. */
export const partyPayload = (party: Party | null) => ({ person_id: party === null || party.fresh !== undefined ? null : party.id, ...(party?.fresh === undefined ? {} : { new_person: party.fresh }) });

export const moved = (from: number, to: number, currency: string): Cell => {
  const [before, after] = [balanceText(from, currency), balanceText(to, currency)];
  return before === after ? after : { from: before, to: after };
};

/** Shares of a discount that add up to it exactly: the last line that has a value takes the rest. */
export function spread(discount: number, lines: readonly number[]): number[] {
  const sum = roundMoney(lines.reduce((all, line) => all + line, 0));
  const last = lines.reduce((at, line, i) => (line > 0 ? i : at), -1);
  let left = discount;
  return lines.map((line, i) => {
    const share = sum === 0 ? 0 : i === last ? left : Math.min(roundMoney((discount * line) / sum), left, line);
    left = roundMoney(left - share);
    return share;
  });
}

/** A number that is too short is saved, but the card says so. */
export function phoneWarning(phone: string | null): string[] {
  if (phone === null) return [];
  const digits = phone.replace(/\D/g, "");
  const short = digits.length < 10 || (digits.startsWith("03") && digits.length < 11);
  return short ? [`This phone number has only ${digits.length} ${digits.length === 1 ? "digit" : "digits"}. Please check it.`] : [];
}

export async function customer(input: CustomerInput, desk: Desk, extra: Extra): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  const old = input.person_id === null ? null : await customerOf(desk, input.person_id);
  if (input.person_id !== null && old === null) return NO_PERSON;
  if (old !== null && extra.rev !== undefined && extra.rev !== old.rev) {
    return problem("changed", "Somebody changed this customer. Open it again.", "Look the customer up again.");
  }
  if (!isDay(input.date)) return NO_DAY;
  const keep = extra.full === true ? null : old;
  if (input.no_limit === true && input.credit_limit !== null) return problem("two_limits", "There is a new limit, and also no limit.", "Send the limit, or remove_credit_limit, not both.");
  const name = squash(input.name).slice(0, 80);
  if (name === "") return problem("missing_name", "A customer needs a name.", "Ask for the name.");
  if (old !== null && input.opening_balance !== null) {
    return problem("no_opening", "An old balance is only for a new customer.", "Use prepare_customer_payment for money that came in.");
  }
  const next = {
    name,
    phone: clean(input.phone, 30) ?? keep?.phone ?? null,
    area: clean(input.area, 60) ?? keep?.area ?? null,
    credit_limit: input.no_limit === true ? null : input.credit_limit === null ? (keep?.credit_limit ?? null) : roundMoney(input.credit_limit),
  };
  const card = emptyCard(old === null ? "Save this customer?" : "Save these changes?", old?.name ?? name);
  const limitOf = (value: number | null) => (value === null ? "No limit" : money(value, currency));
  const rows: [string, string, string][] = [
    ["Name", old?.name ?? "—", name],
    ["Phone", old?.phone ?? "—", next.phone ?? "—"],
    ["Area", old?.area ?? "—", next.area ?? "—"],
    ["Credit limit", old === null ? "—" : limitOf(old.credit_limit), old === null ? orDash(next.credit_limit, (v) => money(v, currency)) : limitOf(next.credit_limit)],
  ];
  const opening = input.opening_balance === null ? 0 : roundMoney(input.opening_balance);
  if (input.left_out !== undefined) {
    const parts = [...(input.left_out.limit === null ? [] : [`credit limit ${money(input.left_out.limit, currency)}`]), ...(input.left_out.opening === null ? [] : [`old balance ${money(input.left_out.opening, currency)}`])];
    card.warnings.push(`Not on this card: ${parts.join(" and ")}. The owner or a manager can add it.`);
  }
  if (old === null) {
    for (const [label, , value] of rows) if (label !== "Name" && value !== "—") card.lines.push({ label, value });
    if (opening !== 0) card.lines.push({ label: "Old balance", value: money(opening, currency) });
    const { rows: near } = await desk.shop.findPeople("customer", name, 3);
    for (const other of near) if (other.match >= 0.8) card.warnings.push(`A customer with a similar name is already there: ${[other.name, other.area, other.phone].filter((part) => part !== null).join(", ")}.`);
  } else {
    for (const [label, from, to] of rows) if (from !== to) card.lines.push({ label, value: { from, to } });
    if (card.lines.length === 0) return problem("no_change", `Nothing changes for ${old.name}.`, "Tell the person that it is already like this.");
  }
  if (next.phone !== (old?.phone ?? null)) card.warnings.push(...phoneWarning(next.phone));
  return {
    payload: { id: old?.id ?? null, rev: old?.rev ?? null, ...next, opening_balance: opening, date: input.date },
    card,
    facts: { name, new: old === null },
  };
}

type Line = {
  product: Product; qty: number; unit: string; base: number; price: number; discount: number; total: number; set?: InSet;
  /** whole thaans that are not as long as the unit says */
  pieces?: number;
  /** where the price comes from: the price kind of the sale, the other one, a price list, or what the person said */
  rate: RateKind;
  /** which goods go, and what they cost */
  take?: Take[]; cost?: number | null | undefined;
};
export const RATE_WORDS = { retail: "Retail", wholesale: "Wholesale" } as const;
/** Lines with their prices: the special prices of the customer, then the saved rate. An order that goes out keeps its own. */
export type Priced = {
  lines: Line[];
  /** base units of each product */
  leaving: { product: Product; base: number }[];
  /** the price list that was used */
  rates: string | null;
  /** the rate that counts for the bill: the chosen one, or the only one that these goods have */
  kind: Sold;
  shelf: Shelf;
};

/** Fills the table of the card, and warns when a price is below the purchase rate. leaves: the goods go now, so the thaans are chosen. */
export async function priced(input: Pick<SaleInput, "of_order" | "items" | "sets" | "price_kind">, buyer: Customer | null, desk: Desk, card: Card, leaves: boolean): Promise<Priced | Problem> {
  const { currency } = desk;
  const list = buyer?.rate_list ? await orNull(desk.shop.rateList(buyer.rate_list.id)) : null;
  const special = new Map(list?.items.map((item) => [item.product_id, item.price]));
  let rates: string | null = null;
  const sets = await openSets(input.sets ?? [], input.price_kind, desk);
  if ("problem" in sets) return sets;
  const items = [...input.items, ...sets.items];
  if (items.length === 0) return problem("nothing_sold", "Add at least one product.", "Ask what was sold.");
  if (items.length > 200) return problem("too_many", "This is too much for one bill. Make two.", "Say so.");
  const found = new Map((await desk.shop.products([...new Set(items.map((item) => item.product_id))])).map((item) => [item.id, item]));
  const shelf: Shelf = { parts: await desk.shop.parts([...found.keys()]), currency };
  // so that the same product on two lines is not counted twice in the warnings
  const held = structuredClone(shelf.parts);

  const lines: Line[] = [];
  const stockLines: Card["lines"] = [];
  const cheap = new Map<string, Product>();
  /** goods that have only the other rate, and the rates that were really used */
  const atOther = new Set<string>(sets.at_other);
  const used = new Set<Sold>();
  const other = otherKind(input.price_kind);
  const leaving = new Map<string, number>();
  for (const item of items) {
    const product = found.get(item.product_id);
    if (product === undefined) return problem("not_found", "This product is not in the shop.", "Call find_product and use a product_id from its answer.");
    const unit = findUnit(product, item.unit);
    if (unit === null) {
      return problem("unknown_unit", `${product.name} is sold by ${unitNames(product).join(", ")}; "${squash(item.unit).slice(0, 30)}" is not one of its units.`, isThaan(item.unit)
        ? `It has no thaan of a fixed length. When the person said in this talk how many ${product.base_unit} the thaan has, do not ask again: call the tool again with the ${product.base_unit} of all thaans together as qty, ${product.base_unit} as the unit, and the thaans in note, such as "1 thaan of 20 ${product.base_unit}". Only when no length was said, ask how many ${product.base_unit} one thaan has.`
        : "Ask how many of a known unit it is.");
    }
    let count = roundQty(item.qty), name = unit.name;
    let base = roundQty(count * unit.contains);
    let pieces: number | undefined;
    if (count <= 0 || base <= 0 || base > MAX_QTY) return problem("wrong_quantity", "This quantity is too small or too large.", "Ask for the quantity again.");
    let goods: { take?: Take[]; cost?: number | null | undefined } = {};
    if (leaves) {
      if (hasThaans(product, shelf.parts[product.id])) {
        const whole = isThaan(unit.name) && Number.isInteger(count);
        const chosen = takeFrom(shelf, { product, base, pieces: whole ? { count, size: unit.contains } : null, choice: item.stock, short: input.of_order !== true, delivery: input.of_order === true, fixed: item.fixed === true || item.as_set !== undefined, given: item.given_ids ?? null });
        if ("problem" in chosen) return chosen;
        if (chosen.base !== base) {
          // thaans of another length: the bill counts the gaz, the card says both
          pieces = count;
          base = chosen.base;
          count = base;
          name = product.base_unit;
        }
        goods = { take: chosen.take, cost: chosen.cost };
        stockLines.push(...chosen.lines);
      } else goods = { cost: oldestCost(shelf, product, base) };
    }
    if (item.as_set !== undefined) {
      const { total, ...set } = item.as_set;
      if (item.set_rate !== undefined) {
        // the rate of the set does not stand in for a product that was never priced
        if (rateFor(product, input.price_kind) === null) return noRate(product.name);
        used.add(item.set_rate);
      }
      lines.push({ product, qty: count, unit: name, base, price: roundMoney(item.price ?? 0), discount: 0, total, set, rate: item.set_rate ?? input.price_kind, ...goods });
      leaving.set(product.id, roundQty((leaving.get(product.id) ?? 0) + base));
      continue;
    }
    const agreed = item.agreed === true && item.price !== null;
    const rate = agreed ? undefined : special.get(product.id);
    if (rate !== undefined) rates = list!.name;
    // goods that have only one rate are sold at it, and the card says so
    const own = rateFor(product, input.price_kind);
    const saved = rate ?? own?.rate ?? null;
    if (saved === null && !agreed) return noRate(product.name);
    if (rate === undefined && own !== null && !agreed) {
      used.add(own.kind);
      if (own.kind !== input.price_kind) atOther.add(product.name);
    }
    // "2 thaan at 480 a gaz", or one amount for the whole line
    const said = item.price === null || ((item.price_per === null || item.price_per === undefined) && pieces === undefined) ? null : { amount: item.price, per: item.price_per ?? unit.name };
    // a price for "one thaan" is for each of them, however long it is
    const value = said === null ? null : pieces !== undefined && isThaan(said.per) ? roundMoney(said.amount * pieces) : valueOf(said.amount, said.per, base, product);
    if (said !== null && value === null) return problem("unknown_unit", `${product.name} is not sold by ${squash(said.per).slice(0, 30)}.`, `Its units are: ${unitNames(product).join(", ")}. Ask what the price is for.`);
    const { price, rounding } = value === null ? { price: roundMoney(item.price ?? saved! * (pieces === undefined ? unit.contains : 1)), rounding: 0 } : rateOf(value, count);
    if (said !== null) {
      card.lines.push({ label: `Price of ${product.name}`, value: `${isTotal(said.per) ? `${money(value!, currency)} for ${qty(count)} ${name} = ${money(price, currency)} per ${name}` : `${money(said.amount, currency)} per ${squash(said.per)}`}${rounding === 0 ? "" : `, less ${money(rounding, currency)} rounding`}` });
    }
    const full = roundMoney(count * price);
    const usual = saved === null ? null : roundMoney(saved * base);
    // what was said is only right when it is the saved rate
    const told = value ?? full;
    const differs = item.price !== null && (usual === null || (Math.abs(told - usual) >= 0.015 && Math.abs(price - roundMoney(saved! * (base / count))) >= 0.01));
    if (differs && !agreed) {
      const second = own === null || rate !== undefined ? null : product[other];
      return rateFixed({
        name: product.name, unit: isThaan(unit.name) ? product.base_unit : unit.name, rate: money(isThaan(unit.name) ? saved! : saved! * unit.contains, currency), value: told, usual: usual!,
        other: typeof second === "number" && Math.abs(told - second * base) < 0.015 ? other : null,
      }, currency);
    }
    const discount = roundMoney((item.discount ?? 0) + rounding);
    if (discount > full) return problem("wrong_discount", `The discount on ${product.name} is more than its price.`, "Ask for the discount again.");
    lines.push({ product, qty: count, unit: name, base, price, discount, total: roundMoney(full - discount), ...(pieces === undefined ? {} : { pieces }), ...goods,
      rate: differs ? "said" : rate !== undefined ? "special" : own?.kind ?? input.price_kind });
    leaving.set(product.id, roundQty((leaving.get(product.id) ?? 0) + base));
    // missing for a role that may not see purchase prices
    const cost = typeof goods.cost === "number" ? goods.cost / base : product.cost;
    if (cost !== null && cost !== undefined && (full - discount) / base < cost) cheap.set(product.id, { ...product, cost });
  }
  if (atOther.size > 0) card.lines.push({ label: `${RATE_WORDS[other]} rate used`, value: `${[...atOther].join(", ")}: no ${input.price_kind} rate is saved` });
  // nothing on the bill has the chosen rate: then the bill is one of the other rate
  const kind = used.size === 1 && used.has(other) ? other : input.price_kind;
  card.warnings.push(...sets.warnings, ...warnTogether([...cheap.values()],
    (item) => `${item.name}: this price is below the purchase rate ${money(item.cost!, currency)} per ${item.base_unit}.`,
    (name, parts) => `${name}: this price is below the purchase rate for ${parts}.`));
  const discounted = lines.some((line) => line.discount > 0);
  card.table = {
    columns: [
      { label: "Product", number: false }, { label: "Quantity", number: true }, { label: "Rate", number: true },
      ...(discounted ? [{ label: "Discount", number: true }] : []), { label: "Amount", number: true },
    ],
    rows: billRows<Line & { name: string }, Cell>(lines.map((line) => ({ ...line, name: line.product.name })),
      (line) => [
        line.name, countText(line.qty, line.unit, line.base, line.product.base_unit, line.pieces), rateText(line.price, line.qty, line.unit, line.base, line.product.base_unit, line.rate, currency),
        ...(discounted ? [line.discount === 0 ? "—" : money(line.discount, currency)] : []), money(line.total, currency),
      ],
      (set) => [set.name, `${qty(set.qty)} set`, `${money(set.price, currency)} per set`, ...(discounted ? ["—"] : []), money(roundMoney(set.qty * set.price), currency)],
      (line, name) => [name, countText(line.qty, line.unit, line.base, line.product.base_unit, line.pieces), "", ...(discounted ? [""] : []), ""]),
    more: 0,
  };
  card.colours = billRows<Line & { name: string }, string | null>(lines.map((line) => ({ ...line, name: line.product.name })),
    (line) => [line.product.colour ?? null], () => [null], (line) => [line.product.colour ?? null]).map(([colour]) => colour!);
  card.lines.push({ label: "Rate", value: `${RATE_WORDS[kind]}` }, ...stockLines);
  shelf.parts = held;
  return { lines, shelf, leaving: [...leaving].map(([id, base]) => ({ product: found.get(id)!, base })), rates, kind };
}

export async function sale(input: SaleInput, desk: Desk, standalone = false): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  if (!isDay(input.date) || (input.due_on !== null && !isDay(input.due_on))) return NO_DAY;
  const who = await partyOf(desk, "customer", input);
  if (isProblem(who)) return who;
  const buyer = who.party;
  if (input.person_id !== null && buyer === null) return NO_PERSON;
  const card = emptyCard("Save this sale?", buyer?.name ?? null);
  card.warnings.push(...who.near);
  const ready = await priced(input, buyer, desk, card, true);
  if ("problem" in ready) return ready;
  const { lines, leaving, rates, shelf, kind } = ready;
  // null says "compared, no order fits"; the database compares once more when it saves
  let separate: string | null | undefined;
  if (standalone && buyer !== null && buyer.fresh === undefined) {
    separate = null;
    const match = await desk.shop.deliveryMatch(null, buyer.id, leaving.map(({ product, base }) => ({ id: product.id, base_qty: base })), input.date);
    if (match.stamp) {
      const what = match.order_no == null ? "An order" : `Order ${match.order_no}`;
      if (!input.separate) return problem("check_order", `${what} has these goods. Is this a separate sale?`,
        "Check the order first. For delivery use prepare_order_status only. For a separate purchase ask the person to explicitly say separate sale.");
      separate = match.stamp;
      card.warnings.push(`${what} has the same goods. This is a separate sale and will charge the customer again.`);
    }
  }
  // goods with another shop are not sold twice
  for (const { product, base } of leaving) {
    const away = awayProblem(product, base);
    if (away !== null) return away;
  }
  // the goods may be there and only the record behind, so this warns and does not stop
  const goods = leaving.map(({ product, base }) => ({ ...product, base }));
  card.warnings.push(
    ...warnTogether(goods.filter(({ base, stock }) => base > stock),
      ({ name, stock, base_unit, base }) => `${name}: ${qty(roundQty(base - Math.max(stock, 0)))} ${base_unit} short. Only ${qty(Math.max(stock, 0))} ${base_unit} are in stock. After this sale the stock is ${qty(roundQty(stock - base))} ${base_unit}.`,
      (name, parts) => `${name}: not enough in stock for ${parts}.`),
    ...warnTogether(goods.filter(({ base, stock, low_stock_at }) => base <= stock && low_stock_at !== null && stock - base <= low_stock_at),
      ({ name, stock, base_unit, base }) => `${name} will be low in stock: ${qty(stock - base)} ${base_unit} left.`,
      (name, parts) => `${name} will be low in stock: ${parts}.`),
    // goods of an open order are free to sell, but somebody waits for them
    ...(input.of_order === true ? [] : goods.filter((product) => product.base <= product.stock && product.base > freeOf(product, shelf.parts[product.id]) && (shelf.parts[product.id]?.held ?? 0) > 0)
      .map((product) => `${product.name}: ${qty(shelf.parts[product.id]!.held)} ${product.base_unit} are held for open orders (${heldText(shelf.parts[product.id]!, product.base_unit)}). After this sale ${qty(roundQty(product.base - freeOf(product, shelf.parts[product.id])))} ${product.base_unit} are missing for them.`)),
  );

  await warnElsewhere(leaving, desk, card);
  const subtotal = roundMoney(lines.reduce((sum, line) => sum + line.total, 0));
  const billDiscount = roundMoney(input.bill_discount ?? 0);
  if (billDiscount > subtotal) return problem("wrong_discount", "The discount is more than the whole bill.", "Ask for the discount again.");
  const total = roundMoney(subtotal - billDiscount);
  if (total > MAX_MONEY) return problem("wrong_quantity", "This bill is too large.", "Ask for the quantities and prices again.");
  const share = input.paid_percent ?? null;
  const paid = share !== null ? roundMoney((total * share) / 100) : input.paid === null ? total : roundMoney(input.paid);
  if (paid > total) {
    return problem("paid_too_much", `The bill is ${money(total, currency)}, but ${money(paid, currency)} was paid.`,
      buyer === null ? "Ask how much was really kept; change that was given back is not counted." : "Record the bill as fully paid, and the rest with prepare_customer_payment if the customer leaves it as an advance.");
  }
  if (buyer === null && paid < total) {
    return problem("needs_customer", `${money(total - paid, currency)} is not paid, but no customer name is written.`, "Ask for the customer's name.");
  }
  const method = paid === 0 ? null : (input.method ?? "cash");

  const shares = spread(billDiscount, lines.map((line) => line.total));
  if (buyer === null) card.lines.push({ label: "Customer", value: "Without a name" });
  if (buyer?.fresh !== undefined) card.lines.push(newPersonLine("customer", buyer.fresh));
  card.lines.push({ label: "Day", value: shortDay(input.date) });
  if (rates !== null) card.lines.push({ label: "Special prices", value: rates });
  if (billDiscount > 0) card.lines.push({ label: "Before discount", value: money(subtotal, currency) }, { label: "Discount on the bill", value: money(billDiscount, currency) });
  card.lines.push({ label: "Paid now", value: method === null ? money(0, currency) : `${money(paid, currency)} (${method})` });
  const after = buyer === null ? null : roundMoney(buyer.balance + total - paid);
  if (total > paid) card.lines.push({ label: "Still to pay", value: money(total - paid, currency) });
  if (buyer !== null && after !== null) {
    card.lines.push({ label: `Balance of ${buyer.name}`, value: moved(buyer.balance, after, currency) });
    if (input.due_on !== null && total > paid) card.lines.push({ label: "Promised to pay on", value: shortDay(input.due_on) });
    if (total > paid && buyer.credit_limit !== null && after > buyer.credit_limit) {
      card.warnings.push(`${buyer.name} will have to pay ${money(after, currency)}. The credit limit is ${money(buyer.credit_limit, currency)}.`);
    }
  }
  if (buyer !== null && buyer.fresh === undefined) {
    // written twice by mistake: named customers rarely buy for the same amount twice on one day
    const { rows } = await desk.shop.sales({ from: input.date, to: input.date, person: buyer.id, state: "all", limit: 50, offset: 0 });
    const twice = rows.find((row) => row.kind === "sale" && !row.cancelled && row.total === total);
    if (twice !== undefined) card.warnings.push(`Maybe saved before: sale ${twice.no} of ${shortDay(twice.day)} to ${buyer.name} has the same total.`);
  }
  const note = clean(input.note, 300);
  if (note !== null) card.lines.push({ label: "Note", value: note });
  card.total = { label: "Total", value: money(total, currency) };
  // for the owner and managers only: another role gets no cost from the database
  const costs = lines.map((line) => line.cost);
  const profit = desk.sees_profit !== true || costs.some((cost) => cost === undefined) ? undefined : costs.some((cost) => cost === null) ? null : roundMoney(total - costs.reduce<number>((all, cost) => all + cost!, 0));
  if (profit !== undefined) card.lines.push({ label: "Profit", value: profit === null ? "Not known, a purchase rate is missing" : money(profit, currency) });
  // the oldest is paid first, so an advance goes against this bill, and the bill itself shows the same
  if (after !== null && after < roundMoney(total - paid)) card.open = after > 0 ? money(after, currency) : null;

  return {
    payload: {
      ...partyPayload(buyer), balance: buyer?.balance ?? null, person_rev: buyer?.rev ?? null,
      date: input.date, price_kind: kind,
      ...(separate === undefined ? {} : { separate_from: separate }),
      items: lines.map((line, i) => ({
        id: line.product.id, name: line.product.name, stock: line.product.stock, rev: line.product.rev, qty: line.qty, unit: line.unit,
        base_qty: line.base, price: line.price, discount: line.discount, net: roundMoney(line.total - shares[i]!), ...(line.set === undefined ? {} : { set: line.set }), ...(line.take === undefined || line.take.length === 0 ? {} : { take: line.take }),
      })),
      subtotal, bill_discount: billDiscount, total, paid, method, due_on: total > paid ? input.due_on : null, note,
    },
    card, stock: card.lines.filter((line) => lines.some(({ product, take }) => take !== undefined && line.label.startsWith(`${product.name}, `) && / stock|^stock/.test(line.label.slice(product.name.length)))),
    facts: { customer: buyer?.name ?? null, price_kind: kind, total, paid, on_credit: roundMoney(total - paid), balance_after: after },
  };
}

/** The sale a return or cancellation is about, when it can still be changed. */
async function openSale(no: number, desk: Desk): Promise<Sale | Problem> {
  const found = await orNull(desk.shop.sale(no));
  if (found === null) return NO_SALE;
  if (found.kind === "return") return problem("is_return", `Number ${no} is a return of sale ${found.of_sale}.`, "Ask for the number of the sale itself.");
  if (found.cancelled) return problem("is_cancelled", `Sale ${no} was cancelled already.`, "Say so. Nothing more can be done with it.");
  return found;
}

export async function saleReturn(input: SaleReturnInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  if (!isDay(input.date)) return NO_DAY;
  const old = await openSale(input.sale_no, desk);
  if ("problem" in old) return old;
  if (input.refund === "credit" && old.person === null) {
    return problem("needs_money_back", "This sale has no customer, so it cannot be taken off a balance.", "Ask whether the money goes back in cash or by bank.");
  }
  const products = new Map((await desk.shop.products([...new Set(input.items.map((item) => item.product_id))])).map((item) => [item.id, item]));
  const taken = new Map<string, number>();
  const items: { item_id: string; qty: number; unit: string; base_qty: number; value: number }[] = [];
  const rows: Cell[][] = [];
  for (const item of input.items) {
    const lines = old.items.filter((line) => line.product_id === item.product_id);
    if (lines.length === 0) return problem("not_in_sale", `This product was not on sale ${old.no}.`, "Call get_sale and take a product of that sale, or ask for another bill number.");
    const { name } = lines[0]!;
    // the size a unit had on the bill counts, also when the product was changed since
    const same = lines.find((line) => unitKey(line.unit) === unitKey(item.unit));
    const product = products.get(item.product_id);
    const size = same !== undefined ? same.base_qty / same.qty : product === undefined ? undefined : findUnit(product, item.unit)?.contains;
    if (size === undefined) return problem("unknown_unit", `On this bill ${name} was sold by ${lines[0]!.unit}.`, "Ask how many of that unit came back.");
    let left = roundQty(item.qty * size);
    if (left <= 0) return problem("wrong_quantity", "This quantity is too small.", "Ask for the quantity again.");
    for (const line of lines) {
      const before = roundQty(line.returned_qty + (taken.get(line.id) ?? 0));
      const base = Math.min(left, roundQty(line.base_qty - before));
      if (base <= 0) continue;
      if (items.some((other) => other.item_id === line.id)) return problem("twice", `${name} is in the list twice.`, "Send every product once.");
      const rest = roundMoney(line.net - line.returned_value);
      // in proportion; the last piece takes the rest, exactly as the database does it
      const value = roundQty(before + base) === line.base_qty ? rest : Math.min(roundMoney((line.net * base) / line.base_qty), rest);
      taken.set(line.id, base);
      left = roundQty(left - base);
      const whole = roundQty(base / size);
      const [count, unit] = roundQty(whole * size) === base ? [whole, item.unit] : [base, product?.base_unit ?? line.unit];
      items.push({ item_id: line.id, qty: count, unit: squash(unit), base_qty: base, value });
      rows.push([name, `${qty(count)} ${squash(unit)}`, money(value, currency)]);
    }
    if (left > 0) {
      const open = lines.reduce((sum, line) => sum + line.base_qty - line.returned_qty, 0);
      return problem("too_much_back", `Only ${qty(open)} ${product?.base_unit ?? "piece"} of ${name} from sale ${old.no} can still come back.`, "Tell the person and ask for the right quantity or another bill.");
    }
  }
  const total = roundMoney(items.reduce((sum, item) => sum + item.value, 0));
  const card = emptyCard("Take these goods back?", old.person?.name ?? null);
  card.lines.push({ label: "From sale", value: String(old.no) });
  card.table = { columns: [{ label: "Product", number: false }, { label: "Comes back", number: true }, { label: "Value", number: true }], rows, more: 0 };
  card.lines.push({ label: "The customer gets", value: input.refund === "credit" ? "taken off the balance" : input.refund === "cash" ? "cash back" : `money back by ${input.refund}` });
  const after = old.person === null ? null : input.refund === "credit" ? roundMoney(old.person.balance - total) : old.person.balance;
  if (old.person !== null && after !== null) card.lines.push({ label: `Balance of ${old.person.name}`, value: moved(old.person.balance, after, currency) });
  if (input.refund !== "credit" && old.open > 0) card.warnings.push(`${money(old.open, currency)} of this sale is not paid yet. Maybe take it off the balance.`);
  const note = clean(input.note, 300);
  if (note !== null) card.lines.push({ label: "Note", value: note });
  card.total = { label: "Value", value: money(total, currency) };
  return {
    payload: { sale_no: old.no, date: input.date, refund: input.refund, note, total, items },
    card,
    facts: { of_sale: old.no, value: total, balance_after: after },
  };
}

export async function saleCancel(input: SaleCancelInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  const old = await openSale(input.sale_no, desk);
  if ("problem" in old) return old;
  if (old.returns.length > 0) {
    return problem("has_return", `Goods of sale ${old.no} came back already (${old.returns.join(", ")}), so it cannot be cancelled.`, "Offer a return of the rest with prepare_sale_return.");
  }
  const reason = clean(input.reason, 200);
  if (reason === null) return problem("missing_reason", "Write why you cancel.", "Ask why.");
  const card: Card = emptyCard("Cancel this sale?", old.person?.name ?? null);
  card.lines.push({ label: "Sale", value: String(old.no) }, { label: "Day", value: shortDay(old.day) }, { label: "Reason", value: reason });
  card.table = {
    columns: [{ label: "Back into stock", number: false }, { label: "Quantity", number: true }],
    rows: old.items.map((line) => [line.name, `${qty(line.qty)} ${line.unit}`]), more: 0,
  };
  const after = old.person === null ? null : roundMoney(old.person.balance - old.total + old.paid_now);
  if (old.person !== null && after !== null) card.lines.push({ label: `Balance of ${old.person.name}`, value: moved(old.person.balance, after, currency) });
  if (old.paid_now > 0) card.warnings.push(`${money(old.paid_now, currency)} was paid on this sale. It is saved as money back.`);
  if (old.order_no != null) card.warnings.push(`Order ${old.order_no} was delivered with this sale. It will be open again.`);
  card.total = { label: "Total of the sale", value: money(old.total, currency) };
  return { payload: { sale_no: old.no, reason, date: input.date }, card, facts: { sale_no: old.no, total: old.total, money_back: old.paid_now, balance_after: after, ...(old.order_no == null ? {} : { order_open_again: old.order_no }) } };
}

export async function customerPayment(input: CustomerPaymentInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  if (!isDay(input.date)) return NO_DAY;
  const payer = await customerOf(desk, input.person_id);
  if (payer === null) return NO_PERSON;
  const amount = roundMoney(input.amount);
  if (amount <= 0) return problem("wrong_amount", "This amount is too small.", "Ask how much was received.");
  const after = roundMoney(payer.balance - amount);
  const note = clean(input.note, 300);
  const card = emptyCard("Save this payment?", payer.name);
  card.lines.push(
    { label: "Received", value: `${money(amount, currency)} (${input.method})` }, { label: "Day", value: shortDay(input.date) },
    { label: "Balance", value: moved(payer.balance, after, currency) },
  );
  if (note !== null) card.lines.push({ label: "Note", value: note });
  if (after < 0) card.warnings.push(`This is ${money(Math.min(amount, -after), currency)} more than ${payer.name} has to pay. It stays as advance.`);
  return {
    payload: { person_id: payer.id, balance: payer.balance, amount, method: input.method, date: input.date, note },
    card,
    facts: { name: payer.name, amount, balance_before: payer.balance, balance_after: after },
  };
}
