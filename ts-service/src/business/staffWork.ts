import { emptyCard, METHOD_NAMES, type Card, type Cell } from "./cards.js";
import type { AttendanceInput, EmployeeInput, GstInput, SalaryCancelInput, SalaryInput, StaffAdvanceInput } from "./inputs.js";
import { accountOf, showBalance } from "./moneyWork.js";
import { problem, type Problem } from "./problems.js";
import { isDay, isMonth, monthName, shortDay } from "./rules/dates.js";
import { money, qty, round, roundMoney, roundQty } from "./rules/money.js";
import { clean, NO_DAY, orNull, phoneWarning, squash } from "./salesWork.js";
import type { AttendanceState, Employee, SalarySheet } from "./store.js";
import type { Desk, WorkedOut } from "./workOut.js";

/** The cards of staff, attendance, advances, salaries and the GST rate. */

export const STATE_NAMES: Record<AttendanceState, string> = { present: "Present", absent: "Absent", half: "Half day", leave: "Leave" };
const NO_WORKER = problem("not_found", "This person is not in the staff list.", "Call list_attendance and use an employee_id from its answer.");
const NO_MONTH = problem("wrong_dates", "This month does not exist.", "Work the month out again from today's date in the facts.");
const TOO_SMALL = problem("wrong_amount", "This amount is too small.", "Ask for the amount.");

const utcToday = () => new Date().toISOString().slice(0, 10);
/** Where the shop is, the next day may have begun already. */
const todayFor = (day: string) => (day === new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) ? day : utcToday());
const worker = async (desk: Desk, id: string, from: string, to = from): Promise<Employee | null> =>
  (await desk.shop.staff({ employee: id, from, to, today: to })).rows[0] ?? null;

/** "1 to 4, 9 and 12 Jun 2026" is hard to read when it is long, so a long list is only counted. */
export function daysText(days: readonly string[]): string {
  if (days.length === 0) return "none";
  return days.length <= 5 ? days.map(shortDay).join(", ") : `${days.length} days`;
}

export async function employee(input: EmployeeInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  if (!isDay(input.started_on) || (input.left_on !== null && !isDay(input.left_on))) return NO_DAY;
  if (input.left_on !== null && input.left_on < input.started_on) return problem("wrong_dates", "The last day is before the first day.", "Ask for the days again.");
  const { rows } = await desk.shop.staff({ employee: null, from: input.started_on, to: input.started_on, today: input.started_on });
  const old = input.employee_id === null ? null : rows.find((row) => row.id === input.employee_id);
  if (old === undefined) return NO_WORKER;
  if (old !== null && input.rev !== old.rev) return problem("changed", `${old.name} was changed. Open it again.`, "Open it again.");
  const name = squash(input.name).slice(0, 80).trim();
  if (name === "") return problem("missing_name", "A person needs a name.", "Ask for the name.");
  if (rows.some((row) => row.id !== old?.id && row.left_on === null && row.name.toLowerCase() === name.toLowerCase())) {
    return problem("name_taken", `${name} is in the list already. Add something that tells the two apart.`, "Ask what tells the two apart.");
  }
  const salary = roundMoney(input.salary);
  if (salary <= 0) return problem("wrong_amount", "The salary has to be more than zero.", "Ask for the salary of one month.");
  const next = { phone: clean(input.phone, 30), job: clean(input.job, 60) };
  const card = emptyCard(old === null ? "Save this person?" : "Save these changes?", old?.name ?? name);
  const day = (value: string | null | undefined) => (value === null || value === undefined ? "—" : shortDay(value));
  const lines: [string, string, string][] = [
    ["Name", old?.name ?? "—", name], ["Work", old?.job ?? "—", next.job ?? "—"], ["Phone", old?.phone ?? "—", next.phone ?? "—"],
    ["Salary for one month", old === null ? "—" : money(old.salary, currency), money(salary, currency)],
    ["First day", day(old?.started_on), shortDay(input.started_on)], ["Last day", day(old?.left_on), day(input.left_on)],
  ];
  for (const [label, from, to] of lines) {
    if (old === null) {
      if (label !== "Name" && to !== "—") card.lines.push({ label, value: to });
    } else if (from !== to) card.lines.push({ label, value: { from, to } });
  }
  if (old !== null && card.lines.length === 0) return problem("no_change", `Nothing changes for ${old.name}.`, "Say that it is already like this.");
  if (next.phone !== (old?.phone ?? null)) card.warnings.push(...phoneWarning(next.phone));
  if (input.left_on !== null && old !== null && old.advance_open > 0) card.warnings.push(`${money(old.advance_open, currency)} advance is not cut yet.`);
  return {
    payload: { id: old?.id ?? null, rev: old?.rev ?? null, name, ...next, salary, started_on: input.started_on, left_on: input.left_on },
    card, facts: { name, new: old === null },
  };
}

