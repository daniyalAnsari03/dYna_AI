import { emptyCard, type Card, type Cell } from "./cards.js";
import type { PurchaseCancelInput, PurchaseInput, PurchaseReturnInput, SupplierInput, SupplierPaymentInput } from "./inputs.js";
import { isProblem, problem, type Problem } from "./problems.js";
import { isDay, shortDay } from "./rules/dates.js";
import { MAX_MONEY, MAX_QTY, money, qty, roundCost, roundMoney, roundQty } from "./rules/money.js";
import { isTotal, rateOf, TOTAL, valueOf } from "./rules/per.js";
import { findUnit, unitKey, unitNames } from "./rules/units.js";
import { goesOut, isThaan, rollsOf, sizesText, thaansIn, thaanUnit, type Take } from "./thaanWork.js";
import { countText, rateText } from "./rules/lineText.js";
import { clean, moved, newPersonLine, NO_DAY, orNull, partyOf, partyPayload, phoneWarning, spread, squash } from "./salesWork.js";
import { stylePrices } from "./styleWork.js";
import { MAX_COLOURS, MAX_SIZES, partText, sameWord, tidyColour, tidySize, variantName } from "./rules/variants.js";
import { weOwe, type Customer, type Product, type Purchase, type Style } from "./store.js";
import type { Desk, Extra, WorkedOut } from "./workOut.js";

/** The cards of supplier bills, returns to suppliers, suppliers and payments to them. */

const NO_SUPPLIER = problem("not_found", "This supplier is not in the shop.", "Call find_person with kind supplier and use a person_id from its answer. A supplier who is new goes on the card of the bill itself: person_id null and the name in new_name.");
const NO_PURCHASE = problem("not_found", "There is no purchase with this number.", "Our own number is meant, not the bill number of the supplier. Look for it with list_purchases.");
/** From this change on a purchase rate is worth a sentence. */
const JUMP = 0.1;

async function supplierOf(desk: Desk, id: string): Promise<Customer | null> {
  const person = await orNull(desk.shop.person(id));
  return person?.kind === "supplier" ? person : null;
}
const sum = (numbers: readonly number[]) => roundMoney(numbers.reduce((all, one) => all + one, 0));

export async function supplier(input: SupplierInput, desk: Desk, extra: Extra): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  const old = input.person_id === null ? null : await supplierOf(desk, input.person_id);
  if (input.person_id !== null && old === null) return NO_SUPPLIER;
  if (old !== null && extra.rev !== undefined && extra.rev !== old.rev) {
    return problem("changed", "Somebody changed this supplier. Open it again.", "Look the supplier up again.");
  }
  if (!isDay(input.date)) return NO_DAY;
  const name = squash(input.name).slice(0, 80);
  if (name === "") return problem("missing_name", "A supplier needs a name.", "Ask for the name.");
  if (old !== null && input.opening_balance !== null) {
    return problem("no_opening", "Old money is only for a new supplier.", "Use prepare_supplier_payment for money that was paid.");
  }
  const phone = clean(input.phone, 30) ?? (extra.full === true ? null : (old?.phone ?? null));
  const opening = input.opening_balance === null ? 0 : roundMoney(input.opening_balance);
  const card = emptyCard(old === null ? "Save this supplier?" : "Save these changes?", old?.name ?? name);
  if (old === null) {
    if (phone !== null) card.lines.push({ label: "Phone", value: phone });
    if (opening !== 0) card.lines.push({ label: "Old money we have to pay", value: money(opening, currency) });
    const { rows: near } = await desk.shop.findPeople("supplier", name, 3);
    for (const other of near) if (other.match >= 0.8) card.warnings.push(`A supplier with a similar name is already there: ${[other.name, other.phone].filter((part) => part !== null).join(", ")}.`);
  } else {
    if (old.name !== name) card.lines.push({ label: "Name", value: { from: old.name, to: name } });
    if (old.phone !== phone) card.lines.push({ label: "Phone", value: { from: old.phone ?? "—", to: phone ?? "—" } });
    if (card.lines.length === 0) return problem("no_change", `Nothing changes for ${old.name}.`, "Tell the person that it is already like this.");
  }
  if (phone !== (old?.phone ?? null)) card.warnings.push(...phoneWarning(phone));
  return {
    payload: { id: old?.id ?? null, rev: old?.rev ?? null, name, phone, opening_balance: opening, date: input.date },
    card,
    facts: { name, new: old === null },
  };
}

