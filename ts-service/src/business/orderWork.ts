import type { Short } from "./hints.js";
import { emptyCard, type Card, type Cell } from "./cards.js";
import type { AreaInput, OrderInput, OrderStatusInput, QuotationInput, RateListInput } from "./inputs.js";
import { problem, type Problem } from "./problems.js";
import { isDay, shortDay } from "./rules/dates.js";
import { MAX_MONEY, money, priceRange, qty, roundMoney, roundQty } from "./rules/money.js";
import { findUnit } from "./rules/units.js";
import { billRows } from "./rules/billRows.js";
import { bySize, manyName, warnTogether } from "./rules/variants.js";
import { countText } from "./rules/lineText.js";
import { clean, customerOf, NO_DAY, NO_PERSON, orNull, priced, sale, squash } from "./salesWork.js";
import type { Customer, RateItem, RateList } from "./store.js";
import { freeOf, heldText } from "./thaanWork.js";
import type { Desk, WorkedOut } from "./workOut.js";

/** The cards of orders, price offers, special prices and areas. */

const NO_ORDER = problem("not_found", "There is no order with this number.", "Ask for the number, or look for it with list_orders.");

/** What an order and an offer have in common: lines, prices, total. Neither touches stock or balance. */
async function offer(input: OrderInput | QuotationInput, buyer: Customer | null, forDay: string | null, forLabel: string, card: Card, desk: Desk): Promise<{ payload: Record<string, unknown>; total: number; short: Short[] } | Problem> {
  const { currency } = desk;
  if (!isDay(input.date) || (forDay !== null && !isDay(forDay))) return NO_DAY;
  if (forDay !== null && forDay < input.date) return problem("wrong_dates", `${shortDay(forDay)} is already over.`, "Ask which day is meant.");
  const ready = await priced(input, buyer, desk, card, false);
  if ("problem" in ready) return ready;
  const { lines, leaving, rates } = ready;
  const total = roundMoney(lines.reduce((sum, line) => sum + line.total, 0));
  if (total > MAX_MONEY) return problem("wrong_quantity", "This total is too large.", "Ask for the quantities and prices again.");
  const { parts } = ready.shelf;
  const short: Short[] = [];
  const missing = leaving.flatMap(({ product, base }) => {
    const free = freeOf(product, parts[product.id]);
    return base <= free ? [] : [{ ...product, part: parts[product.id], short: roundQty(base - Math.max(free, 0)) }];
  });
  short.push(...missing.map((product) => ({ id: product.id, name: product.name, qty: product.short, unit: product.base_unit })));
  card.warnings.push(...warnTogether(missing,
    ({ name, stock, base_unit, with_others, part, short: lack }) => `${name}: ${qty(lack)} ${base_unit} short. ${qty(Math.max(stock, 0))} ${base_unit} are in stock${with_others ? `, ${qty(with_others)} ${base_unit} of them are with another shop` : ""}${part !== undefined && part.held > 0 ? `, and ${qty(part.held)} ${base_unit} are held for other orders (${heldText(part, base_unit)})` : ""}.`,
    (name, parts) => `${name}: not enough in stock for ${parts}.`));
  if (buyer === null) card.lines.push({ label: "Customer", value: "Without a name" });
  if (forDay !== null) card.lines.push({ label: forLabel, value: shortDay(forDay) });
  if (rates !== null) card.lines.push({ label: "Special prices", value: rates });
  const note = clean(input.note, 300);
  if (note !== null) card.lines.push({ label: "Note", value: note });
  card.total = { label: "Total", value: money(total, currency) };
  return {
    payload: {
      person_id: buyer?.id ?? null, date: input.date, for_day: forDay, price_kind: input.price_kind, note, total,
      items: lines.map((line) => ({
        id: line.product.id, name: line.product.name, qty: line.qty, unit: line.unit, base_qty: line.base, price: line.price, discount: line.discount, net: line.total,
        ...(line.set === undefined ? {} : { set: line.set }),
      })),
    },
    total, short,
  };
}

