import { z } from "zod";
import { Id, REASONS } from "../inputs.js";
import { problem } from "../problems.js";
import { defineTool } from "../registry.js";
import { isDay, shortDay } from "../rules/dates.js";
import { categoryTable, historyTable, productTable, REASONS as REASON_TEXT } from "../views.js";
import { expiryTable, placeTable } from "../staffViews.js";
import { countByCategory, PLACES, sees, SOON, sorted } from "./reading.js";
import { HEADS, maybeMoney, note, page, productId, qty, range, SELLERS, unit } from "./fields.js";
import { forModel, remember } from "./shared.js";

/** the most the database gives in one answer */
const WHOLE_SHOP = 5000;

export const listProducts = defineTool({
  name: "list_products",
  does: "read",
  agents: ["stock"],
  short: "list products, those that are low, out of stock or expire soon, or the goods of one godown",
  description:
    "Lists the products of the shop with stock and prices, counts them by category, lists goods that expire soon, or lists what lies in one place. " +
    "Use it for 'what is running out', 'show everything in one category', 'show all products', 'what expires this month', 'what is in the second godown', and with order and a small limit for 'the cheapest product' or 'what do I have most of'. " +
    "Do not use it to look up one product by name; find_product does that and forgives spelling mistakes. " +
    "Nothing has to be called first. " +
    "It returns rows, total_count and complete. When complete is false the list is cut: say how many there are in all and never present the part as everything.",
  input: {
    filter: z.enum(["all", "low", "out", "expiring"]).describe("low = at or below the low stock mark, out of stock included; out = nothing left; expiring = goods whose supplier bill gave a date that is over or comes soon, nearest first; all = every product."),
    within_days: z.number().int().min(0).max(1000).nullable().describe("Only with expiring: up to how many days from today, 0 for goods that are expired by today. null for the usual 30 days and for every other filter."),
    place: z.string().max(60).nullable().describe("Only for 'what is in this godown': the name of one place exactly as the facts write it, together with the filter all. null for the whole business."),
    category: z.string().max(60).nullable().describe("The category as the shop writes it; null for all categories."),
    order: z.enum(["name", "price_low", "price_high", "stock_low", "stock_high"]).describe("The app sorts all products before it cuts the list. price_low = lowest retail price first; stock_high = most in stock first; name when no order was asked. For 'the cheapest' take price_low with limit 1."),
    by_category: z.boolean().describe("true only for 'how many products are in each category': the answer is then one row per category with its number of products. Otherwise false."),
    ...page,
  },
  show: ["none", "table"],
  roles: SELLERS,
  sections: ["stock"],
  step: 2,
  example: { say: "what is running out?", input: { filter: "low", within_days: null, place: null, category: null, order: "name", by_category: false, limit: 50, offset: 0 } },
  busy: "Reading the products",
  async run({ filter, within_days, place, category, order, by_category, limit, offset }, run, show) {
    const { sections } = run.mine.shop;
    if (filter === "expiring") {
      if (!sections.includes("expiry")) return problem("not_in_use", "This shop does not keep expiry dates.", "Say so. The owner can switch on Expiry & batch in the business settings.");
      const days = within_days ?? SOON;
      const list = await run.shop.expiring({ today: run.today, days, category, limit, offset });
      const checked = `goods that expire within ${days} days${category === null ? "" : ` in ${category}`}`;
      const only = "only goods whose supplier bill was entered with a date are in this list";
      if (list.rows.length === 0) return { data: { rows: [], checked, remember_that: only } };
      remember(run, [...new Map(list.rows.map((row) => [row.product_id, { id: row.product_id, name: row.name }])).values()].slice(0, 5).reverse());
      return {
        data: {
          total_count: list.total, expired_already: list.expired, complete: offset + list.rows.length >= list.total, remember_that: only,
          rows: list.rows.map(({ product_id, name, base_unit, qty: left, expiry, days_left, value, purchase_no, supplier }) => ({
            product_id, name, quantity: left, base_unit, good_until: expiry, days_left,
            ...(purchase_no === undefined ? {} : { buy_value: value ?? "not known", purchase_no, supplier }),
          })),
        },
        ...(show === "table" ? { view: expiryTable(list.rows, list.total, `within ${days} days${category === null ? "" : `, ${category}`}`) } : {}),
      };
    }
    if (place !== null) {
      if (!sees(run.mine, ...PLACES)) return problem("not_in_use", "This shop does not keep its goods in several places.", "Say so. The owner can switch on Godown / branches in the business settings.");
      const { rows: all } = await run.shop.places();
      const wanted = all.find((row) => row.name.toLowerCase() === place.trim().toLowerCase());
      if (wanted === undefined) return problem("not_found", "There is no place with this name.", `The places are: ${all.map((row) => row.name).join(", ")}. Ask which one is meant.`);
      const goods = await run.shop.placeStock(wanted.id, null, limit, offset);
      if (goods.rows.length === 0) return { data: { rows: [], checked: `the goods in ${goods.name}` } };
      remember(run, goods.rows.slice(0, 5).map((row) => ({ id: row.product_id, name: row.name })).reverse());
      return {
        data: {
          place: goods.name, total_count: goods.total, complete: offset + goods.rows.length >= goods.total,
          rows: goods.rows.map(({ product_id, name, base_unit, qty: here, stock }) => ({ product_id, name, base_unit, in_this_place: here, stock_in_all_places: stock })),
        },
        ...(show === "table" ? { view: placeTable(goods) } : {}),
      };
    }
    const whole = by_category || order !== "name";
    const found = await run.shop.listProducts({ filter, category, query: null, limit: whole ? WHOLE_SHOP : limit, offset: whole ? 0 : offset });
    const { total, categories } = found;
    const rows = whole && !by_category ? sorted(found.rows, order).slice(offset, offset + limit) : found.rows;
    const what = `${{ all: "all products", low: "products that are low or out of stock", out: "products that are out of stock" }[filter]}${category === null ? "" : ` in ${category}`}`;
    if (rows.length === 0) return { data: { rows: [], checked: what, categories_of_the_shop: categories } };
    if (by_category) {
      const counts = countByCategory(rows);
      return {
        data: { categories: counts, total_products: total, complete: rows.length >= total },
        ...(show === "table" ? { view: categoryTable(counts) } : {}),
      };
    }
    remember(run, rows.slice(0, 5).reverse());
    const title = { all: "Products", low: "Low stock", out: "Out of stock" }[filter];
    return {
      data: { rows: rows.map(forModel), total_count: total, complete: offset + rows.length >= total },
      ...(show === "table" ? { view: productTable(title, rows, total, run.mine.shop.currency, category) } : {}),
    };
  },
});

