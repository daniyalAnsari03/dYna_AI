import { z } from "zod";
import { Id, REASONS } from "../inputs.js";
import { problem } from "../problems.js";
import { wasCounted } from "../mentions.js";
import { defineTool, usesSizes } from "../registry.js";
import { isDay, shortDay } from "../rules/dates.js";
import { categoryTable, goodsTable, historyTable, productTable, REASONS as REASON_TEXT, styleHistoryTable } from "../views.js";
import { choiceOf, rateNotSaid } from "../said.js";
import { thaanUnit } from "../thaanWork.js";
import { ALL_SIZES, colourWord, eachSize, goodsForModel, isStyle, sizeWord, styleChange, styleId } from "./goods.js";
import { expiryTable, placeTable } from "../staffViews.js";
import { countByCategory, PLACES, sees, SOON, sorted } from "./reading.js";
import { fromStock, HEADS, maybeMoney, money, note, page, per, productId, qty, range, SELLERS, unit } from "./fields.js";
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
    order: z.enum(["name", "price_low", "price_high", "stock_low", "stock_high"]).describe("The app sorts all products before it cuts the list. price_low = lowest retail rate first; stock_high = most in stock first; name when no order was asked. For 'the cheapest' take price_low with limit 1."),
    by_category: z.boolean().describe("true only for 'how many products are in each category': the answer is then one row per category with its number of products. Otherwise false."),
    ...page,
  },
  show: ["none", "table"],
  roles: SELLERS,
  sections: ["stock"],
  step: 2,
  example: { say: "what is running out?", input: { filter: "low", within_days: null, place: null, category: null, order: "name", by_category: false, limit: 50, offset: 0 } },
  busy: "Reading the products",
  sizes: {
    text: "A product in sizes and colours is one row with a style_id; low and out name only its sizes and colours that are low or out. For the stock of every size of one product use find_product.",
  },
  async run({ filter, within_days, place, category, order, by_category, limit, offset }, run, show) {
    const { sections } = run.mine.shop;
    if (filter === "expiring") {
      if (!sections.includes("expiry")) return problem("not_in_use", "This shop does not keep expiry dates.", "Say so. The owner can switch on Expiry dates in the business settings.");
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
    if (usesSizes(run.mine)) {
      const found = await run.shop.goods({ filter, category, query: null, limit: whole ? WHOLE_SHOP : limit, offset: whole ? 0 : offset });
      const fits = (state: string) => filter === "all" || state === "out" || (filter === "low" && state === "low");
      const all = found.rows.map((row) => ("rows" in row ? { ...row, rows: row.rows.filter((part) => fits(part.state)) } : row));
      const rows = whole && !by_category ? sorted(all, order).slice(offset, offset + limit) : all;
      if (rows.length === 0) return { data: { rows: [], checked: `${filter === "all" ? "all products" : `products that are ${filter}`}${category === null ? "" : ` in ${category}`}`, categories_of_the_shop: found.categories } };
      if (by_category) {
        const counts = countByCategory(rows);
        return { data: { categories: counts, total_products: found.total, complete: rows.length >= found.total }, ...(show === "table" ? { view: categoryTable(counts) } : {}) };
      }
      remember(run, rows.slice(0, 5).map((row) => ("rows" in row ? { id: row.id, name: `${row.name} (style_id, all sizes and colours)` } : row)).reverse());
      return {
        data: { rows: rows.map((row) => ("rows" in row ? goodsForModel(row, filter) : forModel(row))), total_count: found.total, complete: offset + rows.length >= found.total },
        ...(show === "table" ? { view: goodsTable({ all: "Products", low: "Low stock", out: "Out of stock" }[filter], await run.shop.withRates(rows), found.total, run.mine.shop.currency, category) } : {}),
      };
    }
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
      data: { rows: rows.map((row) => forModel(row)), total_count: total, complete: offset + rows.length >= total },
      ...(show === "table" ? { view: productTable(title, await run.shop.withRates(rows), total, run.mine.shop.currency, category) } : {}),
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
  sizes: { text: ALL_SIZES },
  async run({ product_id, from, to }, run, show) {
    if (!isDay(from) || !isDay(to) || from > to) return problem("wrong_dates", "These days are not a valid range.", "Work the days out again from today's date in the facts.");
    const style = await isStyle(run, product_id);
    if (style !== null) {
      const history = await run.shop.styleHistory(style.id, from, to, run.zone, 100);
      const { total, rows } = history;
      return {
        data: {
          name: style.name, total_count: total, complete: rows.length >= total, ...(rows.length === 0 ? { checked: `movements of all sizes and colours of ${style.name} from ${shortDay(from)} to ${shortDay(to)}` } : {}),
          rows: rows.map((row) => ({ when: row.at, which: row.part, what: REASON_TEXT[row.reason] ?? row.reason, change: row.change, stock_after: row.stock_after, by: row.by, note: row.note })),
        },
        ...(show === "table" ? { view: styleHistoryTable(history, run.zone) } : {}),
      };
    }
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

const aboutIt = z.string().max(500).nullable().describe("A few words about the product, such as the cloth, the width or what it is for, only when the person gave them. null when nothing was said or it stays; an empty text takes it away.");

export const prepareProduct = defineTool({
  name: "prepare_product",
  does: "prepare",
  agents: ["stock"],
  short: "add a product, or change its name, category, units, description or low stock mark",
  description:
    "Prepares a card that adds one new product, or changes the details of one product. Nothing is saved until the person presses Allow. " +
    "Use it for 'add a product' and for changes of name, category, units, nicknames, description or the low stock mark. " +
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
      cost: maybeMoney("The purchase rate as it was said; null when the person did not say it. Never guess it from the selling rate."),
      cost_per: per("this purchase rate"),
    }).nullable().describe("The stock that is there now; only for a new product, null when none was said."),
    description: aboutIt,
    retail: maybeMoney("Selling rate per base unit to walk-in customers; only for a new product, otherwise null."),
    wholesale: maybeMoney("Selling rate per base unit to shops; only for a new product, otherwise null."),
  },
  roles: HEADS,
  sections: ["products"],
  step: 2,
  example: {
    say: "add Blue Mug, 40 pieces bought at 320, sell at 450, wholesale 400",
    input: {
      product_id: null, name: "Blue Mug", category: null, base_unit: "piece", units: null, nicknames: null, low_stock_at: null,
      opening: { qty: 40, unit: "piece", cost: 320, cost_per: null }, description: null, retail: 450, wholesale: 400,
    },
  },
  busy: "Making the card",
  card: "product",
  sizes: { text: "Do not use it for a product that comes in sizes or colours, new or changed; that is prepare_sized_product. When the person named no size and no colour, use this tool, also for cloth from a roll." },
  toInput: (input) => (input.product_id !== null && (input.retail !== null || input.wholesale !== null)
    ? problem("wrong_tool", "Prices of a product that exists are changed with prepare_price_change.", "Call prepare_price_change for the price; leave retail and wholesale null here.")
    : input),
});