export async function order(input: OrderInput, desk: Desk): Promise<WorkedOut | Problem> {
  const buyer = await customerOf(desk, input.person_id);
  if (buyer === null) return NO_PERSON;
  const card = emptyCard("Save this order?", buyer.name);
  const made = await offer(input, buyer, input.deliver_on, "Wanted on", card, desk);
  if ("problem" in made) return made;
  return { payload: made.payload, card, short: made.short, facts: { customer: buyer.name, price_kind: input.price_kind, total: made.total, wanted_on: input.deliver_on, not_enough_in_stock: made.short.map(({ name, qty: lack, unit }) => `${name}: ${qty(lack)} ${unit} short`), stock_and_balance: "do not change until you give the goods" } };
}

export async function quotation(input: QuotationInput, desk: Desk): Promise<WorkedOut | Problem> {
  const buyer = input.person_id === null ? null : await customerOf(desk, input.person_id);
  if (input.person_id !== null && buyer === null) return NO_PERSON;
  const card = emptyCard("Save this quotation?", buyer?.name ?? null);
  const made = await offer(input, buyer, input.valid_until, "Valid until", card, desk);
  if ("problem" in made) return made;
  return { payload: made.payload, card, facts: { customer: buyer?.name ?? null, total: made.total, valid_until: input.valid_until, not_enough_in_stock: made.short.map(({ name, qty: lack, unit }) => `${name}: ${qty(lack)} ${unit} short`) } };
}

/** Delivered is a sale with the prices of the order; cancelled only closes it. */
export async function orderStatus(input: OrderStatusInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  const old = await orNull(desk.shop.order("order", input.order_no));
  if (old === null || old.person === null) return NO_ORDER;
  if (old.state === "delivered") return problem("is_closed", `Order ${old.no} was delivered already. It is sale ${old.sale_no}.`, "Say so. A mistake in it is corrected on that sale.");
  if (old.state === "cancelled") return problem("is_closed", `Order ${old.no} was cancelled already.`, "Say so. Offer to take a new order.");
  if (input.status === "cancelled") {
    const card = emptyCard("Cancel this order?", old.person.name);
    card.lines.push({ label: "Order", value: String(old.no) }, { label: "Taken on", value: shortDay(old.day) });
    if (old.for_day !== null) card.lines.push({ label: "Wanted on", value: shortDay(old.for_day) });
    const units = new Map((await desk.shop.products([...new Set(old.items.map((line) => line.product_id))])).map((item) => [item.id, item.base_unit]));
    const lineCount = (line: (typeof old.items)[number]) => countText(line.qty, line.unit, line.base_qty, units.get(line.product_id) ?? line.unit);
    card.table = {
      columns: [{ label: "Product", number: false }, { label: "Quantity", number: true }, { label: "Amount", number: true }],
      rows: billRows(old.items, (line) => [line.name, lineCount(line), money(line.net, currency)],
        (set) => [set.name, `${qty(set.qty)} set`, money(set.qty * set.price, currency)], (line, name) => [name, lineCount(line), ""]), more: 0,
    };
    card.total = { label: "Total", value: money(old.total, currency) };
    return { payload: { order_no: old.no, status: "cancelled", sale: null }, card, facts: { order_no: old.no, customer: old.person.name, total: old.total, status: "cancelled" } };
  }
  const products = new Map((await desk.shop.products([...new Set(old.items.map((line) => line.product_id))])).map((item) => [item.id, item]));
  for (const line of old.items) {
    const product = products.get(line.product_id);
    if (product === undefined) return problem("not_found", `${line.name} is no longer in the shop.`, "Say so. The order can be cancelled and written again without it.");
    const unit = findUnit(product, line.unit);
    if (unit === null || roundQty(line.qty * unit.contains) !== line.base_qty) {
      return problem("unit_changed", `The unit ${line.unit} of ${line.name} was changed after this order.`, "Say so. The order has to be cancelled and written again.");
    }
  }
  const made = await sale({
    person_id: old.person.id, price_kind: old.price_kind, bill_discount: null, paid: input.paid, paid_percent: input.paid_percent ?? null, method: input.method, due_on: null, date: input.date, note: old.note, of_order: true,
    items: old.items.map(({ product_id, qty: count, unit, price, discount, net, set }) => ({ product_id, qty: count, unit, price, discount, fixed: true, stock: input.stock?.find((one) => one.product_id === product_id) ?? null, ...(set === undefined ? {} : { as_set: { ...set, total: net } }) })),
  }, desk);
  if ("problem" in made) return made;
  const card: Card = { ...made.card, title: "Deliver this order?", lines: [{ label: "Order", value: String(old.no) }, ...made.card.lines] };
  return { payload: { order_no: old.no, status: "delivered", sale: made.payload }, card, facts: { order_no: old.no, becomes: "a sale, when you press Allow", ...made.facts } };
}