export const getStockHistory = defineTool({
  name: "get_stock_history",
  does: "read",
  agents: ["stock"],
  short: "show every movement of one product's stock",
  description:
    "Shows every movement of one product in a range of days: opening stock, goods that came in, damaged, lost, found, used, expired and counted, each with the stock after it and the person who saved it. " +
    "Use it for 'why is there so little left', 'who changed this' or 'when did it come in'. " +
    "Do not use it for the stock of this moment; find_product answers that. " +
    "Call find_product first to get the product_id. " +
    "It returns the newest movement first, with total_count and complete.",
  input: { product_id: productId, ...range },
  show: ["none", "table"],
  roles: HEADS,
  sections: ["stock"],
  step: 2,
  example: { say: "where did the blue mugs go this month?", input: { product_id: "00000000-0000-4000-8000-000000000001", from: "2026-01-01", to: "2026-01-31" } },
  busy: "Reading the stock history",
  async run({ product_id, from, to }, run, show) {
    if (!isDay(from) || !isDay(to) || from > to) return problem("wrong_dates", "These days are not a valid range.", "Work the days out again from today's date in the facts.");
    const history = await run.shop.stockHistory(product_id, from, to, run.zone, 100);
    remember(run, [history.product]);
    const days = `${shortDay(from)} to ${shortDay(to)}`;
    const now = { name: history.product.name, in_stock_now: history.product.stock, base_unit: history.product.base_unit };
    if (history.rows.length === 0) return { data: { ...now, rows: [], checked: `movements of ${history.product.name} from ${days}` } };
    return {
      data: {
        ...now, total_count: history.total, complete: history.rows.length >= history.total,
        rows: history.rows.map((row) => ({ when: row.at, what: REASON_TEXT[row.reason] ?? row.reason, change: row.change, stock_after: row.stock_after, by: row.by, note: row.note })),
      },
      ...(show === "table" ? { view: historyTable(history, run.zone, days) } : {}),
    };
  },
});