type New = {
  base_unit: string; category: string | null; retail: number | null; wholesale: number | null;
  /** the key of its style in the payload, for a new size or colour */
  style?: string; size?: string | null; colour?: string | null; units?: Product["units"]; low_stock_at?: number | null;
};
/** A product in sizes and colours that is new, or gets new ones with this bill. */
type Grown = { key: string; old: Style | null; name: string; category: string | null; sizes: string[]; colours: string[] };
type Line = {
  /** the same for all lines of one product */
  key: string; product: Product | null; fresh: New | null; name: string; qty: number; unit: string; base: number; base_unit: string;
  price: number; discount: number; net: number; expiry: string | null;
  /** how long each thaan is; null when only the quantity was said */
  thaans: number[] | null;
};
const priceOf = (value: number | null) => (value === null ? null : roundMoney(value));

type Item = PurchaseInput["items"][number];
/** size and colour of a new line, both in one spelling; null for an ordinary product */
type Part = { size: string | null; colour: string | null };

/**
 * Lines that name a size or a colour. A size and colour that is there becomes
 * its product; a new one joins its style, or makes a new style with this bill.
 */
async function partsOf(items: readonly Item[], desk: Desk): Promise<{ items: Item[]; parts: Map<Item, { grown: Grown; part: Part }>; grown: Map<string, Grown> } | Problem> {
  const parts = new Map<Item, { grown: Grown; part: Part }>();
  const grown = new Map<string, Grown>();
  const said = (item: Item) => item.new_product !== null && ((item.new_product.size ?? null) !== null || (item.new_product.colour ?? null) !== null);
  if (!items.some(said)) return { items: [...items], parts, grown };
  const words = await desk.shop.styleWords();
  const done: Item[] = [];
  for (const item of items) {
    if (!said(item)) {
      done.push(item);
      continue;
    }
    const { name: typed, category, size: rawSize, colour: rawColour } = item.new_product!;
    const name = squash(typed).slice(0, 80);
    if (name === "") return problem("missing_name", "A new product needs a name.", "Ask for the missing one.");
    const key = name.toLowerCase();
    let one = grown.get(key);
    if (one === undefined) {
      const row = (await desk.shop.findProducts(name, 5)).rows.find((other) => sameWord(other.style ?? null, name));
      const old = row?.style_id === undefined ? null : ((await desk.shop.styles([row.style_id]))[0] ?? null);
      one = { key, old, name: old?.name ?? name, category: old?.category ?? clean(category, 60), sizes: [...(old?.sizes ?? [])], colours: [...(old?.colours ?? [])] };
      grown.set(key, one);
    }
    const word = (raw: string | null | undefined, tidy: (word: string, used: readonly string[]) => string, mine: readonly string[], used: readonly string[]) => {
      const clear = clean(raw ?? null, 40);
      return clear === null ? null : tidy(clear, [...mine, ...used]) || null;
    };
    const part: Part = { size: word(rawSize, tidySize, one.sizes, words.sizes), colour: word(rawColour, tidyColour, one.colours, words.colours) };
    const first = [...parts.values()].find((other) => other.grown === one)?.part;
    const needs = (what: "size" | "colour", list: readonly string[]) => (one.old !== null ? list.length > 0 : first !== undefined ? first[what] !== null : part[what] !== null);
    for (const [what, list] of [["size", one.sizes], ["colour", one.colours]] as const) {
      if (needs(what, list) === (part[what] !== null)) continue;
      return part[what] === null
        ? problem("missing_part", `Which ${what} of ${one.name} is it?`, `${one.name} comes in ${list.join(", ") || `different ${what}s`}. Ask for the ${what} of this line; never guess it.`)
        : problem("wrong_part", `${one.name} has no ${what}s.`, `Send every line of it without a ${what}, or ask.`);
    }
    if ((part.size?.length ?? 0) > 12 || (part.colour?.length ?? 0) > 24) return problem("long_word", "A size can have 12 letters, a colour 24.", "Ask for a shorter word.");
    const there = one.old?.rows.find((row) => sameWord(row.size ?? null, part.size) && sameWord(row.colour ?? null, part.colour));
    if (there !== undefined) {
      done.push({ ...item, product_id: there.id, new_product: null });
      continue;
    }
    if (part.size !== null && !one.sizes.some((size) => sameWord(size, part.size))) one.sizes.push(part.size);
    if (part.colour !== null && !one.colours.some((colour) => sameWord(colour, part.colour))) one.colours.push(part.colour);
    if (one.sizes.length > MAX_SIZES || one.colours.length > MAX_COLOURS) return problem("too_many", `One product can have ${MAX_SIZES} sizes and ${MAX_COLOURS} colours.`, "Make two products of it.");
    parts.set(item, { grown: one, part });
    done.push(item);
  }
  // a style that only got lines that were there already does not change
  for (const [key, one] of grown) if (![...parts.values()].some((other) => other.grown === one)) grown.delete(key);
  return { items: done, parts, grown };
}

