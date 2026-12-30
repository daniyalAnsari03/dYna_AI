import type { Short } from "./hints.js";
import { askAnswer, chatDelete, checkSeen, noticeSettings, noticesRead } from "./watchWork.js";
import { paymentCancel, personArchive, saleDue } from "./undoWork.js";
import { change, emptyCard, orDash, type Card } from "./cards.js";
import type { AdjustInput, ArchiveInput, CountInput, Inputs, PricesInput, ProductInput, Reason } from "./inputs.js";
import { isProblem, problem, type Problem } from "./problems.js";
import { MAX_QTY, money, priceRange, qty, roundMoney, roundQty, roundUnit, signed } from "./rules/money.js";
import { bySize, goodsText, manyName } from "./rules/variants.js";
import { costPerBase } from "./rules/per.js";
import { findUnit, unitKey, unitNames } from "./rules/units.js";
import { dayClosing, expense, expenses, expenseCancel, moneyMove, ownerMoney } from "./moneyWork.js";
import { purchase, purchaseCancel, purchaseReturn, supplier, supplierPayment } from "./purchaseWork.js";
import { area, order, orderStatus, quotation, rateList } from "./orderWork.js";
import { placesText, transfer, warehouse, warnElsewhere } from "./placeWork.js";
import { attendance, employee, gst, salary, salaryCancel, staffAdvance } from "./staffWork.js";
import { customer, customerPayment, sale, saleCancel, saleReturn } from "./salesWork.js";
import { exchange } from "./exchangeWork.js";
import { awayProblem, givenBack, givenOut, givenSold, stillAway } from "./givenWork.js";
import { importFile } from "./importWork.js";
import { set } from "./setWork.js";
import { style, styleArchive, styleStock } from "./styleWork.js";
import type { DraftKind, Product, Shop, ShopDoor } from "./store.js";
import { buyPrice, thaans } from "./thaanCards.js";
import { goesOut, sizesText, thaansIn } from "./thaanWork.js";
import { member, shopCard } from "./shopWork.js";
import type { Sheet } from "./workbook.js";

/**
 * From what was asked to what will be saved. Everything is worked out here with
 * the figures of this moment: units, new stock, differences and warnings. The
 * same functions serve the agents, the forms and a card that has to be made
 * again because a figure changed.
 */

export type WorkedOut = {
  payload: Record<string, unknown>;
  card: Card;
  /** what the model is told besides the card; plain figures of the same card */
  facts: Record<string, unknown>;
  /** only of an order: what the stock does not cover */
  short?: Short[];
  /** only of a sale: the lines that say which goods go, for a card that holds the sale */
  stock?: Card["lines"];
};
export type Desk = {
  shop: Pick<ShopDoor, "products" | "styles" | "styleWords" | "goods" | "sets" | "takenNames" | "findProducts" | "person" | "findPeople" | "sale" | "sales" | "purchase" | "purchaseTwice"
    | "balances" | "expenses" | "expense" | "cashBook" | "order" | "deliveryMatch" | "promised" | "given" | "rateLists" | "rateList" | "areas"
    | "places" | "productPlaces" | "staff" | "salarySheet" | "tax" | "parts" | "team" | "payments" | "orders" | "checks" | "asks" | "noticeSettings" | "notices" | "chats">;
  currency: string;
  /** the owner and managers: what a sale earns */
  sees_profit?: boolean;
  /** the shop itself */
  about?: Shop;
  /** the shop keeps goods in several places */
  places: boolean;
  sheet: (fileId: string) => Promise<{ name: string; sheet: Sheet } | Problem>;
};
export type Extra = {
  /** a form holds all fields of the product: empty means empty, not "as it was" */
  full?: boolean;
  /** the version of the product that the form was opened with */
  rev?: number;
};

export const squash = (text: string) => text.replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, " ").trim();
export const NO_PRODUCT = problem("not_found", "This product is not in the shop.", "Call find_product and use a product_id from its answer.");

export const unknownUnit = (product: Pick<Product, "name" | "base_unit" | "units">, unit: string) =>
  problem("unknown_unit", `${product.name} is kept in ${unitNames(product).join(", ")}; "${squash(unit).slice(0, 30)}" is not one of its units.`,
    "Ask how many of a known unit it is, or add the unit to the product first with prepare_product.");