export const prepareProduct = defineTool({
  name: "prepare_product",
  does: "prepare",
  agents: ["stock"],
  short: "add a product, or change its name, category, units or low stock mark",
  description:
    "Prepares a card that adds one new product, or changes the details of one product. Nothing is saved until the person presses Allow. " +
    "Use it for 'add a product' and for changes of name, category, units, nicknames or the low stock mark. " +
    "Do not use it for the price of a product that exists (prepare_price_change), for its stock (prepare_stock_adjustment or prepare_stock_count) or for a file with many products (prepare_import). " +
    "Call find_product first: for a change to get the product_id, for a new product to be sure that it is not there already. " +
    "For a change, send null for everything that stays as it is. " +
    "It returns what the card shows and its warnings.",
  input: {
    product_id: Id.nullable().describe("null for a new product; for a change the product_id from find_product."),
    name: z.string().min(1).max(120).describe("The name as the person writes it, with the size when it is part of the name. For a change without a new name, the name it has now."),
    category: z.string().max(60).nullable().describe("Only a category the person named or one that the shop uses already; null when none was said."),
    base_unit: z.string().min(1).max(30).describe("The smallest unit it is counted and priced in: piece, kg, litre, packet. For a change, the unit it has now."),
    units: z.array(z.object({
      name: z.string().min(1).max(30).describe("Name of the bigger unit, for example dozen or carton."),
      contains: qty.describe("How many base units are in one of it."),
    })).max(10).nullable().describe("Bigger units the person named, without the base unit; null when none were said or they stay as they are. For a change send the full new list."),
    nicknames: z.array(z.string().min(1).max(80).describe("One other name.")).max(20).nullable()
      .describe("Other names people use for it, also in another spelling; null when none were said or they stay as they are. For a change send the full new list."),
    low_stock_at: z.number().min(0).max(1_000_000).nullable().describe("Warn when the stock falls to this many base units; null when the person did not say."),
    opening: z.object({
      qty: qty.describe("How many are in the shop now, in the unit beside it."),
      unit: unit.describe("The unit of this quantity: the base unit or one of units."),
      cost: maybeMoney("Buy price for one of this unit; null when the person did not say it. Never guess it from the selling price."),
    }).nullable().describe("The stock that is there now; only for a new product, null when none was said."),
    retail: maybeMoney("Selling price per base unit to walk-in customers; only for a new product, otherwise null."),
    wholesale: maybeMoney("Selling price per base unit to shops; only for a new product, otherwise null."),
  },
  roles: HEADS,
  sections: ["products"],
  step: 2,
  example: {
    say: "add Blue Mug, 40 pieces bought at 320, sell at 450, wholesale 400",
    input: {
      product_id: null, name: "Blue Mug", category: null, base_unit: "piece", units: null, nicknames: null, low_stock_at: null,
      opening: { qty: 40, unit: "piece", cost: 320 }, retail: 450, wholesale: 400,
    },
  },
  busy: "Preparing the product",
  card: "product",
  toInput: (input) => (input.product_id !== null && (input.retail !== null || input.wholesale !== null)
    ? problem("wrong_tool", "Prices of a product that exists are changed with prepare_price_change.", "Call prepare_price_change for the price; leave retail and wholesale null here.")
    : input),
});

