import { emptyCard, type Cell } from "./cards.js";
import type { PurchaseCancelInput, PurchaseInput, PurchaseReturnInput, SupplierInput, SupplierPaymentInput } from "./inputs.js";
import { problem, type Problem } from "./problems.js";
import { isDay, shortDay } from "./rules/dates.js";
import { MAX_MONEY, MAX_QTY, money, qty, roundCost, roundMoney, roundQty } from "./rules/money.js";
import { findUnit, unitKey, unitNames } from "./rules/units.js";
import { clean, moved, NO_DAY, orNull, spread, squash } from "./salesWork.js";
import { weOwe, type Customer, type Product, type Purchase } from "./store.js";
import type { Desk, Extra, WorkedOut } from "./workOut.js";

/** The cards of supplier bills, returns to suppliers, suppliers and payments to them. */

const NO_SUPPLIER = problem("not_found", "This supplier is not in the shop.", "Call find_person with kind supplier and use a person_id from its answer. A new supplier is added with prepare_supplier first.");
const NO_PURCHASE = problem("not_found", "There is no purchase with this number.", "Our own number is meant, not the bill number of the supplier. Look for it with list_purchases.");
/** From this change on a buy price is worth a sentence. */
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
    return problem("changed", "Somebody changed this supplier in the meantime. Please open it again.", "Look the supplier up again.");
  }
  if (!isDay(input.date)) return NO_DAY;
  const name = squash(input.name).slice(0, 80);
  if (name === "") return problem("missing_name", "A supplier needs a name.", "Ask for the name.");
  if (old !== null && input.opening_balance !== null) {
    return problem("no_opening", "An opening balance is only for a new supplier.", "Use prepare_supplier_payment for money that was paid.");
  }
  const phone = clean(input.phone, 30) ?? (extra.full === true ? null : (old?.phone ?? null));
  const opening = input.opening_balance === null ? 0 : roundMoney(input.opening_balance);
  const card = emptyCard(old === null ? "Save this supplier?" : "Save these changes?", old?.name ?? name);
  if (old === null) {
    if (phone !== null) card.lines.push({ label: "Phone", value: phone });
    if (opening !== 0) card.lines.push({ label: "We owe from before", value: money(opening, currency) });
    const { rows: near } = await desk.shop.findPeople("supplier", name, 3);
    for (const other of near) if (other.match >= 0.8) card.warnings.push(`A supplier with a similar name is already there: ${[other.name, other.phone].filter((part) => part !== null).join(", ")}.`);
  } else {
    if (old.name !== name) card.lines.push({ label: "Name", value: { from: old.name, to: name } });
    if (old.phone !== phone) card.lines.push({ label: "Phone", value: { from: old.phone ?? "—", to: phone ?? "—" } });
    if (card.lines.length === 0) return problem("no_change", `Nothing would change on ${old.name}.`, "Tell the person that it is already like this.");
  }
  return {
    payload: { id: old?.id ?? null, rev: old?.rev ?? null, name, phone, opening_balance: opening, date: input.date },
    card,
    facts: { name, new: old === null },
  };
}

type New = { base_unit: string; category: string | null; retail: number | null; wholesale: number | null };
type Line = {
  /** the same for all lines of one product */
  key: string; product: Product | null; fresh: New | null; name: string; qty: number; unit: string; base: number; base_unit: string;
  price: number; discount: number; net: number; expiry: string | null;
};
const priceOf = (value: number | null) => (value === null ? null : roundMoney(value));

/** A line of the bill, matched to its product and unit. */
function lineOf(item: PurchaseInput["items"][number], found: ReadonlyMap<string, Product>, before: readonly Line[]): Line | Problem {
  if ((item.product_id === null) === (item.new_product === null)) {
    return problem("wrong_product", "Every line needs either a product of the shop or a new one.", "Set exactly one of product_id and new_product.");
  }
  const said = squash(item.unit).slice(0, 30);
  const count = roundQty(item.qty);
  const price = roundMoney(item.cost);
  let line: Pick<Line, "key" | "product" | "fresh" | "name" | "unit" | "base" | "base_unit">;
  if (item.new_product === null) {
    const product = found.get(item.product_id!);
    if (product === undefined) return problem("not_found", "This product is not in the shop.", "Call find_product and use a product_id from its answer, or send the line as new_product.");
    const unit = findUnit(product, item.unit);
    if (unit === null) {
      return problem("unknown_unit", `${product.name} is kept in ${unitNames(product).join(", ")}; "${said}" is not one of its units.`,
        "Ask how many of a known unit it holds. The unit has to be added to the product first; the stock specialist does that.");
    }
    line = { key: product.id, product, fresh: null, name: product.name, unit: unit.name, base: roundQty(count * unit.contains), base_unit: product.base_unit };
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
      fresh: { base_unit: unit, category: clean(category, 60), retail: priceOf(retail), wholesale: priceOf(wholesale) },
    };
  }
  if (count <= 0 || line.base <= 0 || line.base > MAX_QTY) return problem("wrong_quantity", "This quantity is too small or too large.", "Ask for the quantity again.");
  const full = roundMoney(count * price);
  const discount = roundMoney(item.discount ?? 0);
  if (discount > full) return problem("wrong_discount", `The discount on ${line.name} is more than its price.`, "Read this line of the bill again, or ask.");
  if (item.expiry !== null && !isDay(item.expiry)) {
    return problem("wrong_dates", `The expiry date of ${line.name} does not exist.`, "Read it again, or send null and say that it could not be read.");
  }
  return { ...line, qty: count, price, discount, net: roundMoney(full - discount), expiry: item.expiry };
}