/** "2 carton (48 piece)" */
export const amountText = (count: number, unit: string, base: number, baseUnit: string) =>
  unitKey(unit) === unitKey(baseUnit) ? `${qty(count)} ${baseUnit}` : `${qty(count)} ${unit} (${qty(base)} ${baseUnit})`;

/** Words about a product: not sent means as they are, an empty text takes them away. */
export const words = (sent: string | null | undefined, before: string | null): string | null =>
  sent === undefined || sent === null ? before : squash(sent).slice(0, 500) || null;

export function priceWarnings(name: string, prices: { cost: number | null | undefined; retail: number | null; wholesale: number | null }, currency: string): string[] {
  const { cost, retail, wholesale } = prices;
  const list: string[] = [];
  if (cost !== null && cost !== undefined) {
    if (retail !== null && retail < cost) list.push(`${name}: the retail rate ${money(retail, currency)} is below the purchase rate ${money(cost, currency)}.`);
    if (wholesale !== null && wholesale < cost) list.push(`${name}: the wholesale rate ${money(wholesale, currency)} is below the purchase rate ${money(cost, currency)}.`);
  }
  if (retail !== null && wholesale !== null && wholesale > retail) {
    list.push(`${name}: the wholesale rate ${money(wholesale, currency)} is above the retail rate ${money(retail, currency)}.`);
  }
  return list;
}