export const preparePriceChange = defineTool({
  name: "prepare_price_change",
  does: "prepare",
  agents: ["stock"],
  short: "change retail or wholesale rates",
  description:
    "Prepares one card with new selling rates for one or more products. Nothing is saved until the person presses Allow. " +
    "Use it whenever a retail or wholesale rate of an existing product changes or is set for the first time, also when somebody says what it will be sold for from now on; put all products of one message on one card. " +
    "Do not use it for the purchase rate (prepare_buy_price) or for a new product (prepare_product). " +
    "Call find_product first for every product. " +
    "Prices are per base unit. For 'raise by 10 percent' use by_percent and leave the prices null; the app calculates. " +
    "It returns the old and the new prices and warns when a price is below the purchase rate.",
  input: {
    items: z.array(z.object({
      product_id: productId,
      retail: maybeMoney("The new retail rate per base unit; null when it stays."),
      wholesale: maybeMoney("The new wholesale rate per base unit; null when it stays."),
    })).min(1).max(200).describe("One entry per product. When the person says only 'price', it is not known which rate is meant: ask purchase, retail or wholesale, never choose."),
    by_percent: z.object({
      percent: z.number().min(-90).max(500).describe("10 raises by 10 percent, -5 lowers by 5 percent."),
      which: z.enum(["retail", "wholesale", "both"]).describe("Which rates change. When the person says only 'price', ask."),
    }).nullable().describe("Only when the person gave a percentage instead of new prices; otherwise null."),
  },
  roles: HEADS,
  sections: ["products"],
  step: 2,
  example: { say: "make the retail rate of the blue mug 480", input: { items: [{ product_id: "00000000-0000-4000-8000-000000000001", retail: 480, wholesale: null }], by_percent: null } },
  busy: "Making the card",
  card: "prices",
  toInput: async (input, run) => {
    const { by_percent } = input;
    const unsaid = rateNotSaid(run, by_percent === null ? { retail: input.items.some((item) => item.retail !== null), wholesale: input.items.some((item) => item.wholesale !== null) }
      : { retail: by_percent.which !== "wholesale", wholesale: by_percent.which !== "retail" });
    if (unsaid !== null) return unsaid;
    const items = await eachSize(run, input.items);
    return "problem" in items ? items : { ...input, items };
  },
  sizes: {
    text: `${ALL_SIZES} 'XL ki price 3800' without a colour is the style_id with size XL: it changes XL in every colour; never ask which colour. The price of a set is changed with prepare_set.`,
    input: {
      items: z.array(z.object({
        product_id: productId.describe("The style_id for the whole product or for one size of it in every colour; the product_id for one size and colour, and for a product without sizes."),
        size: sizeWord.nullable().describe("Only with a style_id: the one size whose price changes, in every colour. null for all sizes."),
        retail: maybeMoney("The new retail rate per base unit; null when it stays."),
        wholesale: maybeMoney("The new wholesale rate per base unit; null when it stays."),
      })).min(1).max(200).describe("One entry per product or size with a new price. When the person says only 'price', it is not known which rate is meant: ask purchase, retail or wholesale, never choose."),
    },
    example: { say: "make the XL of the example suit 3800", input: { items: [{ product_id: "00000000-0000-4000-8000-000000000009", size: "XL", retail: 3800, wholesale: null }], by_percent: null } },
  },
});

