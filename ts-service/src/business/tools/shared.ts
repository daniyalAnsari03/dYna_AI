import { bones } from "../rules/shortWords.js";
import { z } from "zod";
import { qty as amount } from "../rules/money.js";
import { weOwe, type Customer, type Product, type Style } from "../store.js";
import { defineTool, type Answer, type Run, type Show } from "../registry.js";
import { lengthUnit } from "../rules/units.js";
import { gridTable } from "../styleWork.js";
import { roundQty } from "../rules/money.js";
import { freeOf, heldText, sizesText, thaanUnit, which, type StockPart, type StockParts } from "../thaanWork.js";
import { coloursOf, DETAILS, goodsTable, partsTable, peopleTable, supplierTable, type View } from "../views.js";
import { ALL, BOOKS, SELLERS } from "./fields.js";
import { setsFor } from "./goods.js";
import { liesIn } from "./reading.js";
import { customerDetails, productDetails } from "../details.js";
import { goodsHints, phoneHints } from "../hints.js";
import { goodsLike, peopleCalled, peopleNamed } from "../nameSearch.js";
import { orderNeeds, otherGoods, readForTrade } from "../orderTalk.js";

/** What is not free, by order and by shop, and at which purchase rates the rest was bought. */
function stockForModel(product: Product, part: StockPart | undefined) {
  const { with_others } = product;
  const held = part?.held ?? 0;
  const groups = part?.groups ?? [];
  const divided = groups.some((group) => group.thaans.length > 0);
  return {
    ...(with_others === undefined ? {} : { of_these_with_other_shops: with_others }),
    ...(held === 0 ? {} : { held_in_open_orders: held, these_orders: heldText(part!, product.base_unit) }),
    ...(with_others === undefined && held === 0 ? {} : { free_to_sell: freeOf(product, part) }),
    ...(groups.length < 2 && !divided ? {} : {
      stock_by_purchase_rate: groups.map((group, at) => {
        const loose = roundQty(group.lots.reduce((sum, lot) => sum + lot.loose, 0));
        return {
          stock: which(groups, at) ?? "all", ...(group.cost === undefined ? {} : { purchase_rate: group.cost ?? "not known" }), quantity: group.qty,
          ...(group.thaans.length === 0 ? {} : { thaans: sizesText(group.thaans.map((thaan) => thaan.gaz), product.base_unit) }),
          ...(loose > 0 && thaanUnit(product) !== null ? { not_divided_into_thaans: loose } : {}),
        };
      }),
    }),
  };
}

/** A product as the model reads it: names that explain themselves, no field that its role may not see. */
export const forModel = (product: Product, part?: StockPart) => ({
  product_id: product.id,
  name: product.name,
  other_names: product.nicknames,
  category: product.category,
  base_unit: product.base_unit,
  bigger_units: product.units.map((unit) => ({ unit: unit.name, holds: unit.contains, of: product.base_unit })),
  in_stock: product.stock, ...stockForModel(product, part),
  ...(product.description ? { description: product.description } : {}),
  stock_state: product.state,
  low_stock_at: product.low_stock_at,
  retail_rate_per_base_unit: product.retail,
  wholesale_rate_per_base_unit: product.wholesale,
  ...(product.cost === undefined ? {} : { newest_purchase_rate_per_base_unit: product.cost }),
});

/** A product in sizes and colours: every size and colour is a product of its own, with its own id and stock. */
export const styleForModel = (style: Style, places: (id: string) => Record<string, unknown> = () => ({}), parts: StockParts = {}) => {
  const first = style.rows[0];
  const length = first === undefined ? null : lengthUnit(first);
  return {
    style_id: style.id, name: style.name, category: style.category, sizes: style.sizes, colours: style.colours, base_unit: first?.base_unit ?? "piece",
    other_units: [...(first?.units ?? []), ...(length === null ? [] : [length])].map((unit) => ({ unit: unit.name, holds: unit.contains, of: first!.base_unit })),
    ...(style.description ? { description: style.description } : {}),
    in_stock_all_together: Math.round(style.rows.reduce((sum, row) => sum + row.stock, 0) * 1000) / 1000,
    sizes_and_colours: style.rows.map((row) => ({
      product_id: row.id, ...(row.colour === null ? {} : { colour: row.colour }), ...(row.size === null ? {} : { size: row.size }), in_stock: row.stock, ...stockForModel(row, parts[row.id]),
      retail_rate: row.retail, wholesale_rate: row.wholesale, ...(row.cost === undefined ? {} : { newest_purchase_rate: row.cost }), ...places(row.id),
    })),
    choose: "Each entry of sizes_and_colours is one product_id. To sell, buy or count one, take it only when the person named its colour and its size; when one of them is missing and there is more than one to choose from, ask once for everything that is missing. A new price is different: without a colour it is for every colour, so do not ask. Compare sizes letter by letter: XL is not XXL.",
  };
};

