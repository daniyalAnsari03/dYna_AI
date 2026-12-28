import { dayAndWay } from "../said.js";
import { z } from "zod";
import { Day, Id } from "../inputs.js";
import { METHOD_NAMES } from "../cards.js";
import { balanceTable, cashTable, expenseTable, whatText } from "../moneyViews.js";
import { wasCounted } from "../mentions.js";
import { defineTool } from "../registry.js";
import { amountSaid } from "../said.js";
import { cashEnds } from "../reports.js";
import { problem } from "../problems.js";
import { isDay, isMonth, monthDays, monthName } from "../rules/dates.js";
import { attendanceTable, gstTable, personTable } from "../staffViews.js";
import { salaryNow } from "../staffWork.js";
import { daysOf, expenseForModel, WRONG_DAYS } from "./reading.js";
import { remember } from "./shared.js";
import { BOOKS, HEADS, maybeMoney, method, money, note, page, range } from "./fields.js";

/** Cash, bank, expenses, day closing, salary and tax: steps 5 and 7. */

const fold = (text: string) => text.normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();

const A = "00000000-0000-4000-8000-000000000008";
const B = "00000000-0000-4000-8000-000000000009";
const NOTHING_SAVED = "Nothing is saved until the person presses Allow. ";
const amount = z.number().positive().max(999_999_999).describe("The amount of money that was said.");
const accountId = (what: string) => Id.describe(`${what}, from get_balances.`);
const month = z.string().regex(/^\d{4}-\d{2}$/).describe("The month as YYYY-MM.");
const day = Day.describe("The day it happened; today unless another day was said.");

export const getCashBook = defineTool({
  name: "get_cash_book", does: "read", agents: ["accounts"], short: "show money in and out of cash or bank",
  description:
    "Shows every movement of money in a range of days, with the opening and the closing balance. " +
    "Use it for 'where did the cash go today'. " +
    "Do not use it for the balance of this moment (get_balances) or for profit (the reports specialist). " +
    "Call get_balances first when one account is meant. " +
    "It returns the opening balance, the newest rows and the closing balance. When no opening balance was ever entered it says so; that is not zero.",
  input: { account_id: Id.nullable().describe("One account from get_balances; null for all of them."), ...range },
  show: ["none", "table"], roles: BOOKS, sections: ["cash"], step: 5,
  example: { say: "show today's cash book", input: { account_id: null, from: "2026-01-15", to: "2026-01-15" } },
  busy: "Reading the cash book",
  async run({ account_id, from, to }, run, show) {
    if (!isDay(from) || !isDay(to) || from > to) return WRONG_DAYS;
    const book = await run.shop.cashBook(account_id, from, to, 100);
    const [ends, days] = [cashEnds(book), daysOf(from, to, book.rows.map((row) => row.day))];
    const unknown = "not known, it was never counted";
    return {
      data: {
        accounts: book.accounts.map((account) => ({
          account: METHOD_NAMES[account.method], opening: account.opening ?? unknown, came_in: account.in, went_out: account.out,
          ...(account.difference === 0 ? {} : { difference_found_at_counts: account.difference }), closing: account.closing ?? unknown,
        })),
        opening_balance: ends.opening ?? unknown, closing_balance: ends.closing ?? unknown,
        total_count: book.total, complete: book.total <= Math.min(book.rows.length, 40),
        ...(book.total === 0 ? { nothing_recorded: `no money came or went, ${days}` } : {}),
        rows: book.rows.slice(-40).map((row) => ({
          day: row.day, what: whatText(row), account: METHOD_NAMES[row.method], [row.amount < 0 ? "out" : "in"]: Math.abs(row.amount), entered_by: row.by,
        })),
      },
      ...(show === "table" ? { view: cashTable(book, run.mine.shop.currency, days) } : {}),
    };
  },
});