const lengths = z.array(z.number().positive().max(1_000_000)).max(500).nullable().describe("Only for goods that come in as thaans of different length: one number per thaan in base units. null when the thaans are equal, when nothing was said about them, and for goods that leave.");

export const prepareStockAdjustment = defineTool({
  name: "prepare_stock_adjustment",
  does: "prepare",
  agents: ["stock"],
  short: "record goods that came in without a supplier bill, or were damaged, lost, found, used or expired",
  description:
    "Prepares a card for stock of one product that changed: goods came in, or were found, damaged, lost, used in the shop or expired. Nothing is saved until the person presses Allow. " +
    "Use it when the person says how many came or went. " +
    "Do not use it when they say how many are there after counting (prepare_stock_count), and not when a supplier is named or money is owed for the goods: that is a supplier bill (the purchase specialist). " +
    "Call find_product first. " +
    "It returns the stock before and after. Goods cannot go out below zero.",
  input: {
    product_id: productId,
    change: z.number().positive().max(1_000_000).describe("How many came or went, always above zero; the reason says in which direction."),
    unit,
    reason: z.enum(REASONS).describe("received = goods came in from outside; found = turned up again; damaged = broken; lost = missing or stolen; own_use = used in the shop or taken home; expired = past its date. Ask when it is not clear why stock went down."),
    cost: maybeMoney("The purchase rate as it was said; only with received, null when it was not said."),
    cost_per: per("this purchase rate"),
    from_stock: fromStock, thaans: lengths,
    note,
  },
  roles: HEADS,
  sections: ["stock"],
  step: 2,
  example: { say: "3 blue mugs broke", input: { product_id: "00000000-0000-4000-8000-000000000001", change: 3, unit: "piece", reason: "damaged", cost: null, cost_per: null, from_stock: null, thaans: null, note: null } },
  busy: "Making the card",
  card: "adjust",
  toInput: (input, run) => {
    const { others, from_stock, ...first } = input as typeof input & { others?: { product_id: string; change: number; unit: string }[] | null };
    const stock = choiceOf(run, from_stock);
    return (others ?? []).length === 0 ? { ...first, stock }
      : { ...first, stock, items: [{ product_id: first.product_id, change: first.change, unit: first.unit, stock, thaans: first.thaans }, ...others!.map((item) => ({ ...item, stock }))] };
  },
  sizes: {
    text: "Each size and colour has its own product_id. Put several of them that came or went for the same reason on one card: the first in the fields above, the rest in others.",
    input: {
      others: z.array(z.object({ product_id: productId, change: z.number().positive().max(1_000_000).describe("How many of this one."), unit })).max(200).nullable()
        .describe("More sizes and colours of the same product with the same reason and purchase rate; null when it is only one."),
    },
    example: { say: "the blue suit in M and L got damaged, one each", input: {
      product_id: "00000000-0000-4000-8000-000000000001", change: 1, unit: "piece", reason: "damaged", cost: null, cost_per: null, from_stock: null, thaans: null, note: null,
      others: [{ product_id: "00000000-0000-4000-8000-000000000002", change: 1, unit: "piece" }],
    } },
  },
});