export const preparePriceChange = defineTool({
  name: "prepare_price_change",
  does: "prepare",
  agents: ["stock"],
  short: "change retail or wholesale prices",
  description:
    "Prepares one card with new selling prices for one or more products. Nothing is saved until the person presses Allow. " +
    "Use it whenever a retail or wholesale price of an existing product changes; put all products of one message on one card. " +
    "Do not use it for the buy price, which comes with the goods, or for a new product (prepare_product). " +
    "Call find_product first for every product. " +
    "Prices are per base unit. For 'raise by 10 percent' use by_percent and leave the prices null; the app calculates. " +
    "It returns the old and the new prices and warns when a price is below the buy price.",
  input: {
    items: z.array(z.object({
      product_id: productId,
      retail: maybeMoney("The new retail price per base unit; null when it stays."),
      wholesale: maybeMoney("The new wholesale price per base unit; null when it stays."),
    })).min(1).max(200).describe("One entry per product. When the person says only 'price', it is the retail price."),
    by_percent: z.object({
      percent: z.number().min(-90).max(500).describe("10 raises by 10 percent, -5 lowers by 5 percent."),
      which: z.enum(["retail", "wholesale", "both"]).describe("Which prices change; retail when the person says only 'price'."),
    }).nullable().describe("Only when the person gave a percentage instead of new prices; otherwise null."),
  },
  roles: HEADS,
  sections: ["products"],
  step: 2,
  example: { say: "make the blue mug 480", input: { items: [{ product_id: "00000000-0000-4000-8000-000000000001", retail: 480, wholesale: null }], by_percent: null } },
  busy: "Preparing the new prices",
  card: "prices",
});

export const prepareStockAdjustment = defineTool({
  name: "prepare_stock_adjustment",
  does: "prepare",
  agents: ["stock"],
  short: "record goods that came in, or were damaged, lost, found, used or expired",
  description:
    "Prepares a card for stock of one product that changed: goods came in, or were found, damaged, lost, used in the shop or expired. Nothing is saved until the person presses Allow. " +
    "Use it when the person says how many came or went. " +
    "Do not use it when they say how many are there after counting; that is prepare_stock_count. " +
    "Call find_product first. " +
    "It returns the stock before and after. Goods cannot go out below zero.",
  input: {
    product_id: productId,
    change: z.number().positive().max(1_000_000).describe("How many came or went, always above zero; the reason says in which direction."),
    unit,
    reason: z.enum(REASONS).describe("received = goods came in from outside; found = turned up again; damaged = broken; lost = missing or stolen; own_use = used in the shop or taken home; expired = past its date. Ask when it is not clear why stock went down."),
    cost: maybeMoney("Buy price for one of the unit above; only with received, null when it was not said."),
    note,
  },
  roles: HEADS,
  sections: ["stock"],
  step: 2,
  example: { say: "3 blue mugs broke", input: { product_id: "00000000-0000-4000-8000-000000000001", change: 3, unit: "piece", reason: "damaged", cost: null, note: null } },
  busy: "Preparing the stock change",
  card: "adjust",
});

export const prepareStockCount = defineTool({
  name: "prepare_stock_count",
  does: "prepare",
  agents: ["stock"],
  short: "record a physical count of the stock",
  description:
    "Prepares one card for a physical count of one or more products. The app works out the difference to the record. Nothing is saved until the person presses Allow. " +
    "Use it when the person says how many are really there: 'I counted 38 mugs'. " +
    "Do not use it when they say how many came or went; that is prepare_stock_adjustment. " +
    "Call find_product first for every product. " +
    "Give the counted numbers as they were said. A count in two units, such as 2 cartons and 5 pieces, is two entries of the same product; the app adds them. " +
    "It returns every difference.",
  input: {
    items: z.array(z.object({
      product_id: productId,
      counted: z.number().min(0).max(1_000_000).describe("The number that was counted, in the unit beside it; 0 when nothing is left."),
      unit,
    })).min(1).max(200).describe("One entry per product and unit that was counted. Leave out products that were not counted; never send 0 for them."),
  },
  roles: HEADS,
  sections: ["stock"],
  step: 2,
  example: { say: "I counted 38 blue mugs", input: { items: [{ product_id: "00000000-0000-4000-8000-000000000001", counted: 38, unit: "piece" }] } },
  busy: "Preparing the count",
  card: "count",
});