export async function attendance(input: AttendanceInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { date } = input;
  if (!isDay(date)) return NO_DAY;
  if (Date.parse(`${date}T00:00:00Z`) > Date.now() + 86_400_000) return problem("wrong_dates", "This day has not come yet.", "Ask which day is meant.");
  const staff = new Map((await desk.shop.staff({ employee: null, from: date, to: date, today: date })).rows.map((row) => [row.id, row]));
  const card = emptyCard("Save this attendance?", shortDay(date));
  const rows: Cell[][] = [];
  const items: { id: string; state: AttendanceState; was: AttendanceState | null }[] = [];
  const done = new Set<string>();
  let corrected = 0;
  for (const { employee_id, state } of input.items) {
    const who = staff.get(employee_id);
    if (who === undefined) return NO_WORKER;
    if (done.has(who.id)) return problem("twice", `${who.name} is in the list twice.`, "Send every person once.");
    done.add(who.id);
    if (date < who.started_on || (who.left_on !== null && date > who.left_on)) {
      return problem("not_here", `${who.name} did not work here on ${shortDay(date)}: ${date < who.started_on ? `first day ${shortDay(who.started_on)}` : `last day ${shortDay(who.left_on!)}`}.`, "Tell the person. The days can be changed on the page Staff & salary.");
    }
    const was = who.days[date] ?? null;
    if (was === state) continue;
    items.push({ id: who.id, state, was });
    rows.push([who.name, was === null ? STATE_NAMES[state] : { from: STATE_NAMES[was], to: STATE_NAMES[state] }]);
    if (was !== null) corrected += 1;
    if (who.salaries.some((paid) => paid.month === date.slice(0, 7))) {
      card.warnings.push(`${who.name} salary for ${monthName(date.slice(0, 7))} is already paid. This does not change it.`);
    }
  }
  if (items.length === 0) return problem("no_change", "This is already saved.", "Say that it is already saved.");
  card.table = { columns: [{ label: "Name", number: false }, { label: "Attendance", number: false }], rows, more: 0 };
  const open = [...staff.values()].filter((row) => !done.has(row.id) && row.missing.length > 0).map((row) => row.name);
  return {
    payload: { date, items }, card,
    facts: { day: date, people: items.length, corrected, ...(open.length === 0 ? {} : { still_without_an_entry_on_this_day: open.slice(0, 30) }) },
  };
}

export async function staffAdvance(input: StaffAdvanceInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  if (!isDay(input.date)) return NO_DAY;
  const amount = roundMoney(input.amount);
  if (amount <= 0) return TOO_SMALL;
  const [who, account] = await Promise.all([worker(desk, input.employee_id, input.date), accountOf(desk, input.method)]);
  if (who === null) return NO_WORKER;
  const card = emptyCard("Save this advance?", who.name);
  const after = roundMoney(who.advance_open + amount);
  card.lines.push(
    { label: "Day", value: shortDay(input.date) }, { label: "Paid by", value: METHOD_NAMES[input.method] },
    { label: "Advance not cut yet", value: { from: money(who.advance_open, currency), to: money(after, currency) } },
  );
  const facts = showBalance(card, account, input.date, -amount, currency);
  const note = clean(input.note, 200);
  if (note !== null) card.lines.push({ label: "Note", value: note });
  card.total = { label: "Advance", value: money(amount, currency) };
  if (after > who.salary) card.warnings.push(`Then the advance is more than 1 month salary (${money(who.salary, currency)}).`);
  if (who.left_on !== null) card.warnings.push(`${who.name} has a last day of work: ${shortDay(who.left_on)}.`);
  return {
    payload: { employee_id: who.id, amount, open: who.advance_open, account_id: account.id, balance: account.balance, date: input.date, note },
    card,
    facts: { name: who.name, amount, open_advances_after: after, taken_off: "from the next salary, by the app", ...facts },
  };
}

const countText = (count: number) => `${qty(count)} ${count === 1 ? "day" : "days"}`;

/** Why something is taken off, in words the person can check. */
function cutReason(sheet: SalarySheet, how: "days" | "none" | "own", currency: string): object {
  const reasons = [
    ...(sheet.days_not_here > 0 ? [`${countText(sheet.days_not_here)} of the month before the first day or after the last day of work: ${money(sheet.off_not_here, currency)}`] : []),
    ...(sheet.days_absent > 0 ? [`${countText(sheet.days_absent)} absent (a half day counts 0.5): ${money(sheet.off_absent, currency)}`] : []),
  ];
  return {
    why_cut: how === "none" ? "Nothing is cut: the person wants the full salary." : how === "own" ? "The person named the amount."
      : reasons.length === 0 ? "Nothing is cut." : `${reasons.join("; ")}. One day is ${money(sheet.salary / sheet.days, currency)}: ${money(sheet.salary, currency)} by ${sheet.days} days.`,
    ...(how === "days" && reasons.length > 0 ? { decision: "Whether this is cut is the person's decision: by days as here, the full salary, or an amount of their own. Say the reason and offer this." } : {}),
  };
}