const S1 = "00000000-0000-4000-8000-000000000001";
export const prepareThaans = defineTool({
  name: "prepare_thaans",
  does: "prepare",
  agents: ["stock"],
  short: "write how the stock is divided into thaans, each with its own length",
  description:
    "Prepares one card that writes down how the stock that is there lies in thaans: how many there are and how long each one is. Quantity, value and rates stay the same. Nothing is saved until the person presses Allow. " +
    "Use it for 'divide my stock into thaans', 'the red one has 3 thaan of 25 gaz and one of 18', and when a sale needs a thaan but the stock is not divided yet. " +
    "Do not use it for goods that come in (they are divided on their own card), for a new quantity (prepare_stock_count) or for how many gaz a thaan has in general (units of prepare_product). " +
    "Call find_product first. " +
    "When all thaans are equal send each; when lengths were said one by one send lengths; when nothing was said about the length send null in both, then the app takes the length of the unit thaan and the card shows it. " +
    "It returns what is divided and what is left over without a thaan.",
  input: {
    items: z.array(z.object({
      product_id: productId,
      from_stock: fromStock,
      each: z.number().positive().max(1_000_000).nullable().describe("The length when every thaan is the same, in base units; otherwise null."),
      lengths: z.array(z.number().positive().max(1_000_000)).max(500).nullable().describe("One number per thaan, in base units, when they differ: 3 of 25 and one of 18 is 25, 25, 25, 18. Otherwise null."),
    })).min(1).max(200).describe("One entry per product, size and colour."),
    again: z.boolean().describe("true only when the stock is divided already and the person wants another division; otherwise false."),
  },
  roles: HEADS,
  sections: ["stock"],
  step: 2,
  example: { say: "the blue cotton has 3 thaan of 25 gaz and one of 18", input: { items: [{ product_id: S1, from_stock: null, each: null, lengths: [25, 25, 25, 18] }], again: false } },
  busy: "Making the card",
  card: "thaans",
  sizes: { text: `${ALL_SIZES} Send the style_id when all its colours are divided in the same way.` },
  async toInput({ items, again }, run) {
    const all = await eachSize(run, items);
    if ("problem" in all) return all;
    const products = new Map((await run.shop.products([...new Set(all.map((item) => item.product_id))])).map((row) => [row.id, row]));
    const missing = all.find((item) => item.each === null && (item.lengths ?? []).length === 0 && thaanUnit(products.get(item.product_id) ?? { base_unit: "", units: [] }) === null);
    if (missing !== undefined) return problem("missing_thaans", `How long is one thaan of ${products.get(missing.product_id)?.name ?? "this product"}?`, "Ask how many thaans there are and how long each one is.");
    // a colour that is finished has nothing to divide
    const kept = items.length < all.length ? all.filter((item) => (products.get(item.product_id)?.stock ?? 0) > 0) : all;
    return {
      again, items: kept.map(({ product_id, from_stock, each, lengths: long }) => {
        const stock = choiceOf(run, from_stock);
        return { product_id, which: stock?.which ?? null, rate: stock?.rate ?? null, thaans: long, each: (long ?? []).length > 0 ? null : each ?? thaanUnit(products.get(product_id)!)!.contains };
      }),
    };
  },
});