export const prepareProductArchive = defineTool({
  name: "prepare_product_archive",
  does: "prepare",
  agents: ["stock"],
  short: "take a product off the list",
  description:
    "Prepares a card that takes one product off the list because the shop no longer sells it. Its history stays. Nothing is saved until the person presses Allow. " +
    "Use it for 'delete', 'remove' or 'we do not sell this any more'. " +
    "Do not use it when a product is only out of stock. " +
    "Call find_product first. " +
    "It returns the stock that is still in the record.",
  input: { product_id: productId },
  roles: HEADS,
  sections: ["products"],
  step: 2,
  example: { say: "we do not sell the red plate any more", input: { product_id: "00000000-0000-4000-8000-000000000002" } },
  busy: "Preparing the change",
  card: "archive",
});

const column = (what: string) => z.string().max(60).nullable().describe(`Heading of the column with ${what}, exactly as the file has it; null when the file has none.`);

export const prepareImport = defineTool({
  name: "prepare_import",
  does: "prepare",
  agents: ["stock"],
  short: "add many products from an Excel file",
  description:
    "Prepares one card that adds the products of an Excel file. Nothing is saved until the person presses Allow. " +
    "Use it when an Excel file with a product list is attached; the facts show its headings and first rows. " +
    "Do not use it for a few products written in the message (prepare_product) and do not type rows of the file yourself. " +
    "Nothing has to be called first. Decide from the headings and the first rows which column holds what. Ask only when two columns could both be the price. " +
    "Products that are in the shop already stay as they are. " +
    "It returns how many are new, how many are known and which rows have a problem.",
  input: {
    file_id: Id.describe("The file_id of the attached file in the facts."),
    columns: z.object({
      name: z.string().min(1).max(60).describe("Heading of the column with the product name, exactly as the file has it."),
      category: column("the category"),
      unit: column("the unit"),
      qty: column("the stock that is there now"),
      cost: column("the buy price"),
      retail: column("the retail price"),
      wholesale: column("the wholesale price"),
    }).describe("Which heading of the file belongs to which detail."),
  },
  roles: HEADS,
  sections: ["products"],
  step: 2,
  example: {
    say: "add these (with a file)",
    input: { file_id: "00000000-0000-4000-8000-000000000003", columns: { name: "Item", category: null, unit: "Unit", qty: "Stock", cost: "Buy", retail: "Price", wholesale: null } },
  },
  busy: "Reading the file",
  card: "import",
});

export const prepareWarehouseTransfer = defineTool({
  name: "prepare_warehouse_transfer",
  does: "prepare",
  agents: ["stock"],
  short: "move stock between warehouses",
  description:
    "Prepares a card that moves stock of one product from one warehouse to another. Nothing is saved until the person presses Allow. " +
    "Use it when goods change their place but stay in the business. " +
    "Do not use it for goods that were sold, bought or lost. " +
    "Call find_product first; the warehouses with their ids are in the facts. " +
    "It returns the stock of both places before and after.",
  input: {
    product_id: productId, qty, unit,
    from_id: Id.describe("The warehouse the goods leave, from the facts."),
    to_id: Id.describe("The warehouse the goods go to, from the facts."),
  },
  roles: HEADS,
  sections: ["warehouse"],
  step: 7,
  example: {
    say: "move 2 cartons of blue mugs to the second godown",
    input: {
      product_id: "00000000-0000-4000-8000-000000000001", qty: 2, unit: "carton",
      from_id: "00000000-0000-4000-8000-000000000004", to_id: "00000000-0000-4000-8000-000000000005",
    },
  },
  busy: "Preparing the transfer",
  card: "transfer",
});
