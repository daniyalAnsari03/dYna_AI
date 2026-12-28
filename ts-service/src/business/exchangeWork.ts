import { emptyCard } from "./cards.js";
import type { ExchangeInput } from "./inputs.js";
import { isProblem, problem, type Problem } from "./problems.js";
import { money, roundMoney, roundQty } from "./rules/money.js";
import { shortDay } from "./rules/dates.js";
import { moved, orNull, sale, saleReturn } from "./salesWork.js";
import type { Desk, WorkedOut } from "./workOut.js";

/**
 * Goods back and other goods out in one card. It is the ordinary return and the
 * ordinary sale, saved together: both cards are worked out here, the second one
 * with the stock and the balance that the first one leaves.
 */
export async function exchange(input: ExchangeInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  const old = await orNull(desk.shop.sale(input.sale_no));
  const person = old?.person ?? null;
  const goods = { sale_no: input.sale_no, items: input.back, note: input.note, date: input.date };
  const back = await saleReturn({ ...goods, refund: person === null ? input.method : "credit" }, desk);
  if (isProblem(back) || old === null) return back;
  const value = back.payload.total as number;
  const returned = back.payload.items as { item_id: string; base_qty: number }[];

  const came = new Map<string, number>();
  for (const item of returned) {
    const product = old.items.find((line) => line.id === item.item_id)!.product_id;
    came.set(product, roundQty((came.get(product) ?? 0) + item.base_qty));
  }
  /** the shop as it is when the goods are back; off: what the customer owes less */
  const after = (off: number): Desk => ({
    ...desk,
    shop: {
      ...desk.shop,
      products: async (ids) => (await desk.shop.products(ids)).map((product) => ({ ...product, stock: roundQty(product.stock + (came.get(product.id) ?? 0)) })),
      person: async (...asked) => {
        const found = await desk.shop.person(...asked);
        return { ...found, balance: roundMoney(found.balance - off) };
      },
    },
  });
  const out = (paid: number | null) => ({
    person_id: person?.id ?? null, price_kind: old.price_kind ?? ("retail" as const), items: input.out, sets: input.sets, bill_discount: null, paid, method: input.method, due_on: null, date: input.date, note: input.note,
  });
  if (input.out.length === 0 && (input.sets ?? []).length === 0) return problem("nothing_out", "Choose what goes out.", "Ask what the customer takes instead. When nothing goes out, it is a return: use prepare_sale_return.");
  if (person === null && input.settle === "credit") return problem("needs_customer", "This sale has no customer, so the difference must be paid now.", "Ask how the difference is paid.");

  // with a name the values are set against each other; the money of a sale without one goes out and comes in
  const first = await sale(out(person === null ? null : 0), after(person === null ? 0 : value));
  if (isProblem(first)) return first;
  const total = first.payload.total as number;
  const diff = roundMoney(total - value);
  const cash = input.settle === "money" && diff !== 0;
  let halves = { back, sale: first };
  if (person !== null && cash && diff > 0) {
    const paid = await sale(out(diff), after(value));
    if (isProblem(paid)) return paid;
    halves = { back, sale: paid };
  } else if (person !== null && cash) {
    const [refund, paid] = [await saleReturn({ ...goods, refund: input.method }, desk), await sale(out(null), after(0))];
    if (isProblem(refund)) return refund;
    if (isProblem(paid)) return paid;
    halves = { back: refund, sale: paid };
  }

  const card = emptyCard("Save this exchange?", person?.name ?? null);
  const rows = (made: WorkedOut, sign: string) => (made.card.table?.rows ?? []).map((row) => [row[0]!, row[1]!, row.at(-1) === "" ? "" : `${sign}${String(row.at(-1))}`]);
  const less = (made: WorkedOut) => rows(made, "-").map(([name, ...rest]) => [`Back: ${String(name)}`, ...rest]);
  card.table = {
    columns: [{ label: "Product", number: false }, { label: "Quantity", number: true }, { label: "Amount", number: true }],
    rows: [...less(halves.back), ...rows(halves.sale, "").map(([name, ...rest]) => [String(name).startsWith("· ") ? name! : `Out: ${String(name)}`, ...rest])], more: 0,
  };
  card.lines.push(
    { label: "From sale", value: String(old.no) }, { label: "Day", value: shortDay(input.date) },
    { label: "Comes back", value: money(value, currency) }, { label: "Goes out", value: money(total, currency) },
  );
  const balance = person === null ? null : roundMoney(person.balance + (cash ? 0 : diff));
  if (person !== null && balance !== null && balance !== person.balance) card.lines.push({ label: `Balance of ${person.name}`, value: moved(person.balance, balance, currency) });
  card.lines.push(...halves.sale.stock ?? []);
  if (cash) card.lines.push({ label: diff > 0 ? "Paid by" : "Given back by", value: input.method });
  if (input.note !== null && input.note.trim() !== "") card.lines.push({ label: "Note", value: input.note.trim() });
  const label = diff === 0 ? "Nothing to pay" : diff > 0 ? (cash ? "Customer pays" : "Added to the open amount") : cash ? "Give back" : "Taken off the open amount";
  card.total = { label, value: money(Math.abs(diff), currency) };
  if (cash && diff < 0 && old.open > 0) card.warnings.push(`${money(old.open, currency)} of sale ${old.no} is not paid yet. Maybe take the difference off that.`);
  card.warnings.push(...halves.sale.card.warnings);
  return {
    payload: { back: halves.back.payload, sale: halves.sale.payload },
    card,
    facts: { of_sale: old.no, comes_back: value, goes_out: total, [label.toLowerCase().replaceAll(" ", "_")]: Math.abs(diff), ...(balance === null ? {} : { balance_after: balance }) },
  };
}
