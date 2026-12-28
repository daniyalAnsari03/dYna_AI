import type { Desk, Extra, WorkedOut } from "./workOut.js";
import { emptyCard, money } from "./cards.js";
import type { PaymentCancelInput, PersonArchiveInput, SaleDueInput } from "./inputs.js";
import { type Problem, problem } from "./problems.js";
import { isDay, shortDay } from "./rules/dates.js";
import { clean, moved, NO_DAY, NO_PERSON, orNull } from "./salesWork.js";
import { weOwe } from "./store.js";

/** The day the rest of a sale is paid, a payment written wrong, and a name that leaves the list. */

export async function saleDue(input: SaleDueInput, desk: Desk, _extra: Extra): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  if (input.due_on !== null && !isDay(input.due_on)) return NO_DAY;
  const sale = await orNull(desk.shop.sale(input.sale_no));
  if (sale === null || sale.kind !== "sale") return problem("not_found", "There is no sale with this number.", "Look for it with list_sales.");
  if (sale.cancelled) return problem("is_cancelled", `Sale ${sale.no} was cancelled.`, "Say so.");
  if (sale.open <= 0) return problem("is_paid", `Sale ${sale.no} is paid. Nothing is open.`, "Say so.");
  if (sale.due_on === input.due_on) return problem("same", sale.due_on === null ? "No day is written on this sale." : `This day is on the sale already: ${shortDay(sale.due_on)}.`, "Say so.");
  const said = (day: string | null) => (day === null ? "No day" : shortDay(day));
  const card = emptyCard("Save this payment day?", sale.person?.name ?? null);
  card.lines.push(
    { label: "Sale", value: String(sale.no) }, { label: "Still to pay", value: money(sale.open, currency) },
    { label: "Pays the rest on", value: sale.due_on === null ? said(input.due_on) : { from: said(sale.due_on), to: said(input.due_on) } },
  );
  if (input.due_on !== null && input.due_on < input.date) card.warnings.push("This day is over already.");
  return { payload: { sale_no: sale.no, due_on: input.due_on, before: sale.due_on }, card, facts: { sale_no: sale.no, customer: sale.person?.name ?? null, still_to_pay: sale.open, due_on: input.due_on } };
}

export async function paymentCancel(input: PaymentCancelInput, desk: Desk, _extra: Extra): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  const reason = clean(input.reason, 200);
  if (reason === null) return problem("missing_reason", "Write why you cancel.", "Ask why.");
  const person = await orNull(desk.shop.person(input.person_id));
  if (person === null) return NO_PERSON;
  const { rows } = await desk.shop.payments(person.id, input.amount, input.day);
  if (rows.length === 0) {
    return problem("not_found", `There is no such payment of ${person.name}.`, "Money that came together with a bill belongs to that bill: a wrong bill is cancelled as a whole. Otherwise read the money history and name the payments that are there.");
  }
  const one = rows[0]!;
  if (rows.some((row) => row.amount !== one.amount || row.day !== one.day || row.method !== one.method)) {
    return problem("which_payment", `Which payment of ${person.name}? ${rows.map((row) => `${money(row.amount, currency)} (${row.method}) on ${shortDay(row.day)}`).join("; ")}.`, "Name these payments and ask which one.");
  }
  const buys = person.kind === "customer";
  const after = person.balance + (buys ? one.amount : -one.amount);
  const card = emptyCard("Cancel this payment?", person.name);
  card.lines.push(
    { label: buys ? "Received" : "Paid", value: `${money(one.amount, currency)} (${one.method})` }, { label: "Day", value: shortDay(one.day) }, { label: "Reason", value: reason },
    { label: buys ? "Balance" : "We have to pay", value: buys ? moved(person.balance, after, currency) : moved(weOwe(person), weOwe({ ...person, balance: after }), currency) },
  );
  return {
    payload: { payment_id: one.id, person_id: person.id, balance: person.balance, reason, date: input.date }, card,
    facts: { name: person.name, amount: one.amount, balance_before: buys ? person.balance : weOwe(person), balance_after: buys ? after : weOwe({ ...person, balance: after }) },
  };
}

export async function personArchive(input: PersonArchiveInput, desk: Desk, _extra: Extra): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  const person = await orNull(desk.shop.person(input.person_id));
  if (person === null) return NO_PERSON;
  const buys = person.kind === "customer";
  if (person.balance !== 0) {
    const open = person.balance > 0 ? `${person.name} still has to pay ${money(person.balance, currency)}` : `${money(-person.balance, currency)} is still open for ${person.name}`;
    return problem("money_open", `${open}. The name stays until the balance is 0.`, "Say this and name the amount.");
  }
  if (buys) {
    const [orders, given] = await Promise.all([
      desk.shop.orders({ kind: "order", state: "open", person: person.id, today: input.date, limit: 5, offset: 0 }),
      desk.shop.given({ state: "open", person: person.id, limit: 5, offset: 0 }),
    ]);
    if (orders.total > 0) return problem("order_open", `${person.name} has an open order: ${orders.rows.map((row) => row.no).join(", ")}.`, "Say so. The order is delivered or cancelled first.");
    if (given.total > 0) return problem("goods_out", `${person.name} still has goods to show.`, "Say so. These goods come back or are sold first.");
  }
  const card = emptyCard(buys ? "Remove this customer from the list?" : "Remove this supplier from the list?", person.name);
  card.lines.push(...(person.phone === null ? [] : [{ label: "Phone", value: person.phone }]), { label: "Old bills and money history", value: "Stay" });
  return { payload: { person_id: person.id }, card, facts: { name: person.name, is: person.kind } };
}