/** A new size or colour takes unit, bigger units and prices from the product it joins. */
function freshPart(item: Item, { grown, part }: { grown: Grown; part: Part }): Pick<Line, "key" | "product" | "fresh" | "name" | "unit" | "base" | "base_unit"> | Problem {
  const name = variantName(grown.name, part);
  const sample = grown.old?.rows[0];
  const base_unit = sample?.base_unit ?? unitKey(squash(item.unit).slice(0, 30));
  const kept = { name, base_unit, units: sample?.units ?? [] };
  const unit = findUnit(kept, item.unit);
  if (unit === null || base_unit === "") return problem("unknown_unit", `${name} is kept in ${unitNames(kept).join(", ")}.`, "Ask how many of a known unit it holds.");
  const old = grown.old === null ? null : stylePrices(grown.old);
  const own = old?.size_prices.find((row) => sameWord(row.size, part.size));
  const { retail, wholesale } = item.new_product!;
  return {
    key: name.toLowerCase(), product: null, name, unit: unit.name, base: roundQty(roundQty(item.qty) * unit.contains), base_unit,
    fresh: {
      base_unit, category: grown.category, retail: priceOf(retail) ?? own?.retail ?? old?.retail ?? null, wholesale: priceOf(wholesale) ?? own?.wholesale ?? old?.wholesale ?? null,
      style: grown.key, ...part, units: kept.units, low_stock_at: sample?.low_stock_at ?? null,
    },
  };
}

/**
 * The thaans as they were said become one length for each thaan, and goods that were counted in thaans become gaz when
 * the product does not know this length. The price stays what was said: "50,000 a thaan" is counted for the thaans.
 */
function unrolled(item: Item, units: Product["units"] | null, base_unit: string | null, name: string): Item | Problem {
  const rolls = item.rolls ?? [];
  if (rolls.length === 0) return item;
  const counted = isThaan(item.unit);
  const per = item.cost_per ?? null;
  const known = { base_unit: base_unit ?? (!counted ? unitKey(squash(item.unit)) : per !== null && !isThaan(per) && !isTotal(per) ? unitKey(per) : "gaz"), units: units ?? [] };
  const unit = counted ? null : findUnit(known, item.unit);
  // the line itself says what is wrong with the unit
  if (!counted && unit === null) return item;
  const factor = unit?.contains ?? 1;
  const thaans = rollsOf(name, rolls, { total: counted ? null : roundQty(item.qty * factor), many: counted ? item.qty : null, factor, units: known, loose: item.loose === true });
  if (isProblem(thaans)) return thaans;
  const own = thaanUnit(known);
  if (counted && own !== null && thaans.every((one) => one === own.contains)) return { ...item, rolls: null };
  const byThaan = per === null ? counted : isThaan(per);
  const all = roundQty(thaans.reduce((sum, one) => sum + one, 0));
  return {
    ...item, rolls: null, thaans, ...(counted ? { qty: all, unit: known.base_unit } : {}),
    ...(byThaan && (counted || all === roundQty(item.qty * factor)) ? { cost: roundMoney(item.cost * thaans.length), cost_per: TOTAL } : {}),
  };
}