export const prepareBuyPrice = defineTool({
  name: "prepare_buy_price",
  does: "prepare",
  agents: ["stock", "purchase"],
  short: "set or change the purchase rate of goods that are in the shop",
  description:
    "Prepares one card with a purchase rate (purchase rate) for goods that are in stock. Nothing is saved until the person presses Allow. " +
    "Use it when the purchase rate was never written or is wrong: 'kharid ka rate 500 karo', 'set the purchase rate'. " +
    "Do not use it for selling rates (prepare_price_change) or for new goods, whose rate is on their own card. " +
    "Call find_product first; stock_by_purchase_rate shows whether there is old and new stock. " +
    "Earlier sales keep their cost and profit; money and suppliers do not change. " +
    "It returns the rate before and after.",
  input: {
    items: z.array(z.object({
      product_id: productId,
      price: money("The new purchase rate as it was said."),
      price_per: per("this purchase rate"),
      which: z.enum(["old", "new", "all"]).nullable().describe("Only when goods lie there at different rates: the old stock, the new stock, or all of it, as the person said it. null when nothing was said."),
      rate_now: maybeMoney("The rate of the stock that is changed, when the person named it: from 'the 550 one was 540' take 550. Otherwise null."),
    })).min(1).max(200).describe("One entry per product, size and colour."),
  },
  roles: HEADS,
  sections: ["products"],
  step: 2,
  example: { say: "the blue mug was bought at 320", input: { items: [{ product_id: S1, price: 320, price_per: null, which: null, rate_now: null }] } },
  busy: "Making the card",
  card: "buy_price",
  sizes: { text: ALL_SIZES },
  async toInput({ items }, run) {
    const all = await eachSize(run, items);
    return "problem" in all ? all : { items: all.map(({ rate_now, ...item }) => ({ ...item, rate: rate_now })) };
  },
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
      from_stock: fromStock,
    })).min(1).max(200).describe("One entry per product and unit that was counted. Leave out products that were not counted; never send 0 for them."),
  },
  roles: HEADS,
  sections: ["stock"],
  step: 2,
  example: { say: "I counted 38 blue mugs", input: { items: [{ product_id: "00000000-0000-4000-8000-000000000001", counted: 38, unit: "piece", from_stock: null }] } },
  busy: "Making the card",
  card: "count",
  toInput: (input, run) => (input.items.every((item) => item.counted !== 0 || wasCounted(run.heard, 0))
    ? { items: input.items.map(({ from_stock, ...item }) => ({ ...item, stock: choiceOf(run, from_stock) })) }
    : problem("not_counted", "Nobody said that a count was zero.", "Leave out products that were not counted. When no number was said at all, ask for it.")),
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
  busy: "Making the card",
  card: "archive",
  toInput: async (input, run) => ((await isStyle(run, input.product_id)) === null ? input : { ...input, style: true }),
  sizes: { text: "For a product in sizes and colours send its style_id as product_id: all of it goes off the list. For one size or colour of it use take_off of prepare_sized_product, for a set remove of prepare_set." },
});

const part = { size: sizeWord.nullable().describe("The size; null when the product has no sizes."), colour: colourWord.nullable().describe("The colour; null when the product has no colours.") };