/** What the model may say about the salary of a month before it is paid. The card works it out again. */
export function salaryNow(sheet: SalarySheet, currency: string): object {
  if (sheet.paid !== null) {
    const { paid, day, bonus, advance, off_absent, off_not_here } = sheet.paid;
    return { month: sheet.month.slice(0, 7), is_paid: paid, paid_on: day, bonus, advance_taken_off: advance, taken_off_for_absence: off_absent, taken_off_for_days_not_here: off_not_here };
  }
  const advance = Math.min(sheet.advance_open, sheet.earned);
  return {
    month: sheet.month.slice(0, 7), not_paid_yet: true, taken_off_for_absence: sheet.off_absent, ...cutReason(sheet, "days", currency), ...(sheet.off_not_here > 0 ? { taken_off_for_days_not_here: sheet.off_not_here } : {}),
    advance_that_goes_off: advance, to_pay: roundMoney(sheet.earned - advance), holds: "days without an entry and days to come count as worked; an advance goes off only once, with the salary that is paid first",
  };
}

export async function salary(input: SalaryInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  if (!isMonth(input.month)) return NO_MONTH;
  if (!isDay(input.date)) return NO_DAY;
  const month = monthName(input.month);
  const today = todayFor(input.date);
  if (input.month > today.slice(0, 7)) return problem("wrong_dates", `${month} has not begun yet.`, "Ask which month is meant. Money before the salary is an advance: prepare_staff_advance.");
  const [sheet, account] = await Promise.all([orNull(desk.shop.salarySheet(input.employee_id, `${input.month}-01`, today)), accountOf(desk, input.method)]);
  if (sheet === null) return NO_WORKER;
  const { name } = sheet;
  if (sheet.paid !== null) {
    return problem("is_paid", `The salary of ${name} for ${month} is paid already: ${money(sheet.paid.paid, currency)} on ${shortDay(sheet.paid.day)}.`, "Say so. More money for this month is an advance on the next salary.");
  }
  if (sheet.days_not_here >= sheet.days) return problem("not_here", `${name} did not work here in ${month}.`, "Ask which month is meant.");
  if (input.ask_cut === true && sheet.off_absent + sheet.off_not_here > 0) {
    const days = roundQty(sheet.days_absent + sheet.days_not_here);
    const full = money(sheet.salary, currency), less = money(roundMoney(sheet.salary - sheet.off_absent - sheet.off_not_here), currency);
    return problem("cut_not_said", `${name} was away ${countText(days)} in ${month}${sheet.days_not_here > 0 ? " (days before the first or after the last day of work count too)" : ""}. Cut by days, that is ${less}, or give the full ${full}, or cut another amount?`,
      "The person decides this, so there is no card yet. Say the reason and ask this one question.");
  }
  const bonus = roundMoney(input.bonus ?? 0);
  // whether something is taken off is the decision of the person, not of the app
  const how = input.cut?.how ?? "days";
  const own = roundMoney(input.cut?.amount ?? 0);
  if (how === "own" && (input.cut?.amount == null || own < 0 || own > sheet.salary)) return problem("wrong_amount", `The cut must be between ${money(0, currency)} and the salary ${money(sheet.salary, currency)}.`, "Ask how much is cut.");
  const off = how === "none" ? { not_here: 0, absent: 0 } : how === "own" ? { not_here: 0, absent: own } : { not_here: sheet.off_not_here, absent: sheet.off_absent };
  const earned = roundMoney(sheet.salary - off.not_here - off.absent + bonus);
  const advance = Math.min(sheet.advance_open, earned);
  const paid = roundMoney(earned - advance);
  const left = roundMoney(sheet.advance_open - advance);

  const card = emptyCard("Pay this salary?", name);
  card.lines.push({ label: "Month", value: month }, { label: "Salary", value: money(sheet.salary, currency) });
  if (off.not_here > 0) card.lines.push({ label: `Did not work here yet or no longer, ${countText(sheet.days_not_here)}`, value: money(-off.not_here, currency) });
  if (how === "own" && own > 0) card.lines.push({ label: "Cut, your amount", value: money(-own, currency) });
  else if (off.absent > 0) card.lines.push({ label: `Absent, ${countText(sheet.days_absent)}`, value: money(-off.absent, currency) });
  if (how !== "days" && sheet.days_not_here + sheet.days_absent > 0) card.lines.push({ label: "Days away", value: `${countText(roundQty(sheet.days_not_here + sheet.days_absent))}, not cut by days` });
  if (bonus > 0) card.lines.push({ label: "Bonus", value: `+${money(bonus, currency)}` });
  if (advance > 0) card.lines.push({ label: "Advance cut", value: money(-advance, currency) });
  const facts = paid === 0 ? {} : showBalance(card, account, input.date, -paid, currency);
  // the advance is on this card now: what the running month comes to after it, so that it is not taken off twice
  const running = input.month < today.slice(0, 7) && advance > 0 ? await orNull(desk.shop.salarySheet(input.employee_id, `${today.slice(0, 7)}-01`, today)) : null;
  if (paid > 0) card.lines.push({ label: "Paid by", value: METHOD_NAMES[input.method] });
  card.total = { label: "Salary to give", value: money(paid, currency) };
  if (sheet.missing.length > 0) card.warnings.push(`Days not marked: ${daysText(sheet.missing)}. They are counted as present.`);
  if (input.month === today.slice(0, 7) && input.date.slice(8) !== String(sheet.days)) card.warnings.push(`${month} is not finished. The coming days are counted as present.`);
  if (left > 0) card.warnings.push(`${money(left, currency)} advance is left for the next salary.`);
  return {
    payload: {
      employee_id: sheet.employee_id, month: `${input.month}-01`, salary: sheet.salary, cut: how, off_not_here: off.not_here, off_absent: off.absent,
      bonus, advance, paid, account_id: account.id, balance: account.balance, date: input.date,
    },
    card,
    facts: {
      name, month: input.month, salary: sheet.salary, absent_days: sheet.days_absent, taken_off_for_absence: off.absent, ...cutReason(sheet, how, currency),
      ...(sheet.off_not_here > 0 ? { days_not_here_yet_or_no_longer: sheet.days_not_here, taken_off_for_them: off.not_here } : {}),
      bonus, advance_taken_off: advance, advance_that_stays_open: left, to_pay: paid, days_without_attendance: sheet.missing.length, ...facts,
      ...(running !== null && running.paid === null ? { this_month_after_this_card: salaryNow({ ...running, advance_open: left }, currency) } : {}),
    },
  };
}