/** A line of the bill, matched to its product and unit. */
function lineOf(item: Item, found: ReadonlyMap<string, Product>, before: readonly Line[], style?: { grown: Grown; part: Part }, thaan: number | null = null): Line | Problem {
  const own = thaan === null ? undefined : [{ name: "thaan", contains: thaan }];
  if ((item.product_id === null) === (item.new_product === null)) {
    return problem("wrong_product", "Every line needs either a product of the shop or a new one.", "Set exactly one of product_id and new_product.");
  }
  const said = squash(item.unit).slice(0, 30);
  const count = roundQty(item.qty);
  let line: Pick<Line, "key" | "product" | "fresh" | "name" | "unit" | "base" | "base_unit">;
  if (item.new_product === null) {
    const product = found.get(item.product_id!);
    if (product === undefined) return problem("not_found", "This product is not in the shop.", "Call find_product and use a product_id from its answer, or send the line as new_product.");
    const unit = findUnit(product, item.unit);
    if (unit === null) {
      return problem("unknown_unit", `${product.name} is kept in ${unitNames(product).join(", ")}; "${said}" is not one of its units.`,
        "Ask how many of a known unit it holds. The unit has to be added to the product first, with prepare_product.");
    }
    line = { key: product.id, product, fresh: null, name: product.name, unit: unit.name, base: roundQty(count * unit.contains), base_unit: product.base_unit };
  } else if (style !== undefined) {
    const made = freshPart(item, style);
    if ("problem" in made) return made;
    const other = before.find((one) => one.product === null && one.key === made.key);
    if (other !== undefined && other.base_unit !== made.base_unit) return problem("unknown_unit", `${made.name} is on the bill in two units.`, "Send both lines in the smaller unit.");
    line = own === undefined || made.fresh!.units!.length > 0 ? made : { ...made, fresh: { ...made.fresh!, units: own } };
  } else {
    const name = squash(item.new_product.name).slice(0, 120);
    const unit = unitKey(said);
    if (name === "" || unit === "") return problem("missing_name", "A new product needs a name and a unit.", "Ask for the missing one.");
    const key = name.toLowerCase();
    const other = before.find((one) => one.product === null && one.key === key);
    if (other !== undefined && other.unit !== unit) {
      return problem("unknown_unit", `${name} is on the bill in two units.`, "Ask how many of the smaller unit the bigger one holds, and send both lines in the smaller unit.");
    }
    const { category, retail, wholesale } = item.new_product;
    line = {
      key, product: null, name, unit, base: count, base_unit: unit,
      fresh: { base_unit: unit, category: clean(category, 60), retail: priceOf(retail), wholesale: priceOf(wholesale), ...(own === undefined ? {} : { units: own }) },
    };
  }
  if (count <= 0 || line.base <= 0 || line.base > MAX_QTY) return problem("wrong_quantity", "This quantity is too small or too large.", "Ask for the quantity again.");
  // "2 thaan at 350 a gaz", or one amount for the whole line
  const value = item.cost_per === null || item.cost_per === undefined ? null
    : valueOf(item.cost, item.cost_per, line.base, line.product ?? { base_unit: line.base_unit, units: line.fresh?.units ?? [] });
  if (value === null && item.cost_per !== null && item.cost_per !== undefined) return problem("unknown_unit", `${line.name} is not kept in ${squash(item.cost_per).slice(0, 30)}.`, "Ask what the price is for.");
  const { price, rounding } = value === null ? { price: roundMoney(item.cost), rounding: 0 } : rateOf(value, count);
  const full = roundMoney(count * price);
  const discount = roundMoney((item.discount ?? 0) + rounding);
  if (discount > full) return problem("wrong_discount", `The discount on ${line.name} is more than its price.`, "Read this line of the bill again, or ask.");
  if (item.expiry !== null && !isDay(item.expiry)) {
    return problem("wrong_dates", `The expiry date of ${line.name} does not exist.`, "Read it again, or send null and say that it could not be read.");
  }
  const units = { base_unit: line.base_unit, units: line.product?.units ?? line.fresh?.units ?? [] };
  const thaans = thaansIn(count, findUnit(units, line.unit) ?? { name: line.unit, contains: 1 }, line.base, item.thaans);
  if (isProblem(thaans)) return thaans;
  return { ...line, qty: count, price, discount, net: roundMoney(full - discount), expiry: item.expiry, thaans: line.unit === line.base_unit && !item.thaans?.length ? null : thaans };
}