export const prepareSizedProduct = defineTool({
  name: "prepare_sized_product",
  does: "prepare",
  agents: ["stock"],
  short: "add a product with its sizes and colours, or give a product new sizes, colours or other details",
  description:
    "Prepares one card for a product that comes in sizes, in colours or in both; cloth from a roll only when its colours were named. Nothing is saved until the person presses Allow. " +
    "Use it for a new one with all its sizes, colours and stock on ONE card, and to add or take off a size or a colour later, or to change name, category, units or low stock mark. " +
    "Do not use it for goods that came in for a product that is there (prepare_stock_adjustment, or a supplier bill), for new prices alone (prepare_price_change) or for a product without sizes and colours (prepare_product). " +
    "Call find_product first: for a change to get the style_id, for a new one to be sure that it is not there already. " +
    "For a change send null for everything that stays; the app keeps all other sizes and colours. " +
    "It returns what the card shows and its warnings.",
  input: {
    style_id: styleId.nullable().describe("null for a new product; for a change the style_id from find_product."),
    name: z.string().min(1).max(80).describe("The name of the whole product without size and colour. For a change without a new name, the name it has now."),
    category: z.string().max(60).nullable().describe("Only a category the person named or one that the shop uses already; null when none was said."),
    base_unit: z.string().min(1).max(30).nullable().describe("The unit it is counted and priced in: piece for suits and shoes, gaz or metre for cloth from a roll. null for a change that leaves it, and for pieces."),
    units: z.array(z.object({
      name: z.string().min(1).max(30).describe("Name of the bigger unit, for example thaan or dozen."),
      contains: z.number().positive().max(1_000_000).describe("How many base units are in one of it."),
    })).max(10).nullable().describe("Other units the person named, without the base unit; null when none were said. gaz and metre know each other already."),
    sizes: z.array(sizeWord).max(20).nullable().describe("New product: all its sizes, smallest first, as they are printed on the goods: 'S se XL' is S, M, L, XL. Change: only the sizes that come new. null for no sizes or no new ones."),
    colours: z.array(colourWord).max(30).nullable().describe("New product: all its colours in English, or the word the shop uses. Change: only the colours that come new. null for no colours or no new ones."),
    take_off: z.object({
      sizes: z.array(sizeWord).max(20).describe("Sizes the shop no longer sells; empty for none."),
      colours: z.array(colourWord).max(30).describe("Colours the shop no longer sells; empty for none."),
    }).nullable().describe("Only for a change that takes sizes or colours off; otherwise null."),
    description: aboutIt,
    retail: maybeMoney("Selling rate per base unit to walk-in customers, the same for all sizes; null when none was said."),
    wholesale: maybeMoney("Selling rate per base unit to shops; null when none was said."),
    size_prices: z.array(z.object({
      size: sizeWord.describe("A size with another price."),
      retail: maybeMoney("Its retail rate; null when it is the same."), wholesale: maybeMoney("Its wholesale rate; null when it is the same."),
    })).max(20).nullable().describe("Only sizes the person gave another price; null when all sizes cost the same or the prices stay."),
    low_stock_at: z.number().min(0).max(1_000_000).nullable().describe("Warn when one size and colour falls to this many base units; null when it was not said."),
    opening: z.object({
      each: z.number().min(0).max(1_000_000).nullable().describe("The same number for every size and colour, for 'har ek ke 5'; null when they differ."),
      cells: z.array(z.object({ ...part, qty: z.number().min(0).max(1_000_000).describe("How many of this size and colour are there.") })).max(200)
        .describe("One entry per size and colour with a number of its own; empty when each says it all. It wins over each."),
      unit: unit.describe("The unit of these numbers: the base unit or one of units."),
      cost: maybeMoney("The purchase rate as it was said; null when it was not said."),
      cost_per: per("this purchase rate"),
    }).nullable().describe("The stock that is there now; only for a new product, null when none was said."),
  },
  roles: HEADS,
  sections: ["variants"],
  step: 2,
  example: {
    say: "new kurta, black and white, S to XL, 5 of each, sells at 1800",
    input: {
      style_id: null, name: "Kurta", category: null, base_unit: "piece", units: null, sizes: ["S", "M", "L", "XL"], colours: ["Black", "White"], take_off: null,
      description: null, retail: 1800, wholesale: null, size_prices: null, low_stock_at: null, opening: { each: 5, cells: [], unit: "piece", cost: null, cost_per: null },
    },
  },
  busy: "Making the card",
  card: "style",
  toInput: styleChange,
});