async function product(input: ProductInput, desk: Desk, extra: Extra): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  const old = input.product_id === null ? null : (await desk.shop.products([input.product_id]))[0];
  if (old === undefined) return NO_PRODUCT;
  if (old !== null && extra.rev !== undefined && extra.rev !== old.rev) {
    return problem("changed", `${old.name} was changed.`, "Open it again to see the new details.");
  }
  const keep = extra.full === true ? null : old;
  const name = squash(input.name);
  const baseUnit = squash(input.base_unit);
  if (name === "" || baseUnit === "") return problem("missing_name", "A product needs a name and a unit.", "Ask for the missing one.");
  if (old === null || old.name.toLowerCase() !== name.toLowerCase()) {
    if ((await desk.shop.takenNames([name])).length > 0) {
      return problem("name_taken", `A product with the name "${name}" is already in the shop.`,
        "Call find_product. Change that product, or ask for a name that tells the two apart.");
    }
  }
  if (old !== null && input.opening !== null) {
    return problem("no_opening", "Opening stock is only for a new product.", "Use prepare_stock_change for goods that came in.");
  }

  const units: { name: string; contains: number }[] = [];
  for (const unit of input.units ?? keep?.units ?? []) {
    const one = { name: squash(unit.name), contains: roundUnit(unit.contains) };
    if (one.name === "" || one.contains <= 0) return problem("wrong_unit", "Every extra unit needs a name and how many it holds.", "Ask how many it holds.");
    if (unitKey(one.name) === unitKey(baseUnit) || units.some((other) => unitKey(other.name) === unitKey(one.name))) {
      return problem("wrong_unit", `The unit "${one.name}" is named twice.`, "Name every unit once and leave the base unit out of units.");
    }
    units.push(one);
  }
  const nicknames = [...new Map((input.nicknames ?? keep?.nicknames ?? []).map(squash)
    .filter((nick) => nick !== "" && nick.toLowerCase() !== name.toLowerCase()).map((nick) => [nick.toLowerCase(), nick])).values()].slice(0, 20);
  const price = (value: number | null, before: number | null | undefined) => (value === null ? (before ?? null) : roundMoney(value));
  const next = {
    category: input.category === null ? (keep?.category ?? null) : squash(input.category) || null,
    low_stock_at: input.low_stock_at === null ? (keep?.low_stock_at ?? null) : roundQty(input.low_stock_at),
    retail: price(input.retail, keep?.retail),
    wholesale: price(input.wholesale, keep?.wholesale),
  };
  const description = words(input.description, old?.description ?? null);

  let opening: { qty: number; cost: number | null; thaans?: number[] } | null = null;
  let openingText = "";
  if (input.opening !== null) {
    const unit = findUnit({ base_unit: baseUnit, units }, input.opening.unit);
    if (unit === null) return unknownUnit({ name, base_unit: baseUnit, units }, input.opening.unit);
    const base = roundQty(input.opening.qty * unit.contains);
    if (base <= 0 || base > MAX_QTY) return problem("wrong_quantity", "This quantity is too small or too large.", "Ask for the quantity again.");
    const { cost, cost_per } = input.opening;
    const each = cost === null ? null : costPerBase(cost, cost_per, unit.contains, base, { base_unit: baseUnit, units });
    if (cost !== null && each === null) return unknownUnit({ name, base_unit: baseUnit, units }, cost_per ?? "");
    const lengths = thaansIn(input.opening.qty, unit, base, input.opening.thaans);
    if (isProblem(lengths)) return lengths;
    opening = { qty: base, cost: each, ...(lengths === null ? {} : { thaans: lengths }) };
    openingText = amountText(input.opening.qty, unit.name, base, baseUnit);
  }

  const unitsText = (list: readonly { name: string; contains: number }[], base: string) =>
    list.length === 0 ? "—" : list.map((unit) => `1 ${unit.name} = ${qty(unit.contains)} ${base}`).join(", ");
  const card = emptyCard(old === null ? "Save this product?" : "Save these changes?", old?.name ?? name);
  const perBase = `per ${baseUnit}`;
  const rows: [string, string, string][] = [
    ["Name", old?.name ?? "—", name],
    ["Category", old?.category ?? "—", next.category ?? "—"],
    ["Unit", old?.base_unit ?? "—", baseUnit],
    ["Boxes and packs", old === null ? "—" : unitsText(old.units, old.base_unit), unitsText(units, baseUnit)],
    ["Other names", old === null || old.nicknames.length === 0 ? "—" : old.nicknames.join(", "), nicknames.join(", ") || "—"],
    [`Retail rate ${perBase}`, orDash(old?.retail, (v) => money(v, currency)), orDash(next.retail, (v) => money(v, currency))],
    [`Wholesale rate ${perBase}`, orDash(old?.wholesale, (v) => money(v, currency)), orDash(next.wholesale, (v) => money(v, currency))],
    ["Description", old?.description ?? "—", description ?? "—"],
    ["Low stock at", old === null || old.low_stock_at === null ? "—" : `${qty(old.low_stock_at)} ${old.base_unit}`, next.low_stock_at === null ? "—" : `${qty(next.low_stock_at)} ${baseUnit}`],
  ];
  if (old === null) {
    for (const [label, , value] of rows) if (label !== "Name" && value !== "—") card.lines.push({ label, value });
    if (opening !== null) {
      card.lines.push({ label: "Opening stock", value: openingText });
      card.lines.push({ label: `Purchase rate ${perBase}`, value: orDash(opening.cost, (v) => money(v, currency)) });
      if (opening.cost !== null) card.total = { label: "Value of stock", value: money(opening.qty * opening.cost, currency) };
      else card.warnings.push("No purchase rate, so profit on this stock cannot be counted later.");
    }
    if (next.retail === null && next.wholesale === null) card.warnings.push("No selling rate yet.");
  } else {
    for (const [label, before, after] of rows) if (before !== after) card.lines.push({ label, value: { from: before, to: after } });
    if (card.lines.length === 0) return problem("no_change", `Nothing changes for ${old.name}.`, "Tell the person that it is already like this.");
  }
  card.warnings.push(...priceWarnings(name, { cost: old === null ? opening?.cost : old.cost, retail: next.retail, wholesale: next.wholesale }, currency));
  if (old === null) {
    const near = (await desk.shop.findProducts(name, 1)).rows[0];
    if (near !== undefined && near.match >= 0.8) card.warnings.push(`A product with a similar name is already there: ${near.name}.`);
  }
  return {
    payload: {
      id: old?.id ?? null, rev: old?.rev ?? null, name, base_unit: baseUnit, units, nicknames, ...next, opening, description,
    },
    card,
    facts: { name, new: old === null },
  };
}