export const getBalances = defineTool({
  name: "get_balances", does: "read", agents: ["accounts"], short: "tell how much is in cash and in each bank",
  description:
    "Tells how much money the record has in cash and in every bank or wallet at this moment. " +
    "Use it for 'how much cash is there', and to get the account ids for other tools. " +
    "Do not use it for what customers or suppliers owe. " +
    "Nothing has to be called first. " +
    "It returns one row per account and the total.",
  input: {},
  show: ["none", "table"], roles: BOOKS, sections: ["cash"], step: 5,
  example: { say: "how much is in the bank?", input: {}, show: "none" },
  busy: "Reading the balances",
  async run(_input, run, show) {
    const all = await run.shop.balances();
    return {
      data: {
        rows: all.accounts.map((account) => ({
          account_id: account.id, account: METHOD_NAMES[account.method], balance: account.balance ?? "not known, it was never counted",
          ...(account.used ? {} : { never_used: true }),
          ...(account.last_count === null ? {} : { last_counted: account.last_count.day, counted_then: account.last_count.counted, difference_then: account.last_count.difference ?? "it was the first count" }),
        })),
        total_of_the_known_ones: all.total ?? "none is known",
      },
      ...(show === "table" ? { view: balanceTable(all, run.mine.shop.currency) } : {}),
    };
  },
});

export const listExpenses = defineTool({
  name: "list_expenses", does: "read", agents: ["accounts"], short: "list expenses by date and kind",
  description:
    "Lists the expenses of a range of days, all or of one kind. " +
    "Use it for 'what did we spend on electricity'. " +
    "Do not use it for supplier bills (the purchase specialist). " +
    "Nothing has to be called first. " +
    "It returns rows, the total of the range, total_count and complete.",
  input: { ...range, category: z.string().max(40).nullable().describe("The kind of expense, for example rent; null for all."), ...page },
  show: ["none", "table"], roles: BOOKS, sections: ["expenses"], step: 5,
  example: { say: "expenses of this month", input: { from: "2026-01-01", to: "2026-01-31", category: null, limit: 50, offset: 0 } },
  busy: "Reading the expenses",
  async run({ from, to, category, limit, offset }, run, show) {
    if (!isDay(from) || !isDay(to) || from > to) return WRONG_DAYS;
    const { total, sum, kinds, used, rows } = await run.shop.expenses({ from, to, category, limit, offset });
    const days = daysOf(from, to, rows.map((row) => row.day));
    return {
      data: {
        total_count: total, complete: offset + rows.length >= total, sum_without_cancelled_ones: sum, sum_by_kind: kinds,
        ...(total === 0 ? { checked: `expenses${category === null ? "" : ` of the kind ${category}`}, ${days}`, kinds_ever_used: used.slice(0, 40) } : {}),
        rows: rows.map(expenseForModel),
      },
      ...(show === "table" && rows.length > 0 ? { view: expenseTable(category === null ? "Expenses" : `Expenses: ${category}`, rows, total, run.mine.shop.currency, days) } : {}),
    };
  },
});

const SALARY = /^(monthly |staff |employee )?(salary|salaries|wages?|salary advance|staff advance|advance)$/i;
const SALARY_TOOL = problem("wrong_tool", "Salaries and advances are kept with the person of the staff.", "Call list_attendance for the person, then prepare_salary for a salary or prepare_staff_advance for money before the salary.");

export const prepareExpense = defineTool({
  name: "prepare_expense", does: "prepare", agents: ["accounts"], short: "record an expense such as rent, electricity or tea",
  description:
    `Prepares a card for an expense of the shop. ${NOTHING_SAVED}` +
    "Use it for one cost: rent, electricity, tea, transport, a repair. For two or more take prepare_expenses. " +
    "Do not use it for goods to sell (a supplier bill), for salary (prepare_salary), for an advance to a worker (prepare_staff_advance) or for money the owner takes home (prepare_owner_money). " +
    "Nothing has to be called first. " +
    "It returns the balance of the account after it.",
  input: {
    category: z.string().min(1).max(40).describe("The kind in one or two English words: rent, electricity, tea, transport. Take the same word for the same kind every time, or its total is split."),
    amount, method: method.describe("Where the money came from; cash when nothing was said."), date: day, note,
  },
  roles: BOOKS, sections: ["expenses"], step: 5,
  example: { say: "paid 12000 for electricity", input: { category: "electricity", amount: 12000, method: "cash", date: "2026-01-15", note: null } },
  busy: "Making the card",
  card: "expense",
  // written as a plain expense, the salary or the advance would be missing at the person
  toInput: (input, run) => (run.mine.shop.sections.includes("salary") && SALARY.test(input.category.trim())
    ? SALARY_TOOL
    : input),
});

