import { z } from "zod";
import { Id } from "../inputs.js";
import { problem } from "../problems.js";
import { defineTool, type Answer, type Run, type Show } from "../registry.js";
import { cashReport, changesReport, duesReport, profitReport, salesReport, stockReport, viewOf, type Made, type ReportDesk } from "../reports.js";
import { isDay } from "../rules/dates.js";
import { WRONG_DAYS } from "./reading.js";
import { BOOKS, HEADS, page, range } from "./fields.js";

/** Reports, read only: step 5. */

const desk = (run: Run): ReportDesk => ({ shop: run.shop, currency: run.mine.shop.currency, today: run.today, zone: run.zone });

/** Kept with the answer, so that a file can be made of it later. */
function answer({ report, data }: Made, run: Run, show: Show): Answer {
  run.reported(report);
  const view = viewOf(report, show, run.mine.shop.currency);
  return { data: { report_id: report.id, ...data, ...(report.remarks.length === 0 ? {} : { has_to_be_said_when_it_matters: report.remarks }) }, ...(view === undefined ? {} : { view }) };
}
const wrong = (from: string, to: string) => !isDay(from) || !isDay(to) || from > to;

export const getProfitReport = defineTool({
  name: "get_profit_report", does: "read", agents: ["reports"], short: "show sales, cost, expenses and profit",
  description:
    "Works out the profit of a range of days: sales, cost of the goods that were sold, expenses and what is left. " +
    "Use it for 'how much did we earn'. " +
    "Do not use it for money in the drawer (get_cash_report); profit and cash are two different things. " +
    "Nothing has to be called first. " +
    "It returns the figures and a report_id for a file, the same figures of the period before when there are any, and how many goods were sold without a known buy price. When that is not zero, say it: the profit is not complete.",
  input: { ...range, group_by: z.enum(["none", "day", "month", "product", "category", "customer"]).describe("none for one total; the others split the profit. Expenses are only in none, day and month.") },
  sizes: {
    text: "product is a whole product with all its sizes and colours; size, colour and part (one size and colour of one product) split it further.",
    input: { group_by: z.enum(["none", "day", "month", "product", "category", "customer", "size", "colour", "part"]).describe("none for one total; the others split the profit. part is one size and colour of one product. Expenses are only in none, day and month.") },
  },
  show: ["none", "table", "chart", "dashboard"], roles: HEADS, sections: ["sales"], step: 5,
  example: { say: "what was the profit this month?", input: { from: "2026-01-01", to: "2026-01-31", group_by: "none" } },
  busy: "Counting the profit",
  run: async ({ from, to, group_by }, run, show) =>
    (wrong(from, to) ? WRONG_DAYS : answer(await profitReport(desk(run), { from, to, group: group_by }), run, show)),
});

export const getSalesReport = defineTool({
  name: "get_sales_report", does: "read", agents: ["reports"], short: "show sales totals, best and slow sellers",
  description:
    "Adds up the sales of a range of days by day, month, product, category, customer or salesman. " +
    "Use it for 'what sells best', 'which day was good' and 'how much did each salesman sell'. " +
    "Do not use it for single bills (the sales specialist) or for profit (get_profit_report). " +
    "Nothing has to be called first. " +
    "It returns the rows in the wanted order, a report_id for a file and the total of the whole range, also when the rows are cut. For days and months without a sale it returns zero.",
  input: {
    ...range,
    group_by: z.enum(["day", "month", "product", "category", "customer", "salesman"]).describe("What one row stands for."),
    order: z.enum(["high", "low"]).describe("high = best first; low = slow sellers first."),
    limit: z.number().int().min(1).max(100).describe("How many rows; 10 for best or slow sellers."),
  },
  sizes: {
    text: "product is a whole product with all its sizes and colours. Use size, colour or set for 'which size, colour or set sells best', and part for the single size and colour of a product. set counts only goods that were sold as a full set.",
    input: { group_by: z.enum(["day", "month", "product", "category", "customer", "salesman", "size", "colour", "part", "set"]).describe("What one row stands for. size = S, M or 40 over all products; colour likewise; part = one size and colour of one product, such as 'Lawn Suit, Blue, M'; set = full sets.") },
    example: { say: "which size sells best this month?", input: { from: "2026-01-01", to: "2026-01-31", group_by: "size", order: "high", limit: 10 } },
  },
  show: ["none", "table", "chart", "dashboard"], roles: BOOKS, sections: ["sales"], step: 5,
  example: { say: "what sells best this month?", input: { from: "2026-01-01", to: "2026-01-31", group_by: "product", order: "high", limit: 10 } },
  busy: "Adding up the sales",
  run: async ({ from, to, group_by, order, limit }, run, show) =>
    (wrong(from, to) ? WRONG_DAYS : answer(await salesReport(desk(run), { from, to, group: group_by, order, limit }), run, show)),
});