/** The stock of one product: colours down, sizes across. */
const gridView = (style: Style): View => {
  const { columns, rows } = gridTable(style, style.rows, (row) => amount(row.stock), (mine) => amount(mine.reduce((sum, row) => sum + row.stock, 0)));
  const all = style.rows.reduce((sum, row) => sum + row.stock, 0);
  return { type: "table", title: style.name, note: `In stock: ${amount(Math.round(all * 1000) / 1000)} ${style.rows[0]?.base_unit ?? ""}`.trim(), columns, rows, marks: rows.map(() => null), total: rows.length, ...coloursOf(rows.map((row) => (style.colours.includes(String(row[0])) ? [String(row[0])] : []))) };
};

export function remember(run: Run, products: readonly Pick<Product, "id" | "name">[]): void {
  for (const { id, name } of products) {
    run.named.delete(id);
    run.named.set(id, name);
  }
}

/** balance_owed below zero is money the person left in advance. */
/** For one customer who owes: the bills that are open, with the day that was promised. "When will they pay?" needs no second tool. */
export async function promisedDays(run: Run, rows: readonly Customer[]): Promise<Record<string, unknown>> {
  const [one] = rows;
  if (rows.length !== 1 || one === undefined || one.balance <= 0 || !run.mine.shop.sections.includes("sales")) return {};
  const { rows: open, total } = await run.shop.sales({ from: "2000-01-01", to: run.today, person: one.id, state: "unpaid", limit: 5, offset: 0 });
  if (open.length === 0) return {};
  return { open_bills: open.map((row) => ({ sale_no: row.no, day: row.day, still_open: row.open, promised_day: row.due_on ?? "none was said" })), ...(total > open.length ? { more_open_bills: total - open.length } : {}) };
}

export const personForModel = (person: Customer) => ({
  person_id: person.id, name: person.name, phone: person.phone, area: person.area, balance_owed: person.balance, credit_limit: person.credit_limit,
  ...(person.rate_list ? { special_prices_of_the_list: person.rate_list.name } : {}),
});

/** we_owe below zero is money the shop paid in advance. */
export const supplierForModel = (person: Customer) => ({
  person_id: person.id, name: person.name, phone: person.phone, we_owe: weOwe(person),
});

/** The name with the number that stands right behind it in the message: "mug" in "mug 5 ke 3 piece" gives "mug 5". */
export function numberedName(query: string, said: string): string | null {
  const words = query.trim().split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const number = new RegExp(`(?<![\\p{L}\\p{N}])${words.join("\\s+")}\\s+(\\d+)(?![\\p{L}\\p{N}]|[.,]\\d)`, "iu").exec(said)?.[1];
  return number === undefined ? null : `${query.trim()} ${number}`;
}

const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** How many pairs of letters two names share, 0 to 1. */
export function alike(a: string, b: string): number {
  const pairs = (text: string) => letters(text).split(" ").flatMap((word) => (word.length < 2 ? [word] : [...word].slice(1).map((letter, at) => `${word[at]}${letter}`)));
  const [x, y] = [pairs(a), pairs(b)];
  const rest = [...y];
  const same = x.filter((pair) => {
    const at = rest.indexOf(pair);
    if (at >= 0) rest.splice(at, 1);
    return at >= 0;
  }).length;
  return x.length + y.length === 0 ? 0 : (2 * same) / (x.length + y.length);
}