export const prepareExpenses = defineTool({
  name: "prepare_expenses", does: "prepare", agents: ["accounts"], short: "record several expenses at once on one card",
  description:
    `Prepares ONE card for several expenses of the shop. ${NOTHING_SAVED}` +
    "Use it whenever more than one cost was said: petrol 3000, tea 200, rent 25000 and others 10000 is one card with four lines, never four cards. " +
    "Do not use it for one single expense (prepare_expense), for salaries and advances, or for goods to sell. " +
    "Nothing has to be called first. When the day or the way of payment was not said, ask both in one short question: for today, and in cash? A cost per month or per day is written with the amount that was said, one time; nothing is ever repeated by itself. " +
    "It returns the total and the balance after it.",
  input: {
    date: Day.describe("The day of these costs, as the person said it. Ask when it was not said."),
    method: method.describe("Where the money came from, as the person said it. Ask when it was not said."),
    items: z.array(z.object({
      category: z.string().min(1).max(40).describe("The kind in one or two English words: rent, petrol, tea, other."),
      amount, note: z.string().max(300).nullable().describe("What was said beside it, such as per month or per day; null when nothing was."),
    })).min(2).max(40).describe("One entry per cost, with the amount as it was said. Never multiply an amount for a month yourself."),
  },
  roles: BOOKS, sections: ["expenses"], step: 5,
  example: { say: "paid in cash today: rent 25000 and tea 200", input: { date: "2026-01-15", method: "cash", items: [{ category: "rent", amount: 25000, note: null }, { category: "tea", amount: 200, note: null }] } },
  busy: "Making the card",
  card: "expenses",
  toInput: ({ date, method: paidBy, items }, run) => {
    if (run.mine.shop.sections.includes("salary") && items.some((item) => SALARY.test(item.category.trim()))) return SALARY_TOOL;
    return dayAndWay(run) ?? { items: items.map((item) => ({ ...item, method: paidBy, date })) };
  },
});

export const prepareExpenseCancel = defineTool({
  name: "prepare_expense_cancel", does: "prepare", agents: ["accounts"], short: "cancel a wrong expense",
  description:
    `Prepares a card that cancels one expense that was entered wrong. It stays in the record and the money goes back. ${NOTHING_SAVED}` +
    "Use it for a mistake. " +
    "For a wrong amount, prepare this card and also the card of the right expense (prepare_expense) in the same answer. Do not use it for an expense that was right. " +
    "Call list_expenses first to get the number. " +
    "It returns the balance after it.",
  input: { expense_no: z.number().int().positive().describe("The number of the expense from list_expenses."), reason: z.string().min(1).max(200).describe("Why, in the person's words.") },
  roles: HEADS, sections: ["expenses"], step: 5,
  example: { say: "expense 31 was wrong", input: { expense_no: 31, reason: "entered wrong" } },
  busy: "Making the card",
  card: "expense_cancel",
});

export const prepareMoneyMove = defineTool({
  name: "prepare_money_move", does: "prepare", agents: ["accounts"], short: "move money between cash and bank",
  description:
    `Prepares a card that moves money between two accounts of the shop. ${NOTHING_SAVED}` +
    "Use it for 'put 50 thousand in the bank'. It is neither income nor expense. " +
    "Do not use it when the owner takes money home (prepare_owner_money). " +
    "Call get_balances first to get both ids. " +
    "It returns both balances before and after.",
  input: { from_id: accountId("The account the money leaves"), to_id: accountId("The account the money goes to"), amount, date: day },
  roles: BOOKS, sections: ["cash"], step: 5,
  example: { say: "put 50 thousand from cash in the bank", input: { from_id: A, to_id: B, amount: 50000, date: "2026-01-15" } },
  busy: "Making the card",
  card: "money_move",
  toInput: (input) => ({ ...input, note: null }),
});