const few = (names: readonly string[]) => (names.length <= 4 ? names.join(", ") : `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`);

export async function rateList(input: RateListInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  const asked = squash(input.name).slice(0, 60);
  if (asked === "") return problem("missing_name", "A price list needs a name.", "Ask for the name, or take the name of the customer.");
  const { rows } = await desk.shop.rateLists();
  const same = rows.find((row) => row.name.toLowerCase() === asked.toLowerCase());
  const id = input.list_id ?? (input.full ? null : same?.id ?? null);
  const old: RateList | null = id === null ? null : await orNull(desk.shop.rateList(id));
  if (id !== null && old === null) return problem("not_found", "This price list is not there.", "Read the price lists again.");
  // the chat finds a list by its name, only the page renames it
  const name = input.full ? asked : (old?.name ?? asked);
  if (old !== null && input.rev !== null && input.rev !== old.rev) return problem("changed", `The price list ${old.name} was changed.`, "Open it again.");
  if (same !== undefined && same.id !== old?.id) return problem("name_taken", `A price list with the name "${same.name}" is already there.`, "Take another name.");

  if (input.remove) {
    if (old === null) return problem("not_found", "This price list is not there.", "Read the price lists again.");
    const card = emptyCard("Remove this price list?", old.name);
    card.lines.push({ label: "Prices in it", value: qty(old.items.length) });
    if (old.people.length > 0) card.lines.push({ label: "Get normal prices again", value: few(old.people.map((row) => row.name)) });
    return { payload: { id: old.id, rev: old.rev, name: old.name, person_ids: [], items: [], gone: true }, card, facts: { name: old.name } };
  }

  const known = new Map(old?.people.map((row) => [row.id, row.name]));
  const fresh = [...new Set(input.person_ids)].filter((person) => !known.has(person));
  const found = await Promise.all(fresh.map((person) => customerOf(desk, person)));
  if (found.some((person) => person === null)) return NO_PERSON;
  const added = found as Customer[];
  const people = new Map(input.full ? [...known].filter(([person]) => input.person_ids.includes(person)) : known);
  const left = [...known].filter(([person]) => !people.has(person)).map(([, person]) => person);
  for (const person of added) people.set(person.id, person.name);

  const products = new Map((await desk.shop.products([...new Set(input.items.map((item) => item.product_id))])).map((item) => [item.id, item]));
  const before = new Map(old?.items.map((item) => [item.product_id, item]));
  const items = new Map<string, Omit<RateItem, "product_id">>(input.full ? [] : before);
  for (const { product_id, price } of input.items) {
    const product = products.get(product_id);
    if (product === undefined) return problem("not_found", "This product is not in the shop.", "Call find_product and use a product_id from its answer.");
    items.set(product_id, { ...product, price: roundMoney(price) });
  }
  if (items.size === 0) return problem("no_prices", "A price list needs at least one price.", "Ask for the product and its price.");

  const card = emptyCard(old === null ? "Save these special prices?" : "Change these special prices?", old?.name ?? name);
  if (old !== null && old.name !== name) card.lines.push({ label: "Name", value: { from: old.name, to: name } });
  const show = (value: number | null) => (value === null ? "—" : money(value, currency));
  type Changed = Omit<RateItem, "product_id"> & { was: number | undefined; now: number | null };
  const changes: Changed[] = [];
  for (const [product, item] of items) {
    const was = before.get(product)?.price;
    if (was !== item.price) changes.push({ ...item, was, now: item.price });
  }
  const normal = (item: Changed) => Math.max(item.retail ?? 0, item.wholesale ?? 0);
  card.warnings.push(
    ...warnTogether(changes.filter((item) => typeof item.cost === "number" && item.price < item.cost), (item) => `${item.name}: ${show(item.price)} is below the purchase rate ${show(item.cost!)}.`,
      (style, parts) => `${style}: this price is below the purchase rate for ${parts}.`),
    ...warnTogether(changes.filter((item) => normal(item) > 0 && item.price > normal(item)), (item) => `${item.name}: ${show(item.price)} is above the normal price ${show(normal(item))}.`,
      (style, parts) => `${style}: this price is above the normal price for ${parts}.`),
  );
  for (const [product, item] of before) if (!items.has(product)) changes.push({ ...item, was: item.price, now: null });
  // sizes and colours that get the same price are one row
  const changed: Cell[][] = bySize(changes, (item) => `${item.was} ${item.now}`).map((rows) => {
    const [item] = rows as [Changed];
    return [rows.length === 1 ? `${item.name} (${item.base_unit})` : manyName(rows),
      priceRange(rows.map((row) => row.retail), currency), priceRange(rows.map((row) => row.wholesale), currency),
      item.was === undefined ? show(item.now) : { from: show(item.was), to: show(item.now) }];
  });
  if (old !== null && old.name === name && changed.length === 0 && added.length === 0 && left.length === 0) {
    return problem("no_change", `Nothing changes for ${old.name}.`, "Tell the person that it is already like this.");
  }
  if (old === null) card.lines.push({ label: "For", value: people.size === 0 ? "nobody yet" : few([...people.values()]) });
  else {
    if (added.length > 0) card.lines.push({ label: "Now also for", value: few(added.map((person) => person.name)) });
    if (left.length > 0) card.lines.push({ label: "No longer for", value: few(left) });
    const kept = [...items].filter(([product, item]) => before.get(product)?.price === item.price).length;
    if (kept > 0) card.lines.push({ label: "Prices that stay", value: qty(kept) });
    if (!input.full && added.length < people.size) card.lines.push({ label: "This list is for", value: few([...people.values()]) });
  }
  for (const person of added) {
    if (person.rate_list) card.warnings.push(`${person.name} has the prices of ${person.rate_list.name} now. Those stop. Only this list is used.`);
  }
  if (old !== null && !input.full) {
    // a list is shared: what this card also does for people and prices that nobody named
    const others = [...known].filter(([person]) => !input.person_ids.includes(person)).map(([, person]) => person);
    if (changes.length > 0 && others.length > 0) card.warnings.push(`This list is shared. The new price is also for ${few(others)}.`);
    const stay = [...items].filter(([product, item]) => before.get(product)?.price === item.price).map(([, item]) => `${item.name} ${show(item.price)}`);
    if (added.length > 0 && stay.length > 0) card.warnings.push(`${few(added.map((person) => person.name))} will also get the other prices of this list: ${few(stay)}.`);
  }
  if (changed.length > 0) {
    card.table = {
      columns: [{ label: "Product", number: false }, { label: "Retail", number: true }, { label: "Wholesale", number: true }, { label: "Special", number: true }],
      rows: changed.slice(0, 20), more: Math.max(0, changed.length - 20),
    };
  }
  return {
    payload: {
      id: old?.id ?? null, rev: old?.rev ?? null, name, person_ids: [...people.keys()], gone: false,
      items: [...items].map(([product, item]) => ({ id: product, price: item.price })),
    },
    card,
    facts: { name, new: old === null, customers: [...people.values()].slice(0, 20), prices: items.size },
  };
}