async function categoryLike(run: Run, query: string): Promise<Record<string, unknown> | null> {
  if (!["owner", "manager", "salesman"].includes(run.mine.me.role) || !run.mine.shop.sections.includes("stock")) return null;
  const { categories } = await run.shop.goods({ filter: "all", category: null, query: null, limit: 1, offset: 0 });
  const [best] = categories.map((name) => ({ name, fit: letters(name) === letters(query) ? 1 : alike(name, query) })).sort((a, b) => b.fit - a.fit);
  if (best === undefined || best.fit < 0.6) return null;
  const { rows, total } = await run.shop.goods({ filter: "all", category: best.name, query: null, limit: 12, offset: 0 });
  if (rows.length === 0) return null;
  remember(run, rows.map((row) => ({ id: row.id, name: "rows" in row ? `${row.name} (style_id, all sizes and colours)` : row.name })).reverse());
  const inside = rows.flatMap((row) => ("rows" in row ? row.rows : [row]));
  return {
    ...run.hints.give(goodsHints(inside, await run.shop.parts(inside.map((row) => row.id).slice(0, 100)), run.mine.shop.currency)),
    is: `a category of this shop, not a product: ${best.name}`,
    in_this_category: rows.map((row) => ("rows" in row
      ? { style_id: row.id, name: row.name, colours: row.colours, sizes: row.sizes, in_stock: roundQty(row.rows.reduce((sum, part) => sum + part.stock, 0)), base_unit: row.rows[0]?.base_unit ?? "piece" }
      : { product_id: row.id, name: row.name, in_stock: row.stock, base_unit: row.base_unit })),
    products_in_it: total,
    next: total === 1 ? "There is one product in it, so that one is meant. Call find_product with its name." : "Offer these names and ask which one is meant, in one short question together with everything else that is missing. Never say that it is not in the shop.",
  };
}

/** Only for the full detail: every colour on its own row. */
export const listEveryPart = defineTool({
  name: "list_sizes_and_colours", does: "read", agents: ["reports"], short: "list every size and colour of every product on a row of its own",
  description:
    "Lists every size and every colour of all products on a row of its own, with its stock and its rates. " +
    "Use it for 'show the stock of every colour' of the whole shop. " +
    "Do not use it for one product (find_product) or for a list of products (list_products). " +
    "Nothing has to be called first. " +
    "It returns the number of products and of rows; the rows are on the screen.",
  input: { limit: z.number().int().min(1).max(100).describe("How many products; take 100."), offset: z.number().int().min(0).describe("Products to skip; 0 for the first page.") },
  show: ["table"], roles: SELLERS, sections: ["variants"], step: 2,
  example: { say: "show the stock of every colour of all products", input: { limit: 100, offset: 0 } },
  busy: "Reading every colour",
  async run({ limit, offset }, run) {
    const { rows, total } = await run.shop.goods({ filter: "all", category: null, query: null, limit, offset });
    const parts = rows.flatMap((row) => ("rows" in row ? row.rows : [row]));
    return { data: { products: total, complete: offset + rows.length >= total, rows_on_the_screen: parts.length, out_of_stock: parts.filter((row) => row.state === "out").length }, view: partsTable(await run.shop.withRates(rows), total, run.mine.shop.currency) };
  },
});

