import { emptyCard, METHOD_NAMES, upper, type Card, type Cell } from "./cards.js";
import type { DayClosingInput, ExpenseCancelInput, ExpenseInput, ExpensesInput, MoneyMoveInput, OwnerMoneyInput } from "./inputs.js";
import { isProblem, problem, type Problem } from "./problems.js";
import { isDay, monthName, shortDay } from "./rules/dates.js";
import { money, roundMoney } from "./rules/money.js";
import { clean, NO_DAY, orNull, squash } from "./salesWork.js";
import type { MoneyAccount } from "./store.js";
import type { Desk, WorkedOut } from "./workOut.js";

/** The cards of expenses, money between accounts, money of the owner and counted money. */

const TOO_SMALL = problem("wrong_amount", "This amount is too small.", "Ask for the amount.");
const NO_ACCOUNT = problem("not_found", "This account is not in the shop.", "Call get_balances and use an account_id from its answer.");

export const accountOf = async (desk: Desk, method: string): Promise<MoneyAccount> =>
  (await desk.shop.balances()).accounts.find((account) => account.method === method)!;

/** What is in the account after money came or went on this day. A later count already holds it. */
function afterwards(account: MoneyAccount, day: string, change: number): { before: number | null; after: number | null; counted: boolean } {
  const counted = account.last_count !== null && account.last_count.day > day;
  const { balance } = account;
  return { before: balance, after: balance === null || counted ? balance : roundMoney(balance + change), counted };
}

/** The line with the balance and what has to be said about it. */
export function showBalance(card: Card, account: MoneyAccount, day: string, change: number, currency: string): Record<string, unknown> {
  const { before, after, counted } = afterwards(account, day, change);
  const place = METHOD_NAMES[account.method];
  if (counted) {
    card.warnings.push(`${place} money was counted on ${shortDay(account.last_count!.day)}. Today's money stays the same. The gap of that count changes by ${money(Math.abs(change), currency)}.`);
  } else if (before !== null && after !== null) {
    card.lines.push({ label: `In ${place}`, value: { from: money(before, currency), to: money(after, currency) } });
    if (after < 0 && change < 0) card.warnings.push(`dYna shows only ${money(before, currency)} in ${place}. Some money that came in may not be saved.`);
  }
  return before === null ? { balance_known: false } : { balance_before: before, balance_after: after };
}

export async function expense(input: ExpenseInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  if (!isDay(input.date)) return NO_DAY;
  const amount = roundMoney(input.amount);
  if (amount <= 0) return TOO_SMALL;
  const said = squash(input.category).slice(0, 40).trim();
  if (said === "") return problem("missing_kind", "Write what the expense is, like rent.", "Ask what the money was for.");
  const [account, that] = await Promise.all([
    accountOf(desk, input.method), desk.shop.expenses({ from: input.date, to: input.date, category: said, limit: 50, offset: 0 }),
  ]);
  // one thing keeps one name
  const category = that.used.find((kind) => kind.toLowerCase() === said.toLowerCase()) ?? upper(said);
  const note = clean(input.note, 300);
  const card = emptyCard("Save this expense?", category);
  card.lines.push({ label: "Day", value: shortDay(input.date) }, { label: "Paid by", value: METHOD_NAMES[input.method] });
  const facts = showBalance(card, account, input.date, -amount, currency);
  if (note !== null) card.lines.push({ label: "Note", value: note });
  card.total = { label: "Amount", value: money(amount, currency) };
  const twin = that.rows.find((row) => !row.cancelled && row.amount === amount);
  const same = that.rows.filter((row) => !row.cancelled && row.category.toLowerCase() === category.toLowerCase());
  if (twin !== undefined) card.warnings.push(`Maybe saved before: expense ${twin.no} of ${shortDay(twin.day)} has the same type and amount.`);
  return {
    payload: { category, amount, account_id: account.id, balance: account.balance, date: input.date, note },
    card,
    facts: { kind: category, amount, ...facts,
      ...(same.length === 0 ? {} : { saved_before_on_this_day: same.slice(0, 5).map((row) => ({ expense_no: row.no, amount: row.amount })), if_this_corrects_one: "when the person corrects the amount of one of these, call prepare_expense_cancel for it now too; otherwise both count" }),
      other_kinds_in_use: that.used.filter((kind) => kind !== category).slice(0, 20) },
  };
}

