import { z } from "zod";
import { problem } from "../problems.js";
import { allowed, defineTool, type Answer, type Run, type Tool } from "../registry.js";
import { isDay } from "../rules/dates.js";
import { supplierTable, type View } from "../views.js";
import { otherCustomer } from "../whose.js";
import { shopHints } from "../hints.js";
import { getBalances, listExpenses } from "./accounts.js";
import { ALL, range } from "./fields.js";
import { daysOf, WRONG_DAYS } from "./reading.js";
import { listPurchases } from "./purchase.js";
import { getProfitReport } from "./reports.js";
import { listCustomers, listGivenGoods, listOrders, listSales } from "./sales.js";
import { listEveryPart } from "./shared.js";

/** "Poori detail": one answer with every list, instead of five questions one after the other. */

type Part = { name: string; tool: Tool; input: Record<string, unknown> };
const partsFor = (from: string, to: string): Part[] => {
  const page = { limit: 100, offset: 0 };
  return [
    { name: "products", tool: listEveryPart, input: { ...page } },
    { name: "customers", tool: listCustomers, input: { owing: false, ...page } },
    { name: "orders", tool: listOrders, input: { kind: "order", state: "all", person_id: null, limit: 50, offset: 0 } },
    { name: "sales", tool: listSales, input: { from, to, person_id: null, seller: null, goods: true, state: "all", limit: 50, offset: 0 } },
    { name: "goods_given_to_show", tool: listGivenGoods, input: { state: "open", person_id: null, product_id: null, ...page } },
    { name: "cash", tool: getBalances, input: {} },
    { name: "costs", tool: listExpenses, input: { from, to, category: null, limit: 50, offset: 0 } },
    { name: "profit", tool: getProfitReport, input: { from, to, group_by: "none" } },
  ];
};
/** Long rows stay out of the model: it says one sentence, the lists are on the screen. */
const short = (data: Record<string, unknown>) => Object.fromEntries(Object.entries(data).filter(([, value]) => value === null || typeof value !== "object"));

export const getFullDetail = defineTool({
  name: "get_full_detail", does: "read", agents: ["front_desk", "reports"], short: "show the full detail of the business in one answer: every list at once",
  description:
    "Draws every list of the shop in one answer: products with their colours and stock, customers with udhaar, suppliers with what the shop owes them, orders, sales, cash, costs, profit and goods given to show. " +
    "Use it for 'full detail', 'poori detail', 'sab kuch dikhao', 'mukammal hisab', also after the person had to ask twice for more. " +
    "Do not use it when one thing was asked, such as the stock or the udhaar. " +
    "Nothing has to be called first, and nothing has to be called after it: this is the whole answer. " +
    "It returns the figures of each part; the lists themselves are on the screen. A part that this role may not see, or that the shop does not use, is not there. not_there names a part that holds nothing yet.",
  input: { from: range.from.nullable().describe("First day of the sales, costs and profit; null for this month."), to: range.to.nullable().describe("Last day; null for today.") },
  show: ["table"], roles: ALL, sections: ["sales", "stock", "products"], step: 5,
  example: { say: "give me the full detail of my shop", input: { from: null, to: null } },
  busy: "Putting everything together",
  async run(input, run: Run) {
    const from = input.from ?? `${run.today.slice(0, 7)}-01`, to = input.to ?? run.today;
    if (!isDay(from) || !isDay(to) || from > to) return WRONG_DAYS;
    const other = await otherCustomer(run, null, "this list");
    if (other !== null) return other;
    // before the lists, so that the most important ideas of the whole shop come first
    const ideas = run.hints.give(await shopHints(run));
    const parts = partsFor(from, to).filter(({ tool }) => allowed(tool, run.mine));
    const [answers, suppliers] = await Promise.all([
      Promise.all(parts.map(async ({ tool, input: wanted }) => tool.execute({ ...wanted, show: "table" }, run))),
      // who may read the purchases may read who we buy from
      allowed(listPurchases, run.mine) ? run.shop.suppliers(null, false, 100, 0) : null,
    ]);
    const views: View[] = [], data: Record<string, unknown> = {}, empty: string[] = [];
    for (const [at, { name }] of parts.entries()) {
      const answer = answers[at]!;
      if ("problem" in answer) continue;
      const { data: figures, view } = answer as Answer;
      data[name] = short(figures);
      if (view === undefined || (view.type === "table" && view.rows.length === 0)) empty.push(name.replace(/_/g, " "));
      else views.push(view);
      if (name !== "customers" || suppliers === null) continue;
      data.suppliers = { total_count: suppliers.total, we_owe_all_together: suppliers.owed };
      if (suppliers.rows.length === 0) empty.push("suppliers");
      else views.push(supplierTable(suppliers.rows, suppliers.total, run.mine.shop.currency));
    }
    if (Object.keys(data).length === 0) return problem("failed", "Nothing could be read just now.", "Say that it did not work this time.");
    return { data: { days_of_sales_costs_and_profit: daysOf(from, to), ...data, ...(empty.length === 0 ? {} : { nothing_there_yet: empty }), ...ideas, next: "Every list is on the screen now. Say one or two short sentences: that this is everything, and which parts hold nothing yet. Do not ask which list the person wants." }, views };
  },
});