export const findProduct = defineTool({
  name: "find_product",
  does: "read",
  agents: ["front_desk", "stock", "sales", "purchase", "reports"],
  short: "find a product with its stock and prices",
  description:
    "Finds products of this shop by name, nickname or code, also when the word is misspelled. " +
    "Use it for every product a person names: to answer a question about its stock or price, and always before a tool that needs a product_id. " +
    "With table it draws the product with stock and rates, and for one clear product its complete detail: take that for 'show me the mugs', 'X dikhao' and 'X ki detail'. " +
    "Do not use it to show a whole list or a category; list_products does that. " +
    "Nothing has to be called first. Search with the bare name in Latin letters, without amounts, units or prices. A number can belong to the name: 'mug 5 ke 3 piece' is 3 pieces of the product 'mug 5'; if nothing is found, try once more with a shorter or differently spelled name. " +
    "It returns the best matches first, each with product_id, units, stock, prices and match from 0 to 1, and lies_in with the quantity in each place when the shop has several places. in_stock answers how many there are; free_to_sell is there when orders or other shops hold some of it, and is then what can be sold. stock_by_purchase_rate is there when goods came at different purchase rates or lie in thaans: it names the old and the new stock with rate, quantity and thaans. The rates answer what it costs. When the word is no product but a category, in_this_category holds the products of it: offer these and ask which one. One row with match 0.9 or more, clearly ahead of the next, is the product; with two close rows ask which one is meant.",
  input: {
    query: z.string().min(1).max(100).describe("The name as the person said it, without amounts and units: from '5 dozen blue mugs' take 'blue mug', from '3 piece of mug 5' take 'mug 5'."),
    limit: z.number().int().min(1).max(10).describe("How many matches to get. Take 5; more only when the person wants to choose."),
    only_stock: z.boolean().describe("true when only the colours, the sizes or the stock were asked for ('saare rang dikhao', 'kitna maal hai'): then just that table is drawn. false for 'X dikhao' and 'X ki detail', which want everything about it."),
  },
  show: ["none", "table"],
  roles: ALL,
  sections: ["products"],
  step: 2,
  example: { say: "how many blue mugs are left?", input: { query: "blue mug", limit: 5, only_stock: true } },
  busy: "Finding the product",
  sizes: {
    text: "A product in sizes and colours is ONE row with a style_id and the list sizes_and_colours, where every size and colour has its own product_id, stock and price. " +
      "Search with the name alone: from 'blue lawn suit M' take 'lawn suit', from 'shirt 40 ke 2 piece' take 'shirt', because 40 can be a size. " +
      "sets holds the sets with this name or with this product inside, each with its set_id, its price and how many full sets can be sold now. " +
      "With show table and one clear product it draws the grid of its stock, colours down and sizes across: take this for 'what is left of the lawn suit', 'lawn suit dikhao' and 'which colours does it have'.",
  },
  async run({ query, limit, only_stock }, run, show) {
    const longer = numberedName(query, run.said);
    const [found, numbered] = await Promise.all([
      run.shop.findProducts(query, limit),
      longer === null ? { rows: [] } : run.shop.findProducts(longer, 1),
    ]);
    const exact = numbered.rows.filter((row) => row.name.toLowerCase() === longer?.toLowerCase());
    // "hmr" is a hammer: when no name is clear, the names are compared without their vowels
    const like = exact.length > 0 || found.rows.some((row) => row.match >= 0.8) ? [] : await goodsLike(run, query, limit);
    const rows = like.length > 0 ? like : mostWords(query, [...exact, ...found.rows.filter((row) => row.id !== exact[0]?.id)].slice(0, limit));
    const clear = rows.filter((row) => row.match >= 0.8);
    remember(run, clear.slice(0, 5).map((row) => (row.style_id === undefined ? row : { id: row.style_id, name: `${row.style} (style_id, all sizes and colours)` })).reverse());
    const sets = await setsFor(run, query, clear);
    // "Bumper Shafon" is no product but the category that holds five of them
    const category = clear.length === 0 ? await categoryLike(run, query) : null;
    if (category !== null) return { data: { ...category, ...(sets.length === 0 ? {} : { sets }) } };
    const talk = { ...await otherGoods(run, rows), ...await orderNeeds(run, []) };
    // "sdiq clth" is no cloth but a customer
    const people = rows.length > 0 || sets.length > 0 ? [] : (await peopleCalled(run, query)).slice(0, 3);
    if (people.length > 0) {
      remember(run, people.map(({ is, row }) => ({ id: row.id, name: `${row.name} (${is})` })));
      return { data: { rows: [], checked: `all products and categories of the shop for "${query}"`, people_with_this_name: people.map(({ is, row }) => ({ is, person_id: row.id, name: row.name })), what_to_do: "This is a person or a firm, not a product. Take the person_id where the message speaks of them.", ...talk } };
    }
    if (rows.length === 0) return { data: { rows: [], ...(sets.length === 0 ? {} : { sets }), checked: `all products and categories of the shop for "${query}"`, ...talk } };
    const places = await liesIn(run, rows);
    const styleIds = [...new Set(rows.flatMap((row) => row.style_id ?? []))];
    const styles = new Map((styleIds.length === 0 ? [] : await run.shop.styles(styleIds)).map((style) => [style.id, style]));
    const goods = rows.map((row) => styles.get(row.style_id ?? "") ?? row);
    const parts = await run.shop.parts([...new Set(goods.flatMap((row) => ("rows" in row ? row.rows : [row])).map((row) => row.id))].slice(0, 100));
    const [first] = goods;
    const one = first !== undefined && (rows.length === 1 || (rows[0]!.match >= 0.9 && rows[1]!.match < 0.9)) ? first : null;
    return {
      data: { rows: rows.map((row) => {
        const style = row.style_id === undefined ? undefined : styles.get(row.style_id);
        return style === undefined ? { ...forModel(row, parts[row.id]), ...places(row.id), match: row.match } : { ...styleForModel(style, places, parts), match: row.match };
      }), ...(sets.length === 0 ? {} : { sets }), ...(one === null ? {} : run.hints.give(goodsHints("rows" in one ? one.rows : [one], parts, run.mine.shop.currency))), total_count: rows.length, complete: rows.length < limit, ...talk,
        ...(exact[0] === undefined ? {} : { note: `The message says "${longer}" and a product has exactly this name, so it is the first row. Only when the number can just as well be the amount, ask which one is meant.` }) },
      // on the way to an order nobody asked to see the goods
      ...(show === "table" && !readForTrade(run) ? { views: (await drawn(run, goods, one, parts, places)).filter((view) => !only_stock || !view.title.endsWith(DETAILS)) } : {}),
    };
  },
});