/** Several costs that were said together: one card, one Allow, each an expense of its own. */
export async function expenses(input: ExpensesInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  if (input.items.length === 0) return problem("empty", "Write at least one cost.", "Ask what was paid.");
  const card = emptyCard("Save these expenses?");
  const items: { balance: number | null; account_id: string; amount: number; category: string }[] = [];
  const days = [...new Set(input.items.map((item) => item.date))], methods = [...new Set(input.items.map((item) => item.method))];
  const out = new Map<string, number>();
  const rows: Cell[][] = [];
  for (const item of input.items) {
    const one = await expense(item, desk);
    if (isProblem(one)) return one;
    const payload = one.payload as (typeof items)[number];
    const gone = out.get(payload.account_id) ?? 0;
    // each one is saved after the one before it
    const account = await accountOf(desk, item.method);
    const counted = account.last_count !== null && account.last_count.day > item.date;
    items.push({ ...payload, balance: payload.balance === null ? null : roundMoney(payload.balance - gone) });
    if (!counted) out.set(payload.account_id, roundMoney(gone + payload.amount));
    rows.push([payload.category, ...(days.length > 1 ? [shortDay(item.date)] : []), ...(methods.length > 1 ? [METHOD_NAMES[item.method]] : []), money(payload.amount, currency)]);
    for (const warning of one.card.warnings) if (warning.startsWith("Maybe saved before")) card.warnings.push(`${payload.category}: ${warning.charAt(0).toLowerCase()}${warning.slice(1)}`);
    if (item.note !== null && clean(item.note, 300) !== null) card.lines.push({ label: `Note, ${payload.category}`, value: clean(item.note, 300)! });
  }
  if (days.length === 1) card.lines.unshift({ label: "Day", value: shortDay(days[0]!) });
  if (methods.length === 1) card.lines.push({ label: "Paid by", value: METHOD_NAMES[methods[0]!] });
  const facts: Record<string, unknown> = {};
  for (const method of methods) {
    const sum = roundMoney(input.items.filter((item) => item.method === method).reduce((all, item) => all + roundMoney(item.amount), 0));
    facts[method] = showBalance(card, await accountOf(desk, method), days.at(-1)!, -sum, currency);
  }
  card.table = { columns: [{ label: "Expense", number: false }, ...(days.length > 1 ? [{ label: "Day", number: false }] : []), ...(methods.length > 1 ? [{ label: "Paid by", number: false }] : []), { label: "Amount", number: true }], rows, more: 0 };
  const total = roundMoney(items.reduce((all, item) => all + item.amount, 0));
  card.total = { label: "Total", value: money(total, currency) };
  return { payload: { items }, card, facts: { expenses: items.length, total, ...facts, repeats: "nothing repeats by itself: next month these costs are written again" } };
}

export async function expenseCancel(input: ExpenseCancelInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  const old = await orNull(desk.shop.expense(input.expense_no));
  if (old === null) return problem("not_found", "There is no expense with this number.", "Look for it with list_expenses.");
  if (old.cancelled) return problem("is_cancelled", `Expense ${old.no} was cancelled already.`, "Say so. Nothing more has to be done with it.");
  const reason = clean(input.reason, 200);
  if (reason === null) return problem("missing_reason", "Write why you cancel.", "Ask why.");
  const account = await accountOf(desk, old.method);
  const { staff } = old;
  const who = staff === null ? null : (await desk.shop.staff({ employee: staff.employee_id, from: old.day, to: old.day, today: old.day })).rows[0];
  if (staff?.is === "advance" && who !== undefined && who !== null && who.advance_open < old.amount) {
    return problem("advance_used", `This advance of ${staff.name} is already cut from a salary.`, "Say so. The salary has to be cancelled first, on the page Staff & salary.");
  }
  const card = emptyCard("Cancel this expense?", old.category);
  card.lines.push(
    { label: "Expense", value: String(old.no) }, { label: "Day", value: shortDay(old.day) },
    ...(old.note === null ? [] : [{ label: "Note", value: old.note }]), { label: "Reason", value: reason },
  );
  if (staff !== null) {
    card.warnings.push(staff.is === "advance" ? `The advance of ${staff.name} is cancelled with it.`
      : `The salary of ${staff.name} for ${monthName(staff.month!)} is also cancelled. Its advance is not cut now.`);
  }
  // counted later on the same day: that count holds it as well
  const day = old.in_balance ? old.day : "0000-01-01";
  const facts = showBalance(card, account, day, old.amount, currency);
  card.total = { label: "Amount", value: money(old.amount, currency) };
  return { payload: { expense_no: old.no, reason, balance: account.balance }, card, facts: { expense_no: old.no, kind: old.category, amount: old.amount, ...facts } };
}

