import { change, emptyCard, orDash, type Card } from "./cards.js";
import type { AdjustInput, ArchiveInput, CountInput, ImportInput, Inputs, PricesInput, ProductInput, Reason } from "./inputs.js";
import { problem, type Problem } from "./problems.js";
import { MAX_QTY, money, qty, roundCost, roundMoney, roundQty, signed } from "./rules/money.js";
import { findUnit, unitKey, unitNames } from "./rules/units.js";
import { dayClosing, expense, expenseCancel, moneyMove, ownerMoney } from "./moneyWork.js";
import { purchase, purchaseCancel, purchaseReturn, supplier, supplierPayment } from "./purchaseWork.js";
import { area, order, orderStatus, quotation, rateList } from "./orderWork.js";
import { placesText, transfer, warehouse, warnElsewhere } from "./placeWork.js";
import { attendance, employee, gst, salary, salaryCancel, staffAdvance } from "./staffWork.js";
import { customer, customerPayment, sale, saleCancel, saleReturn } from "./salesWork.js";
import type { DraftKind, Product, ShopDoor } from "./store.js";
import { readRows, type Sheet } from "./workbook.js";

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
};
export type Desk = {
  shop: Pick<ShopDoor, "products" | "takenNames" | "findProducts" | "person" | "findPeople" | "sale" | "purchase" | "purchaseTwice"
    | "balances" | "expenses" | "expense" | "cashBook" | "order" | "promised" | "rateLists" | "rateList" | "areas"
    | "places" | "productPlaces" | "staff" | "salarySheet" | "tax">;
  currency: string;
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

const squash = (text: string) => text.replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, " ").trim();
const NO_PRODUCT = problem("not_found", "This product is not in the shop.", "Call find_product and use a product_id from its answer.");

const unknownUnit = (product: Pick<Product, "name" | "base_unit" | "units">, unit: string) =>
  problem("unknown_unit", `${product.name} is kept in ${unitNames(product).join(", ")}; "${squash(unit).slice(0, 30)}" is not one of its units.`,
    "Ask how many of a known unit it is, or add the unit to the product first with prepare_product.");

/** "2 carton (48 piece)" */
const amountText = (count: number, unit: string, base: number, baseUnit: string) =>
  unitKey(unit) === unitKey(baseUnit) ? `${qty(count)} ${baseUnit}` : `${qty(count)} ${unit} (${qty(base)} ${baseUnit})`;

function priceWarnings(name: string, prices: { cost: number | null | undefined; retail: number | null; wholesale: number | null }, currency: string): string[] {
  const { cost, retail, wholesale } = prices;
  const list: string[] = [];
  if (cost !== null && cost !== undefined) {
    if (retail !== null && retail < cost) list.push(`${name}: the retail price ${money(retail, currency)} is below the buy price ${money(cost, currency)}.`);
    if (wholesale !== null && wholesale < cost) list.push(`${name}: the wholesale price ${money(wholesale, currency)} is below the buy price ${money(cost, currency)}.`);
  }
  if (retail !== null && wholesale !== null && wholesale > retail) {
    list.push(`${name}: the wholesale price ${money(wholesale, currency)} is above the retail price ${money(retail, currency)}.`);
  }
  return list;
}

