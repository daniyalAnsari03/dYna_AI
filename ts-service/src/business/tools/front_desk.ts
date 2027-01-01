import { z } from "zod";
import { defineTool } from "../registry.js";
import { orderDetails, saleDetails } from "../details.js";
import { problem } from "../problems.js";
import { shortDay } from "../rules/dates.js";
import { roundMoney, roundQty } from "../rules/money.js";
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

export const getTotal = defineTool({
  name: "get_total", does: "read", agents: ["front_desk", "sales", "purchase"], short: "work out an amount: quantity times rate, and a total",
  description:
    "Works out what quantities at a rate come to, each line and all together. It only calculates: nothing is read from the shop and nothing is saved. " +
    "Use it whenever the person asks what something comes to ('how much is that', 'kitna banega', 'total kya hua'), also before or beside a card, and give that figure first. " +
    "Do not use it for figures that stand in the records: bills, balances, reports and stock have their own tools, and a card works out its own total. " +
    "Take quantity and rate from the person or from a tool answer; when one of them is not known, ask for it. " +
    "It returns the amount of each line, the sum, and the total after discount and extra cost.",
  input: {
    rows: z.array(z.object({
      what: z.string().min(1).max(120).describe("What it is, in a few words."),
      qty: z.number().positive().max(999_999_999).describe("The quantity as it was said."),
      holds: z.number().positive().max(999_999_999).nullable().describe("Only when the rate is for a smaller unit than the quantity: how many of that unit one of the quantity holds, so 24 for 2 cartons of 24 pieces with a rate per piece. Otherwise null."),
      rate: z.number().min(0).max(999_999_999).describe("The money for one."),
    })).min(1).max(100).describe("One entry per product or rate."),
    discount: z.number().min(0).max(999_999_999).nullable().describe("Money taken off all of it; null when there is none."),
    extra: z.number().min(0).max(999_999_999).nullable().describe("Delivery, tax or another cost on top; null when there is none."),
  },
  show: ["none"], roles: ALL, sections: ["sales", "products", "stock", "purchases"], step: 2,
  example: { say: "what do 12 blue mugs at 450 come to?", input: { rows: [{ what: "blue mugs", qty: 12, holds: null, rate: 450 }], discount: null, extra: null } },
  busy: "Working it out",
  async run({ rows, discount, extra }, run) {
    const lines = rows.map(({ what, qty: count, holds, rate }) => ({ what, quantity: roundQty(count * (holds ?? 1)), rate, amount: roundMoney(count * (holds ?? 1) * rate) }));
    const sum = roundMoney(lines.reduce((all, line) => all + line.amount, 0));
    const total = roundMoney(sum - (discount ?? 0) + (extra ?? 0));
    if (total < 0) return problem("wrong_discount", "The discount is more than all of it.", "Ask for the discount again.");
    return { data: { currency: run.mine.shop.currency, lines, sum, ...(discount === null ? {} : { discount }), ...(extra === null ? {} : { extra }), total, saved: false } };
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