export async function area(input: AreaInput, desk: Desk): Promise<WorkedOut | Problem> {
  const name = squash(input.name).slice(0, 60);
  if (name === "") return problem("missing_name", "An area needs a name.", "Ask for the name.");
  const { rows, members } = await desk.shop.areas();
  const at = (wanted: string) => rows.find((row) => row.name.toLowerCase() === wanted.toLowerCase());
  const old = input.from === null ? undefined : at(input.from);
  if (input.from !== null && old === undefined) return problem("not_found", "This area is not there.", "Load the areas again.");
  const there = at(name);
  if (old === undefined && there !== undefined) return problem("name_taken", `The area "${there.name}" is already there.`, "Change that one.");
  const seller = input.seller_id === null ? null : members.find((member) => member.user_id === input.seller_id);
  if (seller === undefined) return problem("not_found", "This person is not in the team.", "Load the areas again.");
  const card = emptyCard("Save this area?", name);
  if (old !== undefined && old.name !== name) card.lines.push({ label: "Name", value: { from: old.name, to: name } }, { label: "Customers", value: qty(old.customers) });
  card.lines.push({ label: "Who takes care of it", value: seller?.name ?? "—" });
  return { payload: { from: old?.name ?? null, name, seller_id: seller?.user_id ?? null }, card, facts: { name } };
}