export async function purchase(input: PurchaseInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  if (!isDay(input.date)) return NO_DAY;
  const who = await partyOf(desk, "supplier", input);
  if (isProblem(who)) return who;
  const seller = who.party;
  if (seller === null) return NO_SUPPLIER;
  const read = await partsOf(input.items, desk);
  if ("problem" in read) return read;
  const { parts, grown } = read;
  const ids = [...new Set(read.items.flatMap((item) => item.product_id ?? []))];
  const found = new Map((ids.length === 0 ? [] : await desk.shop.products(ids)).map((item) => [item.id, item]));
  const lines: Line[] = [];
  const items = new Map<Item, Item>();
  /** the lengths of the thaans of each new product: one length for all of them is its thaan from now on */
  const lengths = new Map<string, Set<number>>();
  const nameOf = (item: Item) => parts.get(item)?.grown.key ?? squash(item.new_product?.name ?? "").toLowerCase();
  for (const item of read.items) {
    const sample = item.product_id === null ? parts.get(item)?.grown.old?.rows[0] : found.get(item.product_id);
    const ready = unrolled(item, sample?.units ?? null, sample?.base_unit ?? null, sample?.name ?? squash(item.new_product?.name ?? ""));
    if (isProblem(ready)) return ready;
    items.set(item, ready);
    if (item.new_product !== null && item.rolls?.length) for (const one of ready.thaans ?? []) lengths.set(nameOf(item), (lengths.get(nameOf(item)) ?? new Set()).add(one));
  }
  for (const item of read.items) {
    const all = lengths.get(nameOf(item));
    const line = lineOf(items.get(item)!, found, lines, parts.get(item), item.new_product !== null && all?.size === 1 && !isThaan(items.get(item)!.unit) ? [...all][0]! : null);
    if ("problem" in line) return line;
    lines.push(line);
  }
  const fresh = [...new Map(lines.filter((line) => line.product === null).map((line) => [line.key, line])).values()];
  if (fresh.length > 0) {
    const taken = new Set((await desk.shop.takenNames([...fresh.map((line) => line.name), ...[...grown.values()].flatMap((one) => (one.old === null ? [one.name] : []))])).map((name) => name.toLowerCase()));
    const there = fresh.find((line) => taken.has(line.key)) ?? [...grown.values()].find((one) => one.old === null && taken.has(one.key));
    if (there !== undefined) return problem("name_taken", `${there.name} is already in the shop.`, "Call find_product and send this line with its product_id.");
  }

  const subtotal = sum(lines.map((line) => line.net));
  const extraCost = roundMoney(input.extra_cost ?? 0);
  const tax = roundMoney(input.tax ?? 0);
  const total = roundMoney(subtotal + extraCost + tax);
  if (total > MAX_MONEY) return problem("wrong_quantity", "This bill is too large.", "Ask for the quantities and prices again.");
  if (subtotal === 0 && total > 0) {
    return problem("no_value", "These goods are free, so tax or delivery cannot be added.", "Read the prices again, or ask.");
  }
  const paid = input.paid === null ? total : roundMoney(input.paid);
  if (paid > total) {
    return problem("paid_too_much", `The bill is ${money(total, currency)}, but ${money(paid, currency)} was paid.`, "Enter the bill as fully paid, and the rest with prepare_supplier_payment.");
  }
  const method = paid === 0 ? null : (input.method ?? "cash");

  // tax and delivery belong to the purchase rate of the goods
  const taxes = spread(tax, lines.map((line) => line.net));
  const values = lines.map((line, i) => roundMoney(line.net + taxes[i]!));
  const landed = spread(extraCost, values).map((share, i) => roundMoney(values[i]! + share));
  const costs = lines.map((line, i) => {
    const same = lines.flatMap((other, n) => (other.key === line.key ? [n] : []));
    // "12 plus 1 free": thirteen pieces for the price of twelve
    const shared = same.some((n) => lines[n]!.net === 0) ? same : [i];
    return roundCost(sum(shared.map((n) => landed[n]!)) / shared.reduce((all, n) => all + lines[n]!.base, 0));
  });

  const card = emptyCard("Save this supplier bill?", seller.name);
  card.warnings.push(...who.near);
  if (seller.fresh !== undefined) card.lines.push(newPersonLine("supplier", seller.fresh));
  const [discounted, expiring] = [lines.some((line) => line.discount > 0), lines.some((line) => line.expiry !== null)];
  card.table = {
    columns: [
      { label: "Product", number: false }, { label: "Quantity", number: true }, { label: "Purchase rate", number: true },
      ...(discounted ? [{ label: "Discount", number: true }] : []), ...(expiring ? [{ label: "Expires", number: false }] : []), { label: "Amount", number: true },
    ],
    rows: lines.map((line) => [
      line.product === null ? `${line.name} (new)` : line.name, countText(line.qty, line.unit, line.base, line.base_unit), rateText(line.price, line.qty, line.unit, line.base, line.base_unit, "said", currency),
      ...(discounted ? [line.discount === 0 ? "—" : money(line.discount, currency)] : []),
      ...(expiring ? [line.expiry === null ? "—" : shortDay(line.expiry)] : []), money(line.net, currency),
    ]),
    more: 0,
  };
  card.colours = lines.map((line) => line.product?.colour ?? line.fresh?.colour ?? null);
  const billNo = clean(input.bill_no, 40);
  if (billNo !== null) card.lines.push({ label: "Bill number", value: billNo });
  card.lines.push({ label: "Day", value: shortDay(input.date) });
  for (const line of lines) if (line.thaans !== null) card.lines.push({ label: `Thaans of ${line.name}`, value: sizesText(line.thaans, line.base_unit) });
  const told_rates = new Set<string>();
  for (const line of lines) {
    const name = line.fresh?.style === undefined ? line.name : grown.get(line.fresh.style)!.name;
    const { retail = null, wholesale = null } = line.fresh ?? {};
    const rates = `${retail === null ? "—" : money(retail, currency)} / ${wholesale === null ? "—" : money(wholesale, currency)}`;
    if ((retail === null && wholesale === null) || told_rates.has(`${name} ${rates}`)) continue;
    told_rates.add(`${name} ${rates}`);
    card.lines.push({ label: `Retail / wholesale rate of ${name}`, value: rates });
  }
  if (extraCost > 0 || tax > 0) card.lines.push({ label: "Goods", value: money(subtotal, currency) });
  if (extraCost > 0) card.lines.push({ label: "Delivery and other costs", value: money(extraCost, currency) });
  if (tax > 0) card.lines.push({ label: "Tax", value: money(tax, currency) });
  card.lines.push({ label: "Paid now", value: method === null ? money(0, currency) : `${money(paid, currency)} (${method})` });
  if (total > paid) card.lines.push({ label: "Still to pay", value: money(total - paid, currency) });
  const after = roundMoney(weOwe(seller) + total - paid);
  card.lines.push({ label: `We have to pay ${seller.name}`, value: moved(weOwe(seller), after, currency) });
  card.total = { label: "Total", value: money(total, currency) };

  const { rows: twice } = seller.fresh !== undefined ? { rows: [] } : await desk.shop.purchaseTwice({ person: seller.id, bill_no: billNo, day: input.date, total });
  for (const other of twice) {
    card.warnings.push(`Maybe saved before: purchase ${other.no} of ${shortDay(other.day)} has the same ${other.same_number ? "bill number" : "total"}.`);
  }
  const told = new Set<string>();
  // many sizes of one product with the same figures are worth one sentence
  const warn = (text: string) => {
    if (!card.warnings.includes(text)) card.warnings.push(text);
  };
  for (const [i, line] of lines.entries()) {
    if (told.has(line.key)) continue;
    told.add(line.key);
    const style = line.fresh?.style === undefined ? undefined : grown.get(line.fresh.style);
    const who = line.product?.style ?? style?.name ?? line.name;
    const cost = costs[i]!;
    const last = line.product?.cost ?? null;
    if (last !== null && last > 0 && Math.abs(cost - last) / last >= JUMP) {
      warn(`${who}: the purchase rate is ${money(cost, currency)} per ${line.base_unit} now, last time it was ${money(last, currency)}.`);
    }
    const { retail, wholesale } = line.product ?? line.fresh!;
    if (retail === null && wholesale === null) warn(`${who} has no selling rate yet.`);
    for (const [what, selling] of [["retail", retail], ["wholesale", wholesale]] as const) {
      if (selling !== null && selling < cost) warn(`${who}: the ${what} rate ${money(selling, currency)} is below the purchase rate ${money(cost, currency)}.`);
    }
    if (line.expiry !== null && line.expiry <= input.date) card.warnings.push(`${line.name} expired on ${shortDay(line.expiry)}.`);
    if (line.product === null && (style === undefined || (style.old === null && !told.has(`style ${style.key}`)))) {
      if (style !== undefined) told.add(`style ${style.key}`);
      const near = (await desk.shop.findProducts(who, 1)).rows[0];
      if (near !== undefined && near.match >= 0.8) warn(`${who} is entered as a new product, and one with a similar name is already there: ${near.style ?? near.name}.`);
    }
  }
  return {
    payload: {
      ...partyPayload(seller), balance: seller.balance, person_rev: seller.rev, bill_no: billNo, date: input.date,
      ...(grown.size === 0 ? {} : {
        styles: [...grown.values()].map(({ key, old, name, category, sizes, colours }) => ({ key, id: old?.id ?? null, rev: old?.rev ?? null, name, category, sizes, colours })),
      }),
      items: lines.map((line, i) => ({
        id: line.product?.id ?? null, new: line.fresh, name: line.name, rev: line.product?.rev ?? null, qty: line.qty, unit: line.unit, base_qty: line.base,
        price: line.price, discount: line.discount, net: line.net, value: values[i]!, cost: costs[i]!, expiry: line.expiry, ...(line.thaans === null ? {} : { thaans: line.thaans }),
      })),
      subtotal, extra_cost: extraCost, tax, total, paid, method, file_id: input.file_id, note: null,
    },
    card,
    facts: { supplier: seller.name, total, paid, on_credit: roundMoney(total - paid), we_owe_after: after, new_products: fresh.map((line) => line.name), ...(seller.fresh === undefined ? {} : { new_supplier: seller.name }),
      ...(lines.some((line, i) => line.thaans === null && read.items[i]!.loose === true) ? { saved_without_thaans: lines.filter((line, i) => line.thaans === null && read.items[i]!.loose === true).map((line) => line.name) } : {}) },
  };
}