async function product(input: ProductInput, desk: Desk, extra: Extra): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  const old = input.product_id === null ? null : (await desk.shop.products([input.product_id]))[0];
  if (old === undefined) return NO_PRODUCT;
  if (old !== null && extra.rev !== undefined && extra.rev !== old.rev) {
    return problem("changed", `${old.name} was changed meanwhile.`, "Open it again to see the new details.");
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
    return problem("no_opening", "Opening stock is only for a new product.", "Use prepare_stock_adjustment for goods that came in.");
  }

  const units: { name: string; contains: number }[] = [];
  for (const unit of input.units ?? keep?.units ?? []) {
    const one = { name: squash(unit.name), contains: roundQty(unit.contains) };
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

  let opening: { qty: number; cost: number | null } | null = null;
  let openingText = "";
  if (input.opening !== null) {
    const unit = findUnit({ base_unit: baseUnit, units }, input.opening.unit);
    if (unit === null) return unknownUnit({ name, base_unit: baseUnit, units }, input.opening.unit);
    const base = roundQty(input.opening.qty * unit.contains);
    if (base <= 0 || base > MAX_QTY) return problem("wrong_quantity", "This quantity is too small or too large.", "Ask for the quantity again.");
    opening = { qty: base, cost: input.opening.cost === null ? null : roundCost(input.opening.cost / unit.contains) };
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
    ["Bigger units", old === null ? "—" : unitsText(old.units, old.base_unit), unitsText(units, baseUnit)],
    ["Other names", old === null || old.nicknames.length === 0 ? "—" : old.nicknames.join(", "), nicknames.join(", ") || "—"],
    [`Retail price ${perBase}`, orDash(old?.retail, (v) => money(v, currency)), orDash(next.retail, (v) => money(v, currency))],
    [`Wholesale price ${perBase}`, orDash(old?.wholesale, (v) => money(v, currency)), orDash(next.wholesale, (v) => money(v, currency))],
    ["Low stock at", old === null || old.low_stock_at === null ? "—" : `${qty(old.low_stock_at)} ${old.base_unit}`, next.low_stock_at === null ? "—" : `${qty(next.low_stock_at)} ${baseUnit}`],
  ];
  if (old === null) {
    for (const [label, , value] of rows) if (label !== "Name" && value !== "—") card.lines.push({ label, value });
    if (opening !== null) {
      card.lines.push({ label: "Opening stock", value: openingText });
      card.lines.push({ label: `Buy price ${perBase}`, value: orDash(opening.cost, (v) => money(v, currency)) });
      if (opening.cost !== null) card.total = { label: "Value of the stock", value: money(opening.qty * opening.cost, currency) };
      else card.warnings.push("The buy price is not known, so profit on this stock cannot be worked out later.");
    }
    if (next.retail === null && next.wholesale === null) card.warnings.push("No selling price yet.");
  } else {
    for (const [label, before, after] of rows) if (before !== after) card.lines.push({ label, value: { from: before, to: after } });
    if (card.lines.length === 0) return problem("no_change", `Nothing would change on ${old.name}.`, "Tell the person that it is already like this.");
  }
  card.warnings.push(...priceWarnings(name, { cost: old === null ? opening?.cost : old.cost, retail: next.retail, wholesale: next.wholesale }, currency));
  if (old === null) {
    const near = (await desk.shop.findProducts(name, 1)).rows[0];
    if (near !== undefined && near.match >= 0.8) card.warnings.push(`A product with a similar name is already there: ${near.name}.`);
  }
  return {
    payload: {
      id: old?.id ?? null, rev: old?.rev ?? null, name, base_unit: baseUnit, units, nicknames, ...next, opening,
    },
    card,
    facts: { name, new: old === null },
  };
}

async function prices(input: PricesInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  const found = new Map((await desk.shop.products(input.items.map((item) => item.product_id))).map((item) => [item.id, item]));
  const card = emptyCard(input.items.length === 1 ? "Save this price?" : "Save these prices?");
  const items: { id: string; rev: number; retail: number | null; wholesale: number | null }[] = [];
  const table: NonNullable<Card["table"]> = {
    columns: [{ label: "Product", number: false }, { label: "Retail", number: true }, { label: "Wholesale", number: true }], rows: [], more: 0,
  };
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
    const show = (value: number | null) => orDash(value, (v) => money(v, currency));
    const cell = (value: number | null, before: number | null) => (value === null ? show(before) : change(show(before), show(value)));
    table.rows.push([old.name, cell(next.retail, old.retail), cell(next.wholesale, old.wholesale)]);
    card.warnings.push(...priceWarnings(old.name, { cost: old.cost, retail: next.retail ?? old.retail, wholesale: next.wholesale ?? old.wholesale }, currency));
    if (input.items.length === 1) {
      card.name = old.name;
      if (next.retail !== null) card.lines.push({ label: `Retail price per ${old.base_unit}`, value: cell(next.retail, old.retail) });
      if (next.wholesale !== null) card.lines.push({ label: `Wholesale price per ${old.base_unit}`, value: cell(next.wholesale, old.wholesale) });
    }
  }
  if (items.length === 0) return problem("no_change", "These products already have these prices.", "Tell the person that nothing changes.");
  if (input.items.length > 1) card.table = table;
  return { payload: { items }, card, facts: { products: items.length } };
}

const REASON_TEXT: Record<Reason, string> = {
  received: "Goods came in", found: "Found", damaged: "Damaged", lost: "Lost", own_use: "Own use", expired: "Expired",
};