async function prices(input: PricesInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  const found = new Map((await desk.shop.products(input.items.map((item) => item.product_id))).map((item) => [item.id, item]));
  const items: { id: string; rev: number; retail: number | null; wholesale: number | null }[] = [];
  type New = { old: Product; next: { retail: number | null; wholesale: number | null }; style_id?: string };
  const changes: New[] = [];
  for (const item of input.items) {
    const old = found.get(item.product_id);
    if (old === undefined) return NO_PRODUCT;
    if (items.some((other) => other.id === old.id)) return problem("twice", `${old.name} is in the list twice.`, "Send every product once.");
    const wanted = (which: "retail" | "wholesale"): number | null => {
      const by = input.by_percent;
      if (item[which] !== null) return roundMoney(item[which]);
      if (by === null || (by.which !== which && by.which !== "both") || old[which] === null) return null;
      return roundMoney(old[which] * (1 + by.percent / 100));
    };
    const next = { retail: wanted("retail"), wholesale: wanted("wholesale") };
    if (next.retail === null && next.wholesale === null) {
      return problem("no_price", `There is no new price for ${old.name}.`, "Ask for the price. A percentage only works on a price that is there.");
    }
    if ((next.retail === null || next.retail === old.retail) && (next.wholesale === null || next.wholesale === old.wholesale)) {
      if (input.items.length === 1) return problem("no_change", `${old.name} already has this price.`, "Tell the person that it is already like this.");
      continue;
    }
    items.push({ id: old.id, rev: old.rev, ...next });
    changes.push({ old, next, ...(old.style_id === undefined ? {} : { style_id: old.style_id }) });
  }
  if (items.length === 0) return problem("no_change", "These products already have these prices.", "Tell the person that nothing changes.");
  // sizes and colours that get the same prices are one row
  const groups = bySize(changes, ({ old, next }) => `${next.retail ?? old.retail} ${next.wholesale ?? old.wholesale}`);
  const card = emptyCard(items.length === 1 && input.items.length === 1 ? "Save this price?" : "Save these prices?");
  const cell = (rows: readonly New[], which: "retail" | "wholesale") => {
    const before = priceRange(rows.map(({ old }) => old[which]), currency);
    const value = rows[0]!.next[which];
    return value === null ? before : change(before, money(value, currency));
  };
  for (const rows of groups) {
    const [{ old, next }] = rows as [New];
    const costs = rows.map((row) => row.old.cost).filter((cost) => typeof cost === "number");
    card.warnings.push(...priceWarnings(manyName(rows.map((row) => row.old)), {
      cost: costs.length === 0 ? old.cost : Math.max(...costs), retail: next.retail ?? old.retail, wholesale: next.wholesale ?? old.wholesale,
    }, currency));
  }
  if (input.items.length === 1) {
    const [{ old, next }] = changes as [New];
    card.name = old.name;
    if (next.retail !== null) card.lines.push({ label: `Retail rate per ${old.base_unit}`, value: cell(changes, "retail") });
    if (next.wholesale !== null) card.lines.push({ label: `Wholesale rate per ${old.base_unit}`, value: cell(changes, "wholesale") });
  } else {
    card.table = {
      columns: [{ label: "Product", number: false }, { label: "Retail", number: true }, { label: "Wholesale", number: true }], more: 0,
      rows: groups.map((rows) => [manyName(rows.map((row) => row.old)), cell(rows, "retail"), cell(rows, "wholesale")]),
    };
  }
  if (changes.length > 1) card.goods = goodsText(changes.map(({ old }) => old));
  return { payload: { items }, card, facts: { changes: goodsText(changes.map(({ old }) => old)) } };
}

export const REASON_TEXT: Record<Reason, string> = {
  received: "Goods came in", found: "Found", damaged: "Damaged", lost: "Lost", own_use: "Own use", expired: "Expired",
};