/** The bill a return or cancellation is about, when it can still be changed. */
async function openPurchase(no: number, desk: Desk): Promise<Purchase | Problem> {
  const found = await orNull(desk.shop.purchase(no));
  if (found === null) return NO_PURCHASE;
  if (found.kind === "return") return problem("is_return", `Number ${no} is a return of purchase ${found.of_purchase}.`, "Ask for the number of the purchase itself.");
  if (found.cancelled) return problem("is_cancelled", `Purchase ${no} was cancelled already.`, "Say so. Nothing more can be done with it.");
  return found;
}
/** The products of a bill as they are now; one that is off the list is not among them. */
const productsOf = async (desk: Desk, ids: readonly string[]) =>
  new Map((await desk.shop.products([...new Set(ids)])).map((item) => [item.id, item]));
const stockChange = (product: Product | undefined, leaves: number): Cell =>
  (product === undefined ? "—" : { from: `${qty(product.stock)} ${product.base_unit}`, to: `${qty(product.stock - leaves)} ${product.base_unit}` });
/** What the card was made from; if one moved, Allow gives a new card. */
const stocksOf = (products: ReadonlyMap<string, Product>) => Object.fromEntries([...products].map(([id, product]) => [id, product.stock]));
const numbers = (bill: Purchase) => `${bill.no}${bill.bill_no === null ? "" : ` (bill ${bill.bill_no})`}`;