async function adjust(input: AdjustInput, desk: Desk): Promise<WorkedOut | Problem> {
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
  const cost = input.reason === "received" && input.cost !== null ? roundCost(input.cost / unit.contains) : null;
  const note = input.note === null ? null : squash(input.note).slice(0, 300) || null;
  const card = emptyCard("Save this stock change?", old.name);
  card.lines.push({ label: "Reason", value: REASON_TEXT[input.reason] });
  card.lines.push({ label: "Quantity", value: `${comes ? "+" : "-"}${amountText(count, unit.name, base, old.base_unit)}` });
  card.lines.push({ label: "In stock", value: { from: `${qty(old.stock)} ${old.base_unit}`, to: `${qty(after)} ${old.base_unit}` } });
  if (input.reason === "received") {
    card.lines.push({ label: `Buy price per ${old.base_unit}`, value: orDash(cost, (v) => money(v, desk.currency)) });
    if (cost === null) card.warnings.push("The buy price is not known, so profit on these goods cannot be worked out later.");
    else {
      card.total = { label: "Value of these goods", value: money(base * cost, desk.currency) };
      card.warnings.push(...priceWarnings(old.name, { cost, retail: old.retail, wholesale: old.wholesale }, desk.currency));
    }
  }
  if (note !== null) card.lines.push({ label: "Note", value: note });
  if (!comes && old.low_stock_at !== null && after <= old.low_stock_at) card.warnings.push(`${old.name} will be low in stock.`);
  if (!comes) await warnElsewhere([{ product: old, base }], desk, card);
  return {
    payload: { id: old.id, stock: old.stock, change: comes ? base : -base, reason: input.reason, cost, note },
    card,
    facts: { name: old.name, stock_before: old.stock, stock_after: after, unit: old.base_unit },
  };
}

async function count(input: CountInput, desk: Desk): Promise<WorkedOut | Problem> {
  const found = new Map((await desk.shop.products([...new Set(input.items.map((item) => item.product_id))])).map((item) => [item.id, item]));
  // "2 cartons and 5 pieces" comes as two lines of one product
  const counted = new Map<string, number>();
  for (const item of input.items) {
    const old = found.get(item.product_id);
    if (old === undefined) return NO_PRODUCT;
    const unit = findUnit(old, item.unit);
    if (unit === null) return unknownUnit(old, item.unit);
    counted.set(old.id, roundQty((counted.get(old.id) ?? 0) + item.counted * unit.contains));
  }
  const card = emptyCard("Save this count?");
  const rows: string[][] = [];
  let differences = 0;
  const lies = desk.places ? await desk.shop.productPlaces([...counted.keys()]) : {};
  for (const [id, number] of counted) {
    const old = found.get(id)!;
    const difference = roundQty(number - old.stock);
    if (number > MAX_QTY) return problem("wrong_quantity", "This quantity is too large.", "Ask for the quantity again.");
    if (difference !== 0) differences += 1;
    rows.push([old.name, `${qty(old.stock)} ${old.base_unit}`, `${qty(number)} ${old.base_unit}`, difference === 0 ? "0" : signed(difference)]);
    if (old.stock > 0 && Math.abs(difference) > old.stock / 2 && Math.abs(difference) > 5) {
      card.warnings.push(`${old.name}: the count is far from the record. Please check it once more.`);
    }
    const others = (lies[id] ?? []).filter((place) => !place.main);
    if (others.length > 0) card.warnings.push(`${old.name}: ${placesText(others, old.base_unit)}. The count has to hold the goods of all places.`);
  }
  if (rows.length === 1) {
    const [name, before, after, difference] = rows[0] as [string, string, string, string];
    card.name = name;
    card.lines.push({ label: "In the record", value: before }, { label: "Counted", value: after }, { label: "Difference", value: difference });
  } else {
    card.table = {
      columns: [{ label: "Product", number: false }, { label: "In the record", number: true }, { label: "Counted", number: true }, { label: "Difference", number: true }],
      rows, more: 0,
    };
  }
  return {
    payload: { items: [...counted].map(([id, number]) => ({ id, stock: found.get(id)!.stock, counted: number })) },
    card,
    facts: { products: rows.length, with_a_difference: differences },
  };
}

async function archive(input: ArchiveInput, desk: Desk): Promise<WorkedOut | Problem> {
  const old = (await desk.shop.products([input.product_id]))[0];
  if (old === undefined) return NO_PRODUCT;
  const card = emptyCard("Take this product off the list?", old.name);
  card.lines.push({ label: "In stock", value: `${qty(old.stock)} ${old.base_unit}` });
  if (old.stock > 0) card.warnings.push(`${qty(old.stock)} ${old.base_unit} are still in the record. They will no longer be counted.`);
  return { payload: { id: old.id, stock: old.stock }, card, facts: { name: old.name, stock: old.stock } };
}

const SHOWN_ROWS = 8;