export const prepareSet = defineTool({
  name: "prepare_set",
  does: "prepare",
  agents: ["stock"],
  short: "make a set of several products or sizes with one price, or change it or take it off",
  description:
    "Prepares a card for a set: several products, or several sizes of one product, that are sold together for one price. Nothing is saved until the person presses Allow. " +
    "Use it to make a set, to change its name, price or what is in it, and to take it off the list. " +
    "Do not use it to sell a set; the sales specialist does that. A set has no stock of its own, so never ask how many sets there are: the app works out how many can be sold. " +
    "Call find_product first for every product in it, and to get the set_id for a change. " +
    "It returns what is in one set, its price beside the price one by one, and how many can be sold now.",
  input: {
    set_id: z.string().uuid().nullable().describe("null for a new set; for a change the set_id from find_product."),
    name: z.string().min(1).max(80).describe("Name of the set. When none was said, the name of the product with the word set, for example 'Kurta set'. For a change without a new name, the name it has now."),
    retail: maybeMoney("Retail rate of one full set; null when none was said, and for a change that leaves it."),
    wholesale: maybeMoney("Wholesale rate of one full set; null when none was said, and for a change that leaves it."),
    items: z.array(z.object({
      style_id: styleId.nullable().describe("The style_id of a product in sizes and colours; null for a product without them."),
      product_id: Id.nullable().describe("The product_id of a product without sizes and colours; null when style_id is set."),
      size: sizeWord.nullable().describe("Its size; null when it has no sizes."),
      colour: colourWord.nullable().describe("Its colour; null when it has none, or when the set is sold in any colour and the colour is chosen while selling."),
      qty: qty.describe("How many of it are in ONE set."), unit,
    })).min(1).max(60).nullable().describe("Everything in one set, one entry per product and size. null only for a change that leaves it; for a change send the full new list."),
    remove: z.boolean().describe("true only to take the whole set off the list; its products stay."),
  },
  roles: HEADS,
  sections: ["variants"],
  step: 3,
  example: {
    say: "make a set of the kurta, one each of M and L, any colour, 3400",
    input: {
      set_id: null, name: "Kurta set", retail: 3400, wholesale: null, remove: false,
      items: ["M", "L"].map((size) => ({ style_id: "00000000-0000-4000-8000-000000000009", product_id: null, size, colour: null, qty: 1, unit: "piece" })),
    },
  },
  busy: "Making the card",
  card: "set",
  async toInput({ items, ...input }, run) {
    const old = input.set_id === null ? undefined : (await run.shop.sets()).find((set) => set.id === input.set_id);
    if (items === null && old === undefined) return problem("nothing_in_it", "This set is not in the shop, and nothing was said about what is in it.", "Call find_product and use a set_id from its answer, or ask what is in the set.");
    return {
      ...input, retail: input.retail ?? old?.retail ?? null, wholesale: input.wholesale ?? old?.wholesale ?? null,
      items: items ?? old!.items.map(({ style_id, product_id, size, colour, qty: count, unit: name }) => ({ style_id, product_id, size, colour, qty: count, unit: name })),
    };
  },
});

const column = (what: string) => z.string().max(60).nullable().describe(`Heading of the column with ${what}, exactly as the file has it; null when the file has none.`);

const fileColumns = {
  name: z.string().min(1).max(60).describe("Heading of the column with the product name, exactly as the file has it."),
  category: column("the category"),
  unit: column("the unit"),
  qty: column("the stock that is there now"),
  cost: column("the purchase rate"),
  retail: column("the retail rate"),
  wholesale: column("the wholesale rate"),
};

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
    columns: z.object(fileColumns).describe("Which heading of the file belongs to which detail."),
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
  sizes: {
    text: "With a column for the size or the colour, all rows with the same name become one product in sizes and colours.",
    input: {
      columns: z.object({ ...fileColumns, size: column("the size"), colour: column("the colour") }).describe("Which heading of the file belongs to which detail."),
    },
    example: {
      say: "add these (with a file)",
      input: { file_id: "00000000-0000-4000-8000-000000000003", columns: { name: "Item", category: null, unit: null, qty: "Stock", cost: "Buy", retail: "Price", wholesale: null, size: "Size", colour: "Color" } },
    },
  },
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
    product_id: productId, qty, unit, from_stock: fromStock,
    from_id: Id.describe("The warehouse the goods leave, from the facts."),
    to_id: Id.describe("The warehouse the goods go to, from the facts."),
  },
  roles: HEADS,
  sections: ["warehouse"],
  step: 7,
  example: {
    say: "move 2 cartons of blue mugs to the second godown",
    input: {
      product_id: "00000000-0000-4000-8000-000000000001", qty: 2, unit: "carton", from_stock: null,
      from_id: "00000000-0000-4000-8000-000000000004", to_id: "00000000-0000-4000-8000-000000000005",
    },
  },
  busy: "Making the card",
  card: "transfer",
  toInput: ({ from_stock, ...input }, run) => ({ ...input, stock: choiceOf(run, from_stock) }),
});