export async function purchase(input: PurchaseInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  if (!isDay(input.date)) return NO_DAY;
  const seller = await supplierOf(desk, input.person_id);
  if (seller === null) return NO_SUPPLIER;
  const ids = [...new Set(input.items.flatMap((item) => item.product_id ?? []))];
  const found = new Map((ids.length === 0 ? [] : await desk.shop.products(ids)).map((item) => [item.id, item]));
  const lines: Line[] = [];
  for (const item of input.items) {
    const line = lineOf(item, found, lines);
    if ("problem" in line) return line;
    lines.push(line);
  }
  const fresh = [...new Map(lines.filter((line) => line.product === null).map((line) => [line.key, line])).values()];
  if (fresh.length > 0) {
    const taken = new Set((await desk.shop.takenNames(fresh.map((line) => line.name))).map((name) => name.toLowerCase()));
    const there = fresh.find((line) => taken.has(line.key));
    if (there !== undefined) return problem("name_taken", `${there.name} is already in the shop.`, "Call find_product and send this line with its product_id.");
  }

  const subtotal = sum(lines.map((line) => line.net));
  const extraCost = roundMoney(input.extra_cost ?? 0);
  const tax = roundMoney(input.tax ?? 0);
  const total = roundMoney(subtotal + extraCost + tax);
  if (total > MAX_MONEY) return problem("wrong_quantity", "This bill is too large.", "Ask for the quantities and prices again.");
  if (subtotal === 0 && total > 0) {
    return problem("no_value", "The goods of this bill cost nothing, so tax or delivery cannot be shared over them.", "Read the prices again, or ask.");
  }
  const paid = input.paid === null ? total : roundMoney(input.paid);
  if (paid > total) {
    return problem("paid_too_much", `The bill is ${money(total, currency)}, but ${money(paid, currency)} was paid.`, "Enter the bill as fully paid, and the rest with prepare_supplier_payment.");
  }
  const method = paid === 0 ? null : (input.method ?? "cash");

  // tax and delivery belong to the buy price of the goods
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
  const [discounted, expiring] = [lines.some((line) => line.discount > 0), lines.some((line) => line.expiry !== null)];
  card.table = {
    columns: [
      { label: "Product", number: false }, { label: "Quantity", number: true }, { label: "Buy price", number: true },
      ...(discounted ? [{ label: "Discount", number: true }] : []), ...(expiring ? [{ label: "Expires", number: false }] : []), { label: "Amount", number: true },
    ],
    rows: lines.map((line) => [
      line.product === null ? `${line.name} (new)` : line.name, `${qty(line.qty)} ${line.unit}`, money(line.price, currency),
      ...(discounted ? [line.discount === 0 ? "—" : money(line.discount, currency)] : []),
      ...(expiring ? [line.expiry === null ? "—" : shortDay(line.expiry)] : []), money(line.net, currency),
    ]),
    more: 0,
  };
  const billNo = clean(input.bill_no, 40);
  if (billNo !== null) card.lines.push({ label: "Bill number", value: billNo });
  card.lines.push({ label: "Day", value: shortDay(input.date) });
  if (extraCost > 0 || tax > 0) card.lines.push({ label: "Goods", value: money(subtotal, currency) });
  if (extraCost > 0) card.lines.push({ label: "Delivery and other cost", value: money(extraCost, currency) });
  if (tax > 0) card.lines.push({ label: "Tax", value: money(tax, currency) });
  card.lines.push({ label: "Paid now", value: method === null ? money(0, currency) : `${money(paid, currency)} (${method})` });
  if (total > paid) card.lines.push({ label: "On credit", value: money(total - paid, currency) });
  const after = roundMoney(weOwe(seller) + total - paid);
  card.lines.push({ label: `We owe ${seller.name}`, value: moved(weOwe(seller), after, currency) });
  card.total = { label: "Total", value: money(total, currency) };

  const { rows: twice } = await desk.shop.purchaseTwice({ person: seller.id, bill_no: billNo, day: input.date, total });
  for (const other of twice) {
    card.warnings.push(`This bill may be entered already: purchase ${other.no} of ${shortDay(other.day)} has the same ${other.same_number ? "bill number" : "total"}.`);
  }
  const told = new Set<string>();
  for (const [i, line] of lines.entries()) {
    if (told.has(line.key)) continue;
    told.add(line.key);
    const cost = costs[i]!;
    const last = line.product?.cost ?? null;
    if (last !== null && last > 0 && Math.abs(cost - last) / last >= JUMP) {
      card.warnings.push(`${line.name}: the buy price is ${money(cost, currency)} per ${line.base_unit} now, last time it was ${money(last, currency)}.`);
    }
    const { retail, wholesale } = line.product ?? line.fresh!;
    if (retail === null && wholesale === null) card.warnings.push(`${line.name} has no selling price yet.`);
    for (const [what, selling] of [["retail", retail], ["wholesale", wholesale]] as const) {
      if (selling !== null && selling < cost) card.warnings.push(`${line.name}: the ${what} price ${money(selling, currency)} is below the buy price ${money(cost, currency)}.`);
    }
    if (line.expiry !== null && line.expiry <= input.date) card.warnings.push(`${line.name} expired on ${shortDay(line.expiry)}.`);
    if (line.product === null) {
      const near = (await desk.shop.findProducts(line.name, 1)).rows[0];
      if (near !== undefined && near.match >= 0.8) card.warnings.push(`${line.name} is entered as a new product, and one with a similar name is already there: ${near.name}.`);
    }
  }
  return {
    payload: {
      person_id: seller.id, balance: seller.balance, person_rev: seller.rev, bill_no: billNo, date: input.date,
      items: lines.map((line, i) => ({
        id: line.product?.id ?? null, new: line.fresh, name: line.name, rev: line.product?.rev ?? null, qty: line.qty, unit: line.unit, base_qty: line.base,
        price: line.price, discount: line.discount, net: line.net, value: values[i]!, cost: costs[i]!, expiry: line.expiry,
      })),
      subtotal, extra_cost: extraCost, tax, total, paid, method, file_id: input.file_id, note: null,
    },
    card,
    facts: { supplier: seller.name, total, paid, on_credit: roundMoney(total - paid), we_owe_after: after, new_products: fresh.map((line) => line.name) },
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
  const items: { item_id: string; qty: number; unit: string; base_qty: number; value: number }[] = [];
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
      items.push({ item_id: line.id, qty: count, unit, base_qty: base, value });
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
  card.lines.push({ label: "From purchase", value: numbers(old) });
  const after = roundMoney(weOwe(old.person) - total);
  card.lines.push({ label: `We owe ${old.person.name}`, value: moved(weOwe(old.person), after, currency) });
  if (after < 0) card.warnings.push(`${old.person.name} owes the shop ${money(-after, currency)} then. It counts for the next bill.`);
  if (old.extra_cost > 0) card.warnings.push("The delivery cost of the bill does not come back.");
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
  if (reason === null) return problem("missing_reason", "A cancellation needs a reason.", "Ask why.");
  const products = await productsOf(desk, old.items.map((item) => item.product_id));
  const leaves = new Map<string, { name: string; base: number }>();
  for (const item of old.items) leaves.set(item.product_id, { name: item.name, base: roundQty((leaves.get(item.product_id)?.base ?? 0) + item.base_qty) });
  const card = emptyCard("Cancel this supplier bill?", old.person.name);
  card.lines.push({ label: "Purchase", value: numbers(old) }, { label: "Day", value: shortDay(old.day) }, { label: "Reason", value: reason });
  card.table = {
    columns: [{ label: "Leaves the stock", number: false }, { label: "Quantity", number: true }, { label: "In stock", number: true }],
    rows: [...leaves].map(([id, { name, base }]) => [name, `${qty(base)} ${products.get(id)?.base_unit ?? "piece"}`, stockChange(products.get(id), base)]), more: 0,
  };
  for (const [id, { name, base }] of leaves) {
    const product = products.get(id);
    if (product !== undefined && product.stock < base) {
      card.warnings.push(`${name}: a part of these goods is not in stock any more. The stock is ${qty(product.stock - base)} ${product.base_unit} until the right bill is entered.`);
    }
  }
  const after = roundMoney(weOwe(old.person) - old.total + old.paid_now);
  card.lines.push({ label: `We owe ${old.person.name}`, value: moved(weOwe(old.person), after, currency) });
  if (old.paid_now > 0) card.warnings.push(`${money(old.paid_now, currency)} were paid with this bill and are recorded as given back.`);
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
    { label: "We owe", value: moved(before, after, currency) },
  );
  if (note !== null) card.lines.push({ label: "Note", value: note });
  if (after < 0) card.warnings.push(`This is ${money(Math.min(amount, -after), currency)} more than we owe ${seller.name}. It stays as an advance.`);
  return {
    payload: { person_id: seller.id, balance: seller.balance, amount, method: input.method, date: input.date, note },
    card,
    facts: { name: seller.name, amount, we_owed_before: before, we_owe_after: after },
  };
}