async function adjust(input: AdjustInput, desk: Desk): Promise<WorkedOut | Problem> {
  if (input.items !== undefined) return styleStock({ ...input, items: input.items }, desk);
  const old = (await desk.shop.products([input.product_id]))[0];
  if (old === undefined) return NO_PRODUCT;
  const unit = findUnit(old, input.unit);
  if (unit === null) return unknownUnit(old, input.unit);
  // the reason decides whether goods come or go; the sign cannot contradict it
  const comes = input.reason === "received" || input.reason === "found";
  const count = Math.abs(input.change);
  const base = roundQty(count * unit.contains);
  if (base <= 0 || base > MAX_QTY) return problem("wrong_quantity", "This quantity is too small or too large.", "Ask for the quantity again.");
  const after = roundQty(comes ? old.stock + base : old.stock - base);
  if (after < 0) {
    return problem("too_little", `Only ${qty(Math.max(old.stock, 0))} ${old.base_unit} of ${old.name} are in stock, ${qty(base)} cannot go out.`,
      "Tell the person the stock and ask for the right quantity, or offer a stock count.");
  }
  const away = comes ? null : awayProblem(old, base);
  if (away !== null) return away;
  const cost = input.reason === "received" && input.cost !== null ? costPerBase(input.cost, input.cost_per, unit.contains, base, old) : null;
  if (cost === null && input.reason === "received" && input.cost !== null) return unknownUnit(old, input.cost_per ?? "");
  const note = input.note === null ? null : squash(input.note).slice(0, 300) || null;
  const lengths = comes ? thaansIn(count, unit, base, input.thaans) : null;
  if (isProblem(lengths)) return lengths;
  const gone = comes ? null : await goesOut([{ product: old, count, unit, base, choice: input.stock }], desk.shop, desk.currency);
  if (isProblem(gone)) return gone;
  const card = emptyCard("Save this stock change?", old.name);
  card.lines.push({ label: "Reason", value: REASON_TEXT[input.reason] });
  card.lines.push({ label: "Quantity", value: `${comes ? "+" : "-"}${amountText(count, unit.name, base, old.base_unit)}` });
  card.lines.push({ label: "In stock", value: { from: `${qty(old.stock)} ${old.base_unit}`, to: `${qty(after)} ${old.base_unit}` } });
  if (lengths !== null) card.lines.push({ label: "Thaans", value: sizesText(lengths, old.base_unit) });
  if (gone?.[0]) card.lines.push(...gone[0].lines);
  if (input.reason === "received") {
    card.lines.push({ label: `Purchase rate per ${old.base_unit}`, value: orDash(cost, (v) => money(v, desk.currency)) });
    if (cost === null) card.warnings.push("No purchase rate, so profit on these goods cannot be counted later.");
    else {
      card.total = { label: "Value of goods", value: money(base * cost, desk.currency) };
      card.warnings.push(...priceWarnings(old.name, { cost, retail: old.retail, wholesale: old.wholesale }, desk.currency));
    }
  }
  if (note !== null) card.lines.push({ label: "Note", value: note });
  if (!comes && old.low_stock_at !== null && after <= old.low_stock_at) card.warnings.push(`${old.name} will be low in stock.`);
  if (!comes) await warnElsewhere([{ product: old, base }], desk, card);
  return {
    payload: { id: old.id, stock: old.stock, change: comes ? base : -base, reason: input.reason, cost, note, ...(lengths === null ? {} : { thaans: lengths }), ...(gone?.[0] ? { take: gone[0].take } : {}) },
    card,
    facts: { name: old.name, stock_before: old.stock, stock_after: after, unit: old.base_unit },
  };
}