export const prepareOwnerMoney = defineTool({
  name: "prepare_owner_money", does: "prepare", agents: ["accounts"], short: "record money the owner puts in or takes out",
  description:
    `Prepares a card for money that the owner puts into the shop or takes out for private use. ${NOTHING_SAVED}` +
    "Use it for 'I took 20 thousand home' or 'I put in one lakh of my own'. It is not an expense and does not change the profit. " +
    "Do not use it for costs of the shop (prepare_expense). " +
    "Nothing has to be called first. " +
    "It returns the balance after it.",
  input: {
    kind: z.enum(["in", "out"]).describe("in = the owner puts money into the shop; out = takes it out."),
    amount, method: method.describe("Cash or which kind of account; cash when nothing was said."), date: day, note,
  },
  roles: HEADS, sections: ["cash"], step: 5,
  example: { say: "I took 20 thousand home", input: { kind: "out", amount: 20000, method: "cash", date: "2026-01-15", note: null } },
  busy: "Making the card",
  card: "owner_money",
});

export const prepareDayClosing = defineTool({
  name: "prepare_day_closing", does: "prepare", agents: ["accounts"], short: "close the day with the counted cash, or write how much is in the bank or a wallet now",
  description:
    `Prepares the card of the day closing: the cash that was counted against the cash of the record. ${NOTHING_SAVED}` +
    "Use it when the person counted the drawer in the evening, and for the first balance of the bank or a wallet: 'there are 80000 in the bank'. " +
    "Do not use it without a counted number; ask for it. " +
    "Nothing has to be called first. " +
    "It returns what the record says and the difference. A difference is named, never explained away. The first count ever has no difference: it is the opening balance.",
  input: { date: Day.describe("The day that is closed; today unless another day was said."), method: method.describe("cash for the drawer; bank, easypaisa or jazzcash when the person says how much is there now."), counted: money("The money that is really there, as the person said it."), note },
  roles: BOOKS, sections: ["cash"], step: 5,
  example: { say: "close the day, 48200 counted", input: { date: "2026-01-15", method: "cash", counted: 48200, note: null } },
  busy: "Making the card",
  card: "day_closing",
  // the skill asks for a counted number; without it no card may look as if somebody had counted
  toInput: (input, run) => (wasCounted(run.heard, input.counted) ? input
    : problem("not_counted", "Nobody said how much cash was counted.", "Make no card. Ask how much cash is in the drawer now, and do not name the amount that the record expects.")),
});