export const getDuesReport = defineTool({
  name: "get_dues_report", does: "read", agents: ["reports"], short: "show who owes us and whom we owe, by age",
  description:
    "Shows who owes money to the shop, or to whom the shop owes, by the age of the debt: up to 30, 31 to 60 and more than 60 days. " +
    "Use it for 'who is late' and 'what do we have to pay'. " +
    "Do not use it for the ledger of one person (the sales or purchase specialist). " +
    "Nothing has to be called first. " +
    "It returns the people with amount, age and the date of their last payment. Look at the last payment before you call somebody late.",
  input: {
    kind: z.enum(["collect", "pay"]).describe("collect = customers owe us; pay = we owe suppliers."),
    older_than_days: z.number().int().min(0).max(3650).nullable().describe("Only debts older than this; null for all."),
  },
  show: ["none", "table"], roles: BOOKS, sections: ["customers", "suppliers"], step: 5,
  example: { say: "who has not paid for more than a month?", input: { kind: "collect", older_than_days: 30 } },
  busy: "Reading the dues",
  run: async ({ kind, older_than_days }, run, show) => answer(await duesReport(desk(run), { kind, older: older_than_days }), run, show),
});

export const getStockReport = defineTool({
  name: "get_stock_report", does: "read", agents: ["reports"], short: "show stock value, goods that do not sell and goods that run out",
  description:
    "Looks at the stock as money: its value, goods that do not sell, or goods that run out soon at the speed they sell. " +
    "Use it for 'how much money is in the stock' and 'what should we order'. " +
    "Do not use it for a plain list of low products (the stock specialist). " +
    "Nothing has to be called first. " +
    "running_out uses the faster of the last 7 and 28 days and does not count days without stock. A product with too little history is named as such, not guessed.",
  input: {
    kind: z.enum(["value", "not_selling", "running_out"]).describe("Which of the three questions."),
    days: z.number().int().min(1).max(365).describe("not_selling: no sale in this many days, 60 when nothing was said; running_out: empty within this many days, 14 when nothing was said; value: send 1."),
  },
  show: ["none", "table"], roles: HEADS, sections: ["stock"], step: 5,
  example: { say: "what should we order?", input: { kind: "running_out", days: 14 } },
  busy: "Looking at the stock",
  run: async (input, run, show) => answer(await stockReport(desk(run), input), run, show),
});

export const getCashReport = defineTool({
  name: "get_cash_report", does: "read", agents: ["reports"], short: "show money in and out by kind",
  description:
    "Adds up the money that came in and went out in a range of days, by kind: sales, collections, suppliers, expenses, owner. " +
    "Use it for 'where does the money go' and 'what did we spend on the staff': salaries and advances are expenses and stand in expenses_by_kind. " +
    "Do not use it for single entries (the accounts specialist) or for profit (get_profit_report). " +
    "Nothing has to be called first. " +
    "It returns each kind with its sum, and the opening and closing balance.",
  input: { ...range },
  show: ["none", "table", "chart"], roles: BOOKS, sections: ["cash"], step: 5,
  example: { say: "where did the money go this month?", input: { from: "2026-01-01", to: "2026-01-31" } },
  busy: "Adding up the cash",
  run: async ({ from, to }, run, show) => (wrong(from, to) ? WRONG_DAYS : answer(await cashReport(desk(run), { from, to }), run, show)),
});

export const getChanges = defineTool({
  name: "get_changes", does: "read", agents: ["reports"], short: "show who changed what and when",
  description:
    "Shows the change record: who saved, changed or cancelled something, and when. " +
    "Use it for 'who changed this price' and 'what did my manager do today'. " +
    "Do not use it for the movements of one product (the stock specialist). " +
    "Nothing has to be called first. " +
    "It returns the newest change first, with total_count and complete.",
  input: { ...range, member: z.string().max(80).nullable().describe("Name of one person of the team; null for everybody."), ...page },
  show: ["none", "table"], roles: HEADS, sections: ["sales", "stock"], step: 5,
  example: { say: "what was changed today?", input: { from: "2026-01-15", to: "2026-01-15", member: null, limit: 50, offset: 0 } },
  busy: "Reading the changes",
  run: async ({ from, to, member, limit, offset }, run, show) =>
    (wrong(from, to) ? WRONG_DAYS : answer(await changesReport(desk(run), { from, to, member, limit, offset }), run, show)),
});

export const makeReportFile = defineTool({
  name: "make_report_file", does: "read", agents: ["reports"], short: "make an Excel or PDF file of a report",
  description:
    "Makes an Excel or PDF file of a report that was made in this chat. The numbers come from the report, not from you. " +
    "Use it when the person wants to print, send or keep it. " +
    "Do not use it before a report exists. " +
    "Make the report with one of the other tools first and take its report_id. " +
    "It returns the file, which the app shows for download.",
  input: {
    report_id: Id.describe("The report_id of a report of this chat."),
    format: z.enum(["excel", "pdf"]).describe("excel when the person wants to go on working with the numbers, pdf for printing or sending."),
    title: z.string().min(1).max(80).describe("Title of the file in the language of the person, with the period."),
  },
  show: ["none"], roles: BOOKS, sections: ["sales", "stock"], step: 5,
  example: { say: "give me that as Excel", input: { report_id: "00000000-0000-4000-8000-000000000010", format: "excel", title: "Sales January 2026" } },
  busy: "Making the file",
  async run({ report_id, format, title }, run) {
    const report = await run.reportOf(report_id);
    if (report === null) {
      return problem("not_found", "This report is not in this chat.", "Make the report with one of the other tools first (show none), then call this tool with its report_id.");
    }
    // the file is drawn when it is downloaded, from the figures that are kept with the chat
    return {
      data: { file_shown: true, format, title, rows: report.rows.length, next: "The app shows the file with a download button. Say in one short sentence that it is ready. Write no link." },
      view: { type: "report", title, note: report.note, format, chat: run.chatId, report: report.id },
    };
  },
});