/** "Mehroon linen": the linen has both words, a maroon lawn only the colour. Goods with every typed word leave out those that lack one. */
function mostWords<T extends { name: string; style?: string; colour?: string | null; nicknames?: readonly string[] }>(query: string, rows: T[]): T[] {
  const typed = (query.toLowerCase().match(/[a-z0-9]+/g) ?? []).map(bones).filter((part) => part !== "");
  const all = rows.filter((row) => { const own = new Set((`${row.name} ${row.style ?? ""} ${row.colour ?? ""} ${(row.nicknames ?? []).join(" ")}`.toLowerCase().match(/[a-z0-9]+/g) ?? []).map(bones)); return typed.length > 1 && typed.every((part) => own.has(part)); });
  return all.length > 0 ? all : rows;
}

/** One clear product gets its complete detail; several are a list. */
async function drawn(run: Run, goods: readonly (Product | Style)[], one: Product | Style | null, parts: StockParts, places: (id: string) => Record<string, unknown>): Promise<View[]> {
  const { currency } = run.mine.shop;
  const list = async (rows: readonly (Product | Style)[]) => goodsTable("Products", await run.shop.withRates(rows), rows.length, currency, null);
  return one === null ? [await list(goods)] : productDetails(one, parts, currency, "rows" in one ? gridView(one) : await list([one]), places);
}

/** In both lists. A role that may not see suppliers gets the customers only, and is told so. */
async function eitherPerson(query: string, run: Run, show: Show): Promise<Answer> {
  const suppliers = BOOKS.includes(run.mine.me.role) && run.mine.shop.sections.includes("suppliers");
  const [customers, sellers] = await Promise.all([
    peopleNamed(run, "customer", query), suppliers ? peopleNamed(run, "supplier", query) : { rows: [] },
  ]);
  const rows = [
    ...customers.rows.map((row) => ({ is: "customer", row, seen: personForModel(row) })), ...sellers.rows.map((row) => ({ is: "supplier", row, seen: supplierForModel(row) })),
  ].sort((a, b) => b.row.match - a.row.match).slice(0, 6);
  const checked = `${suppliers ? "all customers and all suppliers" : "all customers"} of the shop for "${query}"`;
  // says nothing about whether such a supplier is there
  const hidden = !suppliers && run.mine.shop.sections.includes("suppliers") ? { not_looked_in: "suppliers: this role does not see them; the owner, a manager or accounts does. Say that, not only that nothing was found." } : {};
  if (rows.length === 0) return { data: { rows: [], checked, ...hidden } };
  remember(run, rows.filter(({ row }) => row.match >= 0.8).map(({ is, row }) => ({ id: row.id, name: `${row.name} (${is})` })).reverse());
  return {
    data: { checked, rows: rows.map(({ is, row, seen }) => ({ is, ...seen, match: row.match })), total_count: rows.length, ...(sellers.rows.length === 0 ? await promisedDays(run, customers.rows) : {}) },
    ...(show === "table" && customers.rows.length > 0 ? { views: [peopleTable("Customers", customers.rows, customers.rows.length, run.mine.shop.currency), ...(customers.rows.length === 1 ? [customerDetails(customers.rows[0]!, run.mine.shop.currency)] : [])] } : {}),
  };
}