export const listAttendance = defineTool({
  name: "list_attendance", does: "read", agents: ["accounts"], short: "show the attendance of the staff",
  description:
    "Shows who was present, absent, half a day or on leave in a range of days. " +
    "Use it before a salary is made and for questions about one person. " +
    "Do not use it for the plain list of the staff (list_staff) or for logins (list_team). " +
    "Nothing has to be called first. " +
    "It returns one row per person with employee_id, the monthly salary, open advances, the counts, the months that are paid and the days without an entry; a missing day is not an absence. For days of one month it also says what the salary of that month comes to.",
  input: {
    ...range, member: z.string().max(80).nullable().describe("Name of one person; null for everybody."),
    about: z.enum(["days", "person"]).describe("What the table shows: days = the attendance; person = the details of one person with work, salary, days and money of the month."),
  },
  show: ["none", "table"], roles: BOOKS, sections: ["salary"], step: 7,
  example: { say: "attendance of this month", input: { from: "2026-01-01", to: "2026-01-31", member: null, about: "days" } },
  busy: "Reading the attendance",
  async run({ from, to, member, about }, run, show) {
    if (!isDay(from) || !isDay(to) || from > to) return WRONG_DAYS;
    const { rows: all } = await run.shop.staff({ employee: null, from, to, today: run.today });
    if (all.length === 0) return { data: { rows: [], checked: "the staff list", next: "Nobody is in the staff list yet. The owner or a manager adds people on the page Staff & salary." } };
    const wanted = member === null ? "" : fold(member);
    // people who left before these days are only shown when they are asked for by name
    const rows = wanted === "" ? all.filter((row) => (row.left_on === null || row.left_on >= from) && row.started_on <= to) : all.filter((row) => fold(row.name).includes(wanted) || wanted.includes(fold(row.name)));
    if (rows.length === 0) return { data: { rows: [], checked: member === null ? "people who worked here in these days" : `the staff list for "${member}"`, people_in_the_staff_list: all.map((row) => ({ employee_id: row.id, name: row.name })).slice(0, 100) } };
    remember(run, rows.slice(0, 5).map((row) => ({ id: row.id, name: `${row.name} (staff)` })).reverse());
    const month = from.slice(0, 7);
    const sheets = from !== to && month === to.slice(0, 7) && month <= run.today.slice(0, 7) ? (await run.shop.salaries(`${month}-01`, run.today)).rows : [];
    const sheetOf = new Map(sheets.map((sheet) => [sheet.employee_id, sheet]));
    return {
      data: {
        total_count: rows.length, complete: true,
        rows: rows.map((row) => ({
          employee_id: row.id, name: row.name, work: row.job, monthly_salary: row.salary, open_advances: row.advance_open,
          ...(row.left_on === null ? {} : { last_day_of_work: row.left_on }), ...(row.started_on > from ? { first_day_of_work: row.started_on } : {}),
          ...(from === to ? { on_this_day: row.days[from] ?? "no entry" }
            : { days_present: row.present, days_absent: row.absent, half_days: row.half, days_of_leave: row.leave }),
          ...(rows.length <= 3 && from !== to ? { not_present_on: Object.entries(row.days).filter(([, state]) => state !== "present").map(([day, state]) => `${day} ${state}`).slice(0, 40) } : {}),
          days_without_an_entry: row.missing.length, ...(row.missing.length > 0 && row.missing.length <= 10 ? { these_days: row.missing } : {}),
          salaries_paid: row.salaries, ...(sheetOf.has(row.id) ? { salary_of_this_month: salaryNow(sheetOf.get(row.id)!, run.mine.shop.currency) } : {}),
        })),
      },
      ...(show !== "table" ? {} : about === "person" && rows.length === 1
        ? { view: personTable(rows[0]!, sheetOf.get(rows[0]!.id), daysOf(from, to), run.mine.shop.currency) }
        : { view: attendanceTable(rows, from, to, daysOf(from, to)) }),
    };
  },
});

export const prepareAttendance = defineTool({
  name: "prepare_attendance", does: "prepare", agents: ["accounts"], short: "record who came to work",
  description:
    `Prepares a card with the attendance of one day. ${NOTHING_SAVED}` +
    "Use it when the person says who came or did not come. " +
    "Do not fill in people who were not named; ask about them. Do not use it to fill old days that were worked. " +
    "The staff with their ids are in the answer of list_attendance. " +
    "It returns the day as it will be saved.",
  input: {
    date: day,
    items: z.array(z.object({
      employee_id: Id.describe("The person from list_attendance."),
      state: z.enum(["present", "absent", "half", "leave"]).describe("half = half a day; leave = agreed holiday."),
    })).min(1).max(100).describe("One entry per person that was named."),
  },
  roles: BOOKS, sections: ["salary"], step: 7,
  example: { say: "the helper did not come today", input: { date: "2026-01-15", items: [{ employee_id: A, state: "absent" }] } },
  busy: "Making the card",
  card: "attendance",
  toInput: (input, run) => (input.date > run.today ? problem("wrong_dates", "This day has not come yet.", "Ask which day is meant.") : input),
});

export const prepareStaffAdvance = defineTool({
  name: "prepare_staff_advance", does: "prepare", agents: ["accounts"], short: "record an advance that a worker took on the salary",
  description:
    `Prepares a card for money that a person of the staff gets before the salary. The app takes it off the next salary by itself. ${NOTHING_SAVED}` +
    "Use it for 'the helper took 2000 in advance' or 'gave him 5000 from his salary'. " +
    "Do not use it for the salary of a month (prepare_salary), for other costs of the shop (prepare_expense) or for an advance to a supplier. " +
    "Call list_attendance first to get the employee_id. " +
    "It returns the open advances of this person after it.",
  input: {
    employee_id: Id.describe("The person from list_attendance."), amount,
    method: method.describe("Where the money came from; cash when nothing was said."), date: day, note,
  },
  roles: BOOKS, sections: ["salary"], step: 7,
  example: { say: "the helper took 2000 in advance", input: { employee_id: A, amount: 2000, method: "cash", date: "2026-01-15", note: null } },
  busy: "Making the card",
  card: "staff_advance",
});