export async function salaryCancel(input: SalaryCancelInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  if (!isMonth(input.month)) return NO_MONTH;
  const sheet = await orNull(desk.shop.salarySheet(input.employee_id, `${input.month}-01`, utcToday()));
  if (sheet === null) return NO_WORKER;
  const { paid } = sheet;
  if (paid === null) return problem("not_paid", `No salary of ${sheet.name} for ${monthName(input.month)} is saved.`, "Say so.");
  const reason = clean(input.reason, 200);
  if (reason === null) return problem("missing_reason", "Write why you cancel.", "Ask why.");
  const card = emptyCard("Cancel this salary?", sheet.name);
  card.lines.push({ label: "Month", value: monthName(input.month) }, { label: "Paid on", value: shortDay(paid.day) }, { label: "Reason", value: reason });
  let balance: number | null = null;
  if (paid.expense_no !== null) {
    const old = await desk.shop.expense(paid.expense_no);
    const account = await accountOf(desk, old.method);
    balance = account.balance;
    // counted later on the same day: that count holds it as well
    showBalance(card, account, old.in_balance ? old.day : "0000-01-01", old.amount, currency);
  }
  if (paid.advance > 0) card.warnings.push(`${money(paid.advance, currency)} advance is not cut now.`);
  card.total = { label: "Paid", value: money(paid.paid, currency) };
  return { payload: { employee_id: sheet.employee_id, month: `${input.month}-01`, reason, balance }, card, facts: { name: sheet.name, month: input.month, amount: paid.paid } };
}

export async function gst(input: GstInput, desk: Desk): Promise<WorkedOut | Problem> {
  const old = await desk.shop.tax();
  if (old.rev !== input.rev) return problem("changed", "Somebody changed this. Reload the page.", "Load it again.");
  const rate = input.rate === null ? null : round(input.rate, 2);
  if (rate !== null && (rate <= 0 || rate > 100)) return problem("wrong_rate", "The rate has to be between 0 and 100 percent.", "Ask for the rate.");
  const taxNo = clean(input.tax_no, 40);
  if (rate === old.rate && taxNo === old.tax_no) return problem("no_change", "It is already saved like this.", "Say so.");
  const card: Card = emptyCard("Save this GST rate?");
  const text = (value: number | null) => (value === null ? "no GST" : `${qty(value)}%`);
  if (rate !== old.rate) card.lines.push({ label: "GST inside the prices", value: { from: text(old.rate), to: text(rate) } });
  if (taxNo !== old.tax_no) card.lines.push({ label: "Tax number", value: { from: old.tax_no ?? "—", to: taxNo ?? "—" } });
  return { payload: { rate, tax_no: taxNo, rev: old.rev }, card, facts: { rate } };
}