export const findPerson = defineTool({
  name: "find_person",
  does: "read",
  agents: ["front_desk", "sales", "purchase", "accounts", "reports"],
  short: "find a customer or a supplier",
  description:
    "Finds customers or suppliers by name or phone number, also when the name is misspelled. " +
    "Use it for every person or firm that is named, and always before a tool that needs a person_id. " +
    "Do not use it for staff of the shop, and do not use it for a list of everybody who owes money: list_customers with owing has the customers, list_purchases with unpaid the suppliers we owe. " +
    "Nothing has to be called first. " +
    "It returns the matches with person_id, phone and the balance: balance_owed is what a customer owes the shop, we_owe is what the shop owes a supplier. One row that is clearly the name is the person, also when it is spelled a little differently. Two people with the same name are two rows: ask which one, with the area or the phone, and never choose yourself.",
  input: {
    query: z.string().min(1).max(100).describe("The name or the phone number as the person said it, without titles such as sahib or bhai."),
    kind: z.enum(["customer", "supplier", "either"]).describe("customer buys from the shop, supplier sells to the shop. either looks in both lists and says for each row which one it is: take it whenever the message does not make it certain, such as 'he paid' with only a name."),
  },
  show: ["none", "table"],
  roles: ALL,
  sections: ["sales", "customers", "suppliers"],
  step: 3,
  example: { say: "what does Example Store owe us?", input: { query: "Example Store", kind: "customer" } },
  busy: "Finding the name",
  async run({ query, kind }, run, show) {
    const longer = numberedName(query, run.said);
    if (kind === "either") return eitherPerson(query, run, show);
    const [found, numbered] = await Promise.all([
      peopleNamed(run, kind, query), longer === null ? { rows: [] } : run.shop.findPeople(kind, longer, 1),
    ]);
    const exact = numbered.rows.filter((row) => row.name.toLowerCase() === longer?.toLowerCase());
    const rows = [...exact, ...found.rows.filter((row) => row.id !== exact[0]?.id)].slice(0, 5);
    remember(run, rows.filter((row) => row.match >= 0.8).map((row) => ({ id: row.id, name: `${row.name} (${kind})` })).reverse());
    if (rows.length === 0) {
      // the wrong list was taken: the name is looked for in both before anybody hears that it is not there
      const both = await eitherPerson(query, run, show), there = both.data as { rows: unknown[] };
      if (there.rows.length > 0) return { ...both, data: { ...there, note: `There is no ${kind} with this name; this is who it is. What the message says of them fits that kind.` } };
      return { data: { rows: [], checked: `all ${kind}s of the shop for "${query}"` } };
    }
    return {
      data: { rows: rows.map((row) => ({ ...(kind === "customer" ? personForModel(row) : supplierForModel(row)), match: row.match })), total_count: rows.length, complete: rows.length < 5, ...(kind === "customer" ? await promisedDays(run, rows) : {}), ...(rows.length === 1 && kind === "customer" ? run.hints.give(phoneHints(rows)) : {}), ...(kind === "customer" ? await orderNeeds(run, rows) : {}) },
      ...(show === "table" ? { views: [kind === "customer" ? peopleTable("Customers", rows, rows.length, run.mine.shop.currency) : supplierTable(rows, rows.length, run.mine.shop.currency), ...(kind === "customer" && rows.length === 1 ? [customerDetails(rows[0]!, run.mine.shop.currency)] : [])] } : {}),
    };
  },
});