export const prepareSalary = defineTool({
  name: "prepare_salary", does: "prepare", agents: ["accounts"], short: "pay a salary",
  description:
    `Prepares a card that pays the salary of one person for one month. The app takes off advances and absences. ${NOTHING_SAVED}` +
    "Use it at the end of the month, or when the person says that a salary was paid. " +
    "Whether something is cut for absent days is the decision of the person: by the days, nothing at all (full salary), or an amount of their own. When the card or a list shows a cut, say the reason that stands in why_cut and that they can choose. " +
    "Do not calculate the salary yourself, and do not write attendance for days that were worked: a day without an entry counts as worked. " +
    "Call list_attendance first. Days without an entry are no reason to ask: the card names them, and the person sees it before Allow. " +
    "It returns the salary, what was taken off and what is paid.",
  input: {
    employee_id: Id.describe("The person from list_attendance."), month,
    bonus: maybeMoney("Extra money for this month; null when none was said."),
    cut: z.object({
      how: z.enum(["days", "none", "own"]).describe("days = by the absent days, as the app counts them; none = the full salary, nothing cut; own = the amount the person named."),
      amount: maybeMoney("Only with own: the amount to cut; otherwise null."),
    }).nullable().describe("What the person decided about the cut; null when nothing was said; when there are days to cut, the app then gives you the question to ask."),
    method: method.describe("How it is paid; cash when nothing was said."),
  },
  roles: BOOKS, sections: ["salary"], step: 7,
  example: { say: "pay the helper's salary for January", input: { employee_id: A, month: "2026-01", bonus: null, cut: null, method: "cash" } },
  busy: "Making the card",
  card: "salary",
  toInput: (input, run) => (input.cut?.how === "own" && (input.cut.amount === null || !amountSaid(run, input.cut.amount))
    ? problem("amount_not_said", "How much is cut?", "Nobody named this amount. Ask how much.") : { ...input, ask_cut: input.cut === null, date: run.today }),
});

export const getGstSummary = defineTool({
  name: "get_gst_summary", does: "read", agents: ["accounts"], short: "show GST collected and paid in a month",
  description:
    "Shows the GST that was collected on sales and paid on purchases in one month, and the difference. " +
    "Use it when the person prepares the return for the tax office. " +
    "Do not give tax advice and do not say what has to be paid by law; say what the record holds. " +
    "Nothing has to be called first. " +
    "It returns the totals and names bills without tax details.",
  input: { month },
  show: ["none", "table"], roles: BOOKS, sections: ["tax"], step: 7,
  example: { say: "GST of January", input: { month: "2026-01" }, show: "table" },
  busy: "Reading the GST",
  async run({ month: wanted }, run, show) {
    if (!isMonth(wanted)) return problem("wrong_dates", "This month does not exist.", "Work the month out again from today's date in the facts.");
    const { from, to } = monthDays(wanted);
    const report = await run.shop.gstReport(from, to);
    const difference = Math.round((report.collected - report.paid) * 100) / 100;
    return {
      data: {
        month: monthName(wanted), gst_rate_now: report.rate ?? "none is set, so new sales hold no GST; the owner or a manager sets it on the page Tax (GST)", tax_number: report.tax_no ?? "none is entered",
        collected_on_sales: report.collected, sales_with_gst: report.sales, number_of_bills_with_gst: report.bills,
        ...(report.rates.length > 1 ? { by_rate: report.rates } : {}),
        paid_on_purchases: report.paid, purchases_with_gst: report.purchases,
        difference_collected_less_paid: difference,
        sales_without_gst: report.sales_without,
        purchases_without_tax_details: { count: report.purchases_without.count, bills: report.purchases_without.rows.slice(0, 20).map((row) => ({ purchase_no: row.no, day: row.day, supplier: row.person, bill_no: row.bill_no, total: row.total })) },
        what_this_is: "what the record of the shop holds, no tax advice",
      },
      ...(show === "table" ? { view: gstTable(report, wanted, run.mine.shop.currency) } : {}),
    };
  },
});