export async function purchaseReturn(input: PurchaseReturnInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  if (!isDay(input.date)) return NO_DAY;
  const old = await openPurchase(input.purchase_no, desk);
  if ("problem" in old) return old;
  const products = await productsOf(desk, input.items.map((item) => item.product_id));
  const items: { item_id: string; qty: number; unit: string; base_qty: number; value: number; take?: Take[] }[] = [];
  const parts = await desk.shop.parts([...products.keys()]);
  const stockLines: Card["lines"] = [];
  const rows: Cell[][] = [];
  const seen = new Set<string>();
  for (const item of input.items) {
    const lines = old.items.filter((line) => line.product_id === item.product_id);
    if (lines.length === 0) {
      return problem("not_in_purchase", `This product was not on purchase ${old.no}. On it: ${[...new Set(old.items.map((line) => line.name))].slice(0, 10).join(", ")}.`,
        "Take a product of that bill, or look for another purchase.");
    }
    const { name } = lines[0]!;
    if (seen.has(item.product_id)) return problem("twice", `${name} is in the list twice.`, "Send every product once.");
    seen.add(item.product_id);
    const product = products.get(item.product_id);
    // the size a unit had on the bill counts, also when the product was changed since
    const same = lines.find((line) => unitKey(line.unit) === unitKey(item.unit));
    const size = same !== undefined ? same.base_qty / same.qty : product === undefined ? undefined : findUnit(product, item.unit)?.contains;
    if (size === undefined) return problem("unknown_unit", `On this bill ${name} came by ${lines[0]!.unit}.`, "Ask how many of that unit go back.");
    const wanted = roundQty(item.qty * size);
    if (wanted <= 0) return problem("wrong_quantity", "This quantity is too small.", "Ask for the quantity again.");
    const open = roundQty(lines.reduce((all, line) => all + line.base_qty - line.returned_qty, 0));
    const baseUnit = product?.base_unit ?? "piece";
    if (wanted > open) {
      return problem("too_much_back", `Only ${qty(open)} ${baseUnit} of ${name} from purchase ${old.no} can still go back.`, "Tell the person and ask for the right quantity or another bill.");
    }
    if (product !== undefined && product.stock < wanted) {
      return problem("too_little", `Only ${qty(Math.max(product.stock, 0))} ${baseUnit} of ${name} are in stock, ${qty(wanted)} cannot go back.`, "Tell the person the stock and ask for the right quantity.");
    }
    let left = wanted;
    let worth = 0;
    for (const line of lines) {
      const base = Math.min(left, roundQty(line.base_qty - line.returned_qty));
      if (base <= 0) continue;
      const rest = roundMoney(line.value - line.returned_value);
      // in proportion; the last piece takes the rest, exactly as the database does it
      const value = roundQty(line.returned_qty + base) === line.base_qty ? rest : Math.min(roundMoney((line.value * base) / line.base_qty), rest);
      const whole = roundQty(base / size);
      const [count, unit] = roundQty(whole * size) === base ? [whole, squash(item.unit)] : [base, baseUnit];
      // the thaans that came with this bill; without them the goods leave as before
      let take: Take[] | undefined;
      if (product !== undefined && parts[product.id]?.groups.some((group) => group.lots.some((lot) => lot.item === line.id && group.thaans.some((thaan) => thaan.lot === lot.id)))) {
        const known = findUnit(product, unit) ?? { name: product.base_unit, contains: 1 };
        const gone = await goesOut([{ product, count, unit: known, base, choice: item.stock, item: line.id }], desk.shop, currency);
        if (isProblem(gone)) return gone;
        take = gone[0]?.take;
        stockLines.push(...gone[0]?.lines ?? []);
      }
      items.push({ item_id: line.id, qty: count, unit, base_qty: base, value, ...(take === undefined ? {} : { take }) });
      left = roundQty(left - base);
      worth = roundMoney(worth + value);
    }
    rows.push([name, `${qty(item.qty)} ${squash(item.unit)}`, money(worth, currency), stockChange(product, wanted)]);
  }
  const total = sum(items.map((item) => item.value));
  const card = emptyCard("Send these goods back?", old.person.name);
  card.table = {
    columns: [{ label: "Product", number: false }, { label: "Goes back", number: true }, { label: "Value", number: true }, { label: "In stock", number: true }],
    rows, more: 0,
  };
  card.lines.push({ label: "From purchase", value: numbers(old) }, ...stockLines);
  const after = roundMoney(weOwe(old.person) - total);
  card.lines.push({ label: `We have to pay ${old.person.name}`, value: moved(weOwe(old.person), after, currency) });
  if (after < 0) card.warnings.push(`Then ${old.person.name} has to pay the shop ${money(-after, currency)} . It is used on the next bill.`);
  if (old.extra_cost > 0) card.warnings.push("The delivery cost does not come back.");
  const note = clean(input.note, 300);
  if (note !== null) card.lines.push({ label: "Note", value: note });
  card.total = { label: "Value", value: money(total, currency) };
  return {
    payload: { purchase_no: old.no, date: input.date, note, total, items, balance: old.person.balance, stocks: stocksOf(products) },
    card,
    facts: { of_purchase: old.no, supplier: old.person.name, value: total, we_owe_after: after },
  };
}

