import { z } from "zod";
import { defineTool } from "../registry.js";
import { shortDay } from "../rules/dates.js";
import { attention, overviewTiles, saleView, type View } from "../views.js";
import { ALL } from "./fields.js";
import { openSale, saleForModel, salesToday } from "./reading.js";
import { remember } from "./shared.js";

export const getOverview = defineTool({
  name: "get_overview",
  does: "read",
  agents: ["front_desk"],
  short: "today's key figures of the business",
  description:
    "Gives the key figures of the shop at this moment: today's sales, what customers owe, how many products there are, how many are low or out of stock, the value of the stock at buy price, and the products that need attention first. " +
    "Use it for open questions such as 'how is business today' or 'what needs my attention', and for one figure of today such as 'how much did we sell today', then with show none. " +
    "Do not use it for one product (find_product) or for the full list of low products (the stock specialist). " +
    "Nothing has to be called first. " +
    "It returns only what this person's role may see; not_here_yet names figures the app does not have yet, which is not the same as zero.",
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
    // the parts of the later steps, named so that nobody takes them for zero
    const missing = ["money to pay", "cash", "expenses", "profit"];
    const view = (tiles: typeof sold.tiles, list: ReturnType<typeof attention>): { view?: View } =>
      (show === "dashboard" ? { view: { type: "dashboard", title: "Your business", note: day, tiles, attention: list } } : {});
    if (stock === null) return { data: { day, ...sold.data, not_here_yet: missing }, ...view(sold.tiles, []) };
    remember(run, stock.attention);
    return {
      data: {
        day, ...sold.data, products: stock.products, low_stock: stock.low, out_of_stock: stock.out,
        ...(stock.value === undefined ? {} : { stock_value_at_buy_price: stock.value, products_without_buy_price: stock.value_unknown }),
        needs_attention: stock.attention.map(({ id, ...row }) => ({ product_id: id, ...row })), not_here_yet: missing,
      },
      ...view([...sold.tiles, ...overviewTiles(stock, run.mine.shop.currency)], attention(stock)),
    };
  },
});

export const findRecord = defineTool({
  name: "find_record",
  does: "read",
  agents: ["front_desk"],
  short: "open a sale, purchase, order, payment or expense by its number",
  description:
    "Opens one record of the shop by the number that is printed on it: a sale, a purchase, an order, a payment or an expense. " +
    "Use it when a person names a number, such as 'show me bill 1042'. " +
    "Do not use it to search by name or date; the specialists have lists for that. " +
    "Nothing has to be called first. " +
    "It returns the record with its lines and payments, or no row when this number does not exist or belongs to another person's work.",
  input: { number: z.string().min(1).max(30).describe("The number exactly as the person wrote it, for example 1042.") },
  show: ["none", "table"],
  roles: ALL,
  sections: ["sales", "purchases", "orders", "cash", "expenses"],
  step: 3,
  example: { say: "show me bill 1042", input: { number: "1042" } },
  busy: "Opening the record",
  async run({ number }, run, show) {
    const no = Number(number.replace(/[^0-9]/g, ""));
    // purchases, orders and expenses get their numbers in later steps
    const sale = no >= 1 && no <= 2_000_000_000 ? await openSale(run, no) : null;
    if (sale === null) return { data: { rows: [], checked: `sales and returns with the number ${number}` } };
    return { data: saleForModel(sale), ...(show === "table" ? { view: saleView(sale, run.mine.shop.currency) } : {}) };
  },
});