export async function moneyMove(input: MoneyMoveInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  if (!isDay(input.date)) return NO_DAY;
  const amount = roundMoney(input.amount);
  if (amount <= 0) return TOO_SMALL;
  const { accounts } = await desk.shop.balances();
  const [from, to] = [input.from_id, input.to_id].map((id) => accounts.find((account) => account.id === id));
  if (from === undefined || to === undefined) return NO_ACCOUNT;
  if (from.id === to.id) return problem("same_account", "The money has to go to another account.", "Ask from where and to where.");
  const note = clean(input.note, 300);
  const card = emptyCard("Move this money?", `${upper(METHOD_NAMES[from.method])} to ${METHOD_NAMES[to.method]}`);
  card.lines.push({ label: "Day", value: shortDay(input.date) });
  const left = showBalance(card, from, input.date, -amount, currency);
  const right = showBalance(card, to, input.date, amount, currency);
  if (note !== null) card.lines.push({ label: "Note", value: note });
  card.total = { label: "Amount", value: money(amount, currency) };
  return {
    payload: { from_id: from.id, to_id: to.id, from_balance: from.balance, to_balance: to.balance, amount, date: input.date, note },
    card,
    facts: { amount, from: { account: from.method, ...left }, to: { account: to.method, ...right } },
  };
}

export async function ownerMoney(input: OwnerMoneyInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  if (!isDay(input.date)) return NO_DAY;
  const amount = roundMoney(input.amount);
  if (amount <= 0) return TOO_SMALL;
  const account = await accountOf(desk, input.method);
  const note = clean(input.note, 300);
  const comes = input.kind === "in";
  const card = emptyCard(comes ? "Save money the owner puts in?" : "Save money the owner takes out?");
  card.lines.push({ label: "Day", value: shortDay(input.date) }, { label: comes ? "Goes to" : "Comes from", value: METHOD_NAMES[input.method] });
  const facts = showBalance(card, account, input.date, comes ? amount : -amount, currency);
  if (note !== null) card.lines.push({ label: "Note", value: note });
  card.lines.push({ label: "Profit", value: "no change" });
  card.total = { label: "Amount", value: money(amount, currency) };
  return {
    payload: { kind: input.kind, account_id: account.id, balance: account.balance, amount, date: input.date, note },
    card,
    facts: { direction: input.kind, amount, ...facts, changes_the_profit: false },
  };
}

export async function dayClosing(input: DayClosingInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  if (!isDay(input.date)) return NO_DAY;
  if (Date.parse(`${input.date}T00:00:00Z`) > Date.now() + 86_400_000) {
    return problem("wrong_dates", "This date is in the future.", "Ask which day is meant.");
  }
  const counted = roundMoney(input.counted);
  const account = await accountOf(desk, input.method);
  const { accounts: [then] } = await desk.shop.cashBook(account.id, input.date, input.date, 1);
  const expected = then?.closing ?? null;
  const difference = expected === null ? null : roundMoney(counted - expected);
  const [cash, place] = [input.method === "cash", METHOD_NAMES[input.method]];
  const card = emptyCard(cash ? "Close the day?" : "Save this money?", cash ? shortDay(input.date) : upper(place));
  if (!cash) card.lines.push({ label: "Day", value: shortDay(input.date) });
  card.lines.push({ label: "In dYna", value: expected === null ? "not counted before" : money(expected, currency) });
  if (difference !== null) {
    card.lines.push({ label: "Gap", value: difference === 0 ? "none" : `${money(Math.abs(difference), currency)} ${difference < 0 ? "missing" : "too much"}` });
  }
  const note = clean(input.note, 300);
  if (note !== null) card.lines.push({ label: "Note", value: note });
  card.total = { label: cash ? "Counted" : "Balance", value: money(counted, currency) };
  const last = account.last_count;
  if (last !== null && last.day === input.date) {
    card.warnings.push(`Already counted on that day: ${money(last.counted, currency)}. Now the new count will be used.`);
  } else if (last !== null && last.day > input.date) {
    card.warnings.push(`${place} money was counted again on ${shortDay(last.day)}. Today's money stays the same.`);
  }
  return {
    payload: { account_id: account.id, date: input.date, counted, expected, note },
    card,
    facts: {
      account: input.method, counted, first_count_ever: expected === null,
      ...(difference === null ? {} : { record_says: expected, difference: Math.abs(difference), is: difference === 0 ? "equal" : difference < 0 ? "money is missing" : "too much money" }),
    },
  };
}