async function importFile(input: ImportInput, desk: Desk): Promise<WorkedOut | Problem> {
  const file = await desk.sheet(input.file_id);
  if ("problem" in file) return file;
  const { sheet } = file;
  for (const column of Object.values(input.columns)) {
    if (column !== null && !sheet.columns.includes(column)) {
      return problem("unknown_column", `The file has no column "${column.slice(0, 60)}". Its columns are: ${sheet.columns.join(", ")}.`, "Use the headings exactly as they are written.");
    }
  }
  const { rows, problems } = readRows(sheet, input.columns);
  const taken = new Set(rows.length === 0 ? [] : await desk.shop.takenNames(rows.map((row) => row.name)));
  const items = rows.filter((row) => !taken.has(row.name.toLowerCase()));
  const known = rows.length - items.length;
  if (items.length === 0) {
    return problem("nothing_to_add",
      known > 0 ? `All ${known} products of this file are already in the shop.` : "No row of this file could be read as a product.",
      known > 0 ? "Say so. To change prices or stock use the other tools." : "Check which column holds the product name.");
  }
  const card = emptyCard("Add these products?", file.name);
  card.lines.push({ label: "New products", value: qty(items.length) });
  if (known > 0) card.lines.push({ label: "Already in the shop, left as they are", value: qty(known) });
  if (problems.length > 0) card.lines.push({ label: "Rows left out", value: qty(problems.length) });
  const { currency } = desk;
  const show = (value: number | null) => orDash(value, (v) => money(v, currency));
  card.table = {
    columns: [
      { label: "Product", number: false }, { label: "Stock", number: true }, { label: "Buy", number: true },
      { label: "Retail", number: true }, { label: "Wholesale", number: true },
    ],
    rows: items.slice(0, SHOWN_ROWS).map((row) => [row.name, row.qty === null ? "—" : `${qty(row.qty)} ${row.unit}`, show(row.cost), show(row.retail), show(row.wholesale)]),
    more: Math.max(0, items.length - SHOWN_ROWS),
  };
  const value = items.reduce((sum, row) => sum + (row.qty ?? 0) * (row.cost ?? 0), 0);
  if (value > 0) card.total = { label: "Value of the stock", value: money(value, currency) };
  for (const row of problems.slice(0, 5)) card.warnings.push(`Row ${row.line}${row.name === null ? "" : ` (${row.name})`}: ${row.say}.`);
  if (problems.length > 5) card.warnings.push(`${problems.length - 5} more rows have a problem.`);
  if (sheet.left_out > 0) card.warnings.push(`${qty(sheet.left_out)} rows at the end were not read. One file can hold ${qty(sheet.rows.length)} products.`);
  const noCost = items.filter((row) => (row.qty ?? 0) > 0 && row.cost === null).length;
  if (noCost > 0) card.warnings.push(`${noCost} ${noCost === 1 ? "product has" : "products have"} stock but no buy price.`);
  const below = items.filter((row) => row.cost !== null && row.retail !== null && row.retail < row.cost).length;
  if (below > 0) card.warnings.push(`${below} ${below === 1 ? "product has" : "products have"} a retail price below the buy price.`);
  return {
    payload: {
      file: file.name,
      items: items.map((row) => ({
        id: null, name: row.name, category: row.category, base_unit: row.unit, units: [], nicknames: [], low_stock_at: null,
        retail: row.retail, wholesale: row.wholesale, opening: row.qty === null || row.qty === 0 ? null : { qty: row.qty, cost: row.cost },
      })),
    },
    card,
    facts: { new_products: items.length, already_in_the_shop: known, rows_left_out: problems.length + sheet.left_out },
  };
}

const HOW: { [K in DraftKind]: (input: Inputs[K], desk: Desk, extra: Extra) => Promise<WorkedOut | Problem> } =
  { product, prices, adjust, count, archive, import: importFile, customer, sale, sale_return: saleReturn, sale_cancel: saleCancel, customer_payment: customerPayment,
    supplier, purchase, purchase_return: purchaseReturn, purchase_cancel: purchaseCancel, supplier_payment: supplierPayment,
    expense, expense_cancel: expenseCancel, money_move: moneyMove, owner_money: ownerMoney, day_closing: dayClosing,
    order, order_status: orderStatus, quotation, rate_list: rateList, area,
    warehouse, transfer, employee, attendance, staff_advance: staffAdvance, salary, salary_cancel: salaryCancel, gst };

export function workOut<K extends DraftKind>(kind: K, input: Inputs[K], desk: Desk, extra: Extra = {}): Promise<WorkedOut | Problem> {
  return HOW[kind](input, desk, extra);
}