async function count(input: CountInput, desk: Desk): Promise<WorkedOut | Problem> {
  const found = new Map((await desk.shop.products([...new Set(input.items.map((item) => item.product_id))])).map((item) => [item.id, item]));
  // "2 cartons and 5 pieces" comes as two lines of one product
  const counted = new Map<string, number>();
  const units = new Map<string, { name: string; contains: number }>(), choices = new Map<string, NonNullable<CountInput["items"][number]["stock"]>>();
  for (const item of input.items) {
    const old = found.get(item.product_id);
    if (old === undefined) return NO_PRODUCT;
    const unit = findUnit(old, item.unit);
    if (unit === null) return unknownUnit(old, item.unit);
    counted.set(old.id, roundQty((counted.get(old.id) ?? 0) + item.counted * unit.contains));
    // what is there more or less in whole thaans is said in thaans
    units.set(old.id, units.has(old.id) ? { name: old.base_unit, contains: 1 } : unit);
    if (item.stock) choices.set(old.id, item.stock);
  }
  const card = emptyCard("Save this count?");
  const rows: string[][] = [];
  let differences = 0;
  const lies = desk.places ? await desk.shop.productPlaces([...counted.keys()]) : {};
  for (const [id, number] of counted) {
    const old = found.get(id)!;
    const difference = roundQty(number - old.stock);
    if (number > MAX_QTY) return problem("wrong_quantity", "This quantity is too large.", "Ask for the quantity again.");
    const away = old.with_others ?? 0;
    if (away > 0 && number < away) {
      return problem("with_others", `${old.name}: ${qty(away)} ${old.base_unit} are with another shop. They belong to the count too.`, "Ask how much is in the shop itself, and count both together.");
    }
    if (away > 0) card.warnings.push(`${old.name}: ${qty(away)} ${old.base_unit} are with another shop. Count them too.`);
    if (difference !== 0) differences += 1;
    rows.push([old.name, `${qty(old.stock)} ${old.base_unit}`, `${qty(number)} ${old.base_unit}`, difference === 0 ? "0" : signed(difference)]);
    if (old.stock > 0 && Math.abs(difference) > old.stock / 2 && Math.abs(difference) > 5) {
      card.warnings.push(`${old.name}: this count is very different. Please count again.`);
    }
    const others = (lies[id] ?? []).filter((place) => !place.main);
    if (others.length > 0) card.warnings.push(`${old.name}: ${placesText(others, old.base_unit)}. Count the goods of all places together.`);
  }
  if (rows.length === 1) {
    const [name, before, after, difference] = rows[0] as [string, string, string, string];
    card.name = name;
    card.lines.push({ label: "In dYna", value: before }, { label: "Counted", value: after }, { label: "Gap", value: difference });
  } else {
    card.table = {
      columns: [{ label: "Product", number: false }, { label: "In dYna", number: true }, { label: "Counted", number: true }, { label: "Gap", number: true }],
      rows, more: 0,
    };
  }
  const extra = new Map<string, object>();
  for (const [id, number] of counted) {
    const old = found.get(id)!, unit = units.get(id)!;
    const difference = roundQty(number - Math.max(old.stock, 0));
    const many = roundQty(Math.abs(difference) / unit.contains);
    if (difference > 0) {
      const lengths = thaansIn(many, unit, difference);
      if (Array.isArray(lengths)) extra.set(id, { thaans: lengths });
    } else if (difference < 0) {
      const gone = await goesOut([{ product: old, count: many, unit: Number.isInteger(many) ? unit : { name: old.base_unit, contains: 1 }, base: -difference, choice: choices.get(id) }], desk.shop, desk.currency);
      if (isProblem(gone)) return gone;
      if (gone[0]) {
        extra.set(id, { take: gone[0].take });
        card.lines.push(...gone[0].lines);
      }
    }
  }
  if (card.table !== null) {
    card.colours = [...counted.keys()].map((id) => found.get(id)!.colour ?? null);
    card.goods = goodsText([...counted.keys()].map((id) => found.get(id)!));
  }
  return {
    payload: { items: [...counted].map(([id, number]) => ({ id, stock: found.get(id)!.stock, counted: number, ...extra.get(id) })) },
    card,
    facts: { products: rows.length, with_a_difference: differences },
  };
}

async function archive(input: ArchiveInput, desk: Desk): Promise<WorkedOut | Problem> {
  if (input.style === true) return styleArchive(input.product_id, desk);
  const old = (await desk.shop.products([input.product_id]))[0];
  if (old === undefined) return NO_PRODUCT;
  const away = stillAway([old]);
  if (away !== null) return away;
  const card = emptyCard("Remove this product from the list?", old.name);
  card.lines.push({ label: "In stock", value: `${qty(old.stock)} ${old.base_unit}` });
  if (old.stock > 0) card.warnings.push(`${qty(old.stock)} ${old.base_unit} are still in stock. They will not be counted now.`);
  return { payload: { id: old.id, stock: old.stock }, card, facts: { name: old.name, stock: old.stock } };
}

const HOW: { [K in DraftKind]: (input: Inputs[K], desk: Desk, extra: Extra) => Promise<WorkedOut | Problem> } =
  { product, prices, adjust, count, archive, import: importFile, customer, sale: (input, desk) => sale(input, desk, true), sale_return: saleReturn, sale_cancel: saleCancel, customer_payment: customerPayment,
    supplier, purchase, purchase_return: purchaseReturn, purchase_cancel: purchaseCancel, supplier_payment: supplierPayment,
    expense, expense_cancel: expenseCancel, money_move: moneyMove, owner_money: ownerMoney, day_closing: dayClosing,
    order, order_status: orderStatus, quotation, rate_list: rateList, area,
    warehouse, transfer, employee, attendance, staff_advance: staffAdvance, salary, salary_cancel: salaryCancel, gst, style, set, exchange,
    given_out: givenOut, given_sold: givenSold, given_back: givenBack,
    thaans, buy_price: buyPrice, expenses, shop: shopCard, member,
    sale_due: saleDue, payment_cancel: paymentCancel, person_archive: personArchive,
    check_seen: checkSeen, ask_answer: askAnswer, notice_settings: noticeSettings, notices_read: noticesRead, chat_delete: chatDelete };

export function workOut<K extends DraftKind>(kind: K, input: Inputs[K], desk: Desk, extra: Extra = {}): Promise<WorkedOut | Problem> {
  return HOW[kind](input, desk, extra);
}
