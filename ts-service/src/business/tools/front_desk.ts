import { z } from "zod";
import { defineTool } from "../registry.js";
import { orderDetails, saleDetails } from "../details.js";
import { problem } from "../problems.js";
import { shortDay } from "../rules/dates.js";
import { partText } from "../rules/variants.js";
import { attention, ORDER_NAMES, orderView, overviewTiles, purchaseView, saleView, type View } from "../views.js";
import { expenseTable } from "../moneyViews.js";
import { ALL } from "./fields.js";
import { BUYING, expenseForModel, OFFERS, openExpense, openOrder, openPurchase, openSale, orderForModel, ORDERS, purchaseForModel, saleForModel, salesToday, sees, SPENDING } from "./reading.js";
import { remember } from "./shared.js";
import { otherCustomer } from "../whose.js";

export const getOverview = defineTool({
  name: "get_overview",
  does: "read",
  agents: ["front_desk"],
  short: "today's key figures of the business",
  description:
    "Gives the key figures of the shop at this moment: today's sales, what customers owe, what the shop owes its suppliers, the profit and the expenses of this month, the cash in the drawer, the open orders and how many of them are due, how many products there are, how many are low or out of stock, the value of the stock at purchase rate, and the products that need attention first. " +
    "Use it for open questions such as 'how is business today' or 'what needs my attention', and for one figure of today such as 'how much did we sell today', then with show none. " +
    "Do not use it for one product (find_product), for the full list of low products (the stock specialist), when somebody wants to see the sales themselves (the sales specialist), or for the profit of a period and for who or what sold most (the reports specialist): those need their rows. " +
    "Nothing has to be called first. " +
    "It returns only what this person's role may see. Cash that was never counted is not known, which is not the same as zero.",
  input: {},
  show: ["none", "dashboard"],
  roles: ALL,
  sections: ["sales", "stock"],
  step: 2,
  example: { say: "how is the shop doing today?", input: {} },
  busy: "Reading today's figures",
  async run(_input, run, show) {
    const [{ stock }, sold] = await Promise.all([run.shop.overview(), salesToday(run, run.today)]);
    const day = shortDay(run.today);
    const view = (tiles: typeof sold.tiles, list: ReturnType<typeof attention>): { view?: View } =>
      (show === "dashboard" ? { view: { type: "dashboard", title: "Your business", note: day, tiles, attention: list } } : {});
    if (stock === null) return { data: { day, ...sold.data }, ...view(sold.tiles, []) };
    remember(run, stock.attention);
    return {
      data: {
        day, ...sold.data, products: stock.products, low_stock: stock.low, out_of_stock: stock.out,
        ...(stock.value === undefined ? {} : { stock_value_at_buy_price: stock.value, products_without_buy_price: stock.value_unknown }),
        needs_attention: stock.attention.map(({ id, parts, ...row }) => (parts === undefined ? { product_id: id, ...row }
          : { style_id: id, name: row.name, finished: parts.filter((part) => part.stock <= 0).map(partText), almost_finished: parts.filter((part) => part.stock > 0).map((part) => ({ is: partText(part), in_stock: part.stock })) })),
      },
      ...view([...sold.tiles, ...overviewTiles(stock, run.mine.shop.currency)], attention(stock)),
    };
  },
});

export const findRecord = defineTool({
  name: "find_record",
  does: "read",
  agents: ["front_desk", "sales", "purchase"],
  short: "open a sale, a purchase, an expense, an order or a quotation by its number",
  description:
    "Opens one record of the shop by the number that the app gave it: a sale or a return, a purchase from a supplier, an expense, an order or a quotation. " +
    "Use it when a person names a number, such as 'show me bill 1042' or 'what was on purchase 12', and for the detail of an order. With table the person gets everything that is saved about it. " +
    "Do not use it to search by name, by date or by the bill number of a supplier; the specialists have lists for that. For a sale get_sale tells more, when it is in your list. " +
    "Nothing has to be called first. Every kind is counted by itself, so sale 12 and purchase 12 are two different records. " +
    "It returns the record with its lines and payments, or no row when this number does not exist or belongs to another person's work.",
  input: {
    number: z.string().min(1).max(30).describe("The number exactly as the person wrote it, for example 1042."),
    kind: z.enum(["sale", "purchase", "expense", "order", "quotation"]).describe("sale for a bill of our own to a customer, also when only 'bill' or a number was said; purchase for goods that came from a supplier; expense for costs such as rent; order for goods a customer wants later; quotation for a price offer."),
  },
  show: ["none", "table"],
  roles: ALL,
  sections: ["sales", "purchases", "orders", "quotations", "cash", "expenses"],
  step: 3,
  example: { say: "show me bill 1042", input: { number: "1042", kind: "sale" } },
  busy: "Opening it",
  async run({ number, kind }, run, show) {
    const no = Number(number.replace(/[^0-9]/g, ""));
    const real = no >= 1 && no <= 2_000_000_000;
    if (kind === "purchase") {
      if (!sees(run.mine, ...BUYING)) return problem("not_allowed", "This role may not see purchases, or the shop does not use them.", "Say so plainly.");
      const bill = real ? await openPurchase(run, no) : null;
      if (bill === null) return { data: { rows: [], checked: `purchases and returns to suppliers with the number ${number}` } };
      return { data: purchaseForModel(bill), ...(show === "table" ? { view: purchaseView(bill, run.mine.shop.currency) } : {}) };
    }
    if (kind === "expense") {
      if (!sees(run.mine, ...SPENDING)) return problem("not_allowed", "This role may not see expenses, or the shop does not use them.", "Say so plainly.");
      const row = real ? await openExpense(run, no) : null;
      if (row === null) return { data: { rows: [], checked: `expenses with the number ${number}` } };
      return { data: expenseForModel(row), ...(show === "table" ? { view: expenseTable(`Expense ${row.no}`, [row], 1, run.mine.shop.currency, shortDay(row.day)) } : {}) };
    }
    if (kind === "order" || kind === "quotation") {
      if (!sees(run.mine, ...(kind === "order" ? ORDERS : OFFERS))) return problem("not_allowed", `This role may not see ${kind}s, or the shop does not use them.`, "Say so plainly.");
      const row = real ? await openOrder(run, kind, no) : null;
      if (row === null) return { data: { rows: [], checked: `${ORDER_NAMES[kind].toLowerCase()}s with the number ${number}` } };
      const other = await otherCustomer(run, row.person, `${kind} ${no}`);
      if (other !== null) return other;
      return { data: orderForModel(row), ...(show === "table" ? { views: [orderView(row, run.mine.shop.currency), orderDetails(row, run.mine.shop.currency)] } : {}) };
    }
    const sale = real ? await openSale(run, no) : null;
    if (sale === null) return { data: { rows: [], checked: `sales and returns with the number ${number}` } };
    const other = await otherCustomer(run, sale.person, `sale ${no}`);
    if (other !== null) return other;
    return { data: saleForModel(sale), ...(show === "table" ? { views: [saleView(sale, run.mine.shop.currency), saleDetails(sale, run.mine.shop.currency)] } : {}) };
  },
});