export async function purchaseCancel(input: PurchaseCancelInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  const old = await openPurchase(input.purchase_no, desk);
  if ("problem" in old) return old;
  if (old.returns.length > 0) {
    return problem("has_return", `Goods of purchase ${old.no} went back already (${old.returns.join(", ")}), so it cannot be cancelled.`, "Offer a return of the rest with prepare_purchase_return.");
  }
  const reason = clean(input.reason, 200);
  if (reason === null) return problem("missing_reason", "Write why you cancel.", "Ask why.");
  const products = await productsOf(desk, old.items.map((item) => item.product_id));
  const leaves = new Map<string, { name: string; base: number }>();
  for (const item of old.items) leaves.set(item.product_id, { name: item.name, base: roundQty((leaves.get(item.product_id)?.base ?? 0) + item.base_qty) });
  const card = emptyCard("Cancel this supplier bill?", old.person.name);
  card.lines.push({ label: "Purchase", value: numbers(old) }, { label: "Day", value: shortDay(old.day) }, { label: "Reason", value: reason });
  card.table = {
    columns: [{ label: "Removed from stock", number: false }, { label: "Quantity", number: true }, { label: "In stock", number: true }],
    rows: [...leaves].map(([id, { name, base }]) => [name, `${qty(base)} ${products.get(id)?.base_unit ?? "piece"}`, stockChange(products.get(id), base)]), more: 0,
  };
  for (const [id, { name, base }] of leaves) {
    const product = products.get(id);
    if (product !== undefined && product.stock < base) {
      card.warnings.push(`${name}: some of these goods are already gone. Stock is ${qty(product.stock - base)} ${product.base_unit} until you save the right bill.`);
    }
  }
  const after = roundMoney(weOwe(old.person) - old.total + old.paid_now);
  card.lines.push({ label: `We have to pay ${old.person.name}`, value: moved(weOwe(old.person), after, currency) });
  if (old.paid_now > 0) card.warnings.push(`${money(old.paid_now, currency)} was paid on this bill. It is saved as money back.`);
  card.total = { label: "Total of the bill", value: money(old.total, currency) };
  return {
    payload: { purchase_no: old.no, reason, date: input.date, balance: old.person.balance, stocks: stocksOf(products) },
    card,
    facts: { purchase_no: old.no, supplier: old.person.name, total: old.total, money_back: old.paid_now, we_owe_after: after },
  };
}

export async function supplierPayment(input: SupplierPaymentInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  if (!isDay(input.date)) return NO_DAY;
  const seller = await supplierOf(desk, input.person_id);
  if (seller === null) return NO_SUPPLIER;
  const amount = roundMoney(input.amount);
  if (amount <= 0) return problem("wrong_amount", "This amount is too small.", "Ask how much was paid.");
  const [before, after] = [weOwe(seller), roundMoney(weOwe(seller) - amount)];
  const note = clean(input.note, 300);
  const card = emptyCard("Save this payment?", seller.name);
  card.lines.push(
    { label: "Paid", value: `${money(amount, currency)} (${input.method})` }, { label: "Day", value: shortDay(input.date) },
    { label: "We have to pay", value: moved(before, after, currency) },
  );
  if (note !== null) card.lines.push({ label: "Note", value: note });
  if (after < 0) card.warnings.push(`This is ${money(Math.min(amount, -after), currency)} more than we have to pay ${seller.name}. It stays as advance.`);
  return {
    payload: { person_id: seller.id, balance: seller.balance, amount, method: input.method, date: input.date, note },
    card,
    facts: { name: seller.name, amount, we_owed_before: before, we_owe_after: after },
  };
}
