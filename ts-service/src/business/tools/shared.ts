import { z } from "zod";
import { qty as amount } from "../rules/money.js";
import { weOwe, type Customer, type Product, type Style } from "../store.js";
import { defineTool, type Answer, type Run, type Show } from "../registry.js";
import { lengthUnit } from "../rules/units.js";
import { gridTable } from "../styleWork.js";
import { goodsTable, peopleTable, supplierTable, type View } from "../views.js";
import { ALL, BOOKS } from "./fields.js";
import { setsFor } from "./goods.js";
import { liesIn } from "./reading.js";

/** Goods that another shop has to show: in stock, but not free. */
const awayForModel = ({ stock, with_others }: Product) =>
  (with_others === undefined ? {} : { of_these_with_other_shops: with_others, free_to_sell: Math.round((stock - with_others) * 1000) / 1000 });

/** A product as the model reads it: names that explain themselves, no field that its role may not see. */
export const forModel = (product: Product) => ({
  product_id: product.id,
  name: product.name,
  other_names: product.nicknames,
  category: product.category,
  base_unit: product.base_unit,
  bigger_units: product.units.map((unit) => ({ unit: unit.name, holds: unit.contains, of: product.base_unit })),
  in_stock: product.stock, ...awayForModel(product),
  stock_state: product.state,
  low_stock_at: product.low_stock_at,
  retail_price_per_base_unit: product.retail,
  wholesale_price_per_base_unit: product.wholesale,
  ...(product.cost === undefined ? {} : { buy_price_per_base_unit: product.cost }),
});

/** A product in sizes and colours: every size and colour is a product of its own, with its own id and stock. */
export const styleForModel = (style: Style, places: (id: string) => Record<string, unknown> = () => ({})) => {
  const first = style.rows[0];
  const length = first === undefined ? null : lengthUnit(first);
  return {
    style_id: style.id, name: style.name, category: style.category, sizes: style.sizes, colours: style.colours, base_unit: first?.base_unit ?? "piece",
    other_units: [...(first?.units ?? []), ...(length === null ? [] : [length])].map((unit) => ({ unit: unit.name, holds: unit.contains, of: first!.base_unit })),
    in_stock_all_together: Math.round(style.rows.reduce((sum, row) => sum + row.stock, 0) * 1000) / 1000,
    sizes_and_colours: style.rows.map((row) => ({
      product_id: row.id, ...(row.colour === null ? {} : { colour: row.colour }), ...(row.size === null ? {} : { size: row.size }), in_stock: row.stock, ...awayForModel(row),
      retail_price: row.retail, wholesale_price: row.wholesale, ...(row.cost === undefined ? {} : { buy_price: row.cost }), ...places(row.id),
    })),
    choose: "Each entry of sizes_and_colours is one product_id. To sell, buy or count one, take it only when the person named its colour and its size; when one of them is missing and there is more than one to choose from, ask once for everything that is missing. A new price is different: without a colour it is for every colour, so do not ask. Compare sizes letter by letter: XL is not XXL.",
  };
};

/** The stock of one product: colours down, sizes across. */
const gridView = (style: Style): View => {
  const { columns, rows } = gridTable(style, style.rows, (row) => amount(row.stock), (mine) => amount(mine.reduce((sum, row) => sum + row.stock, 0)));
  const all = style.rows.reduce((sum, row) => sum + row.stock, 0);
  return { type: "table", title: style.name, note: `In stock: ${amount(Math.round(all * 1000) / 1000)} ${style.rows[0]?.base_unit ?? ""}`.trim(), columns, rows, marks: rows.map(() => null), total: rows.length };
};

export function remember(run: Run, products: readonly Pick<Product, "id" | "name">[]): void {
  for (const { id, name } of products) {
    run.named.delete(id);
    run.named.set(id, name);
  }
}

/** balance_owed below zero is money the person left in advance. */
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

export const findProduct = defineTool({
  name: "find_product",
  does: "read",
  agents: ["front_desk", "stock", "sales", "purchase", "reports"],
  short: "find a product with its stock and prices",
  description:
    "Finds products of this shop by name, nickname or code, also when the word is misspelled. " +
    "Use it for every product a person names: to answer a question about its stock or price, and always before a tool that needs a product_id. " +
    "Do not use it to show a whole list or a category; list_products does that. " +
    "Nothing has to be called first. Search with the bare name in Latin letters, without amounts, units or prices. A number can belong to the name: 'mug 5 ke 3 piece' is 3 pieces of the product 'mug 5'; if nothing is found, try once more with a shorter or differently spelled name. " +
    "It returns the best matches first, each with product_id, units, stock, prices and match from 0 to 1, and lies_in with the quantity in each place when the shop has several places. in_stock answers how many there are; free_to_sell is there only when other shops have some of it to show, and is then what can be sold. The prices answer what it costs. One row with match 0.9 or more, clearly ahead of the next, is the product; with two close rows ask which one is meant.",
  input: {
    query: z.string().min(1).max(100).describe("The name as the person said it, without amounts and units: from '5 dozen blue mugs' take 'blue mug', from '3 piece of mug 5' take 'mug 5'."),
    limit: z.number().int().min(1).max(10).describe("How many matches to get. Take 5; more only when the person wants to choose."),
  },
  show: ["none", "table"],
  roles: ALL,
  sections: ["products"],
  step: 2,
  example: { say: "how many blue mugs are left?", input: { query: "blue mug", limit: 5 } },
  busy: "Finding the product",
  sizes: {
    text: "A product in sizes and colours is ONE row with a style_id and the list sizes_and_colours, where every size and colour has its own product_id, stock and price. " +
      "Search with the name alone: from 'blue lawn suit M' take 'lawn suit', from 'shirt 40 ke 2 piece' take 'shirt', because 40 can be a size. " +
      "sets holds the sets with this name or with this product inside, each with its set_id, its price and how many full sets can be sold now. " +
      "With show table and one clear product it draws the grid of its stock, colours down and sizes across: take this for 'what is left of the lawn suit'.",
  },
  async run({ query, limit }, run, show) {
    const longer = numberedName(query, run.said);
    const [found, numbered] = await Promise.all([
      run.shop.findProducts(query, limit),
      longer === null ? { rows: [] } : run.shop.findProducts(longer, 1),
    ]);
    const exact = numbered.rows.filter((row) => row.name.toLowerCase() === longer?.toLowerCase());
    const rows = [...exact, ...found.rows.filter((row) => row.id !== exact[0]?.id)].slice(0, limit);
    const clear = rows.filter((row) => row.match >= 0.8);
    remember(run, clear.slice(0, 5).map((row) => (row.style_id === undefined ? row : { id: row.style_id, name: `${row.style} (style_id, all sizes and colours)` })).reverse());
    const sets = await setsFor(run, query, clear);
    if (rows.length === 0) return { data: { rows: [], ...(sets.length === 0 ? {} : { sets }), checked: `all products of the shop for "${query}"` } };
    const places = await liesIn(run, rows);
    const styleIds = [...new Set(rows.flatMap((row) => row.style_id ?? []))];
    const styles = new Map((styleIds.length === 0 ? [] : await run.shop.styles(styleIds)).map((style) => [style.id, style]));
    const goods = rows.map((row) => styles.get(row.style_id ?? "") ?? row);
    const [first] = goods;
    const single = first !== undefined && "rows" in first && (rows.length === 1 || (rows[0]!.match >= 0.9 && rows[1]!.match < 0.9)) ? first : null;
    return {
      data: { rows: rows.map((row) => {
        const style = row.style_id === undefined ? undefined : styles.get(row.style_id);
        return style === undefined ? { ...forModel(row), ...places(row.id), match: row.match } : { ...styleForModel(style, places), match: row.match };
      }), ...(sets.length === 0 ? {} : { sets }), total_count: rows.length, complete: rows.length < limit,
        ...(exact[0] === undefined ? {} : { note: `The message says "${longer}" and a product has exactly this name, so it is the first row. Only when the number can just as well be the amount, ask which one is meant.` }) },
      ...(show === "table" ? { view: single === null ? goodsTable("Products", goods, rows.length, run.mine.shop.currency, null) : gridView(single) } : {}),
    };
  },
});

/** In both lists. A role that may not see suppliers gets the customers only, and is told so. */
async function eitherPerson(query: string, run: Run, show: Show): Promise<Answer> {
  const suppliers = BOOKS.includes(run.mine.me.role) && run.mine.shop.sections.includes("suppliers");
  const [customers, sellers] = await Promise.all([
    run.shop.findPeople("customer", query, 5), suppliers ? run.shop.findPeople("supplier", query, 5) : { rows: [] },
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
    data: { checked, rows: rows.map(({ is, row, seen }) => ({ is, ...seen, match: row.match })), total_count: rows.length },
    ...(show === "table" && customers.rows.length > 0 ? { view: peopleTable("Customers", customers.rows, customers.rows.length, run.mine.shop.currency) } : {}),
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
    "Do not use it for staff of the shop, and do not use it for a whole list of people who owe money; list_sales and list_purchases with unpaid do that. " +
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
      run.shop.findPeople(kind, query, 5), longer === null ? { rows: [] } : run.shop.findPeople(kind, longer, 1),
    ]);
    const exact = numbered.rows.filter((row) => row.name.toLowerCase() === longer?.toLowerCase());
    const rows = [...exact, ...found.rows.filter((row) => row.id !== exact[0]?.id)].slice(0, 5);
    remember(run, rows.filter((row) => row.match >= 0.8).map((row) => ({ id: row.id, name: `${row.name} (${kind})` })).reverse());
    if (rows.length === 0) return { data: { rows: [], checked: `all ${kind}s of the shop for "${query}"` } };
    return {
      data: { rows: rows.map((row) => ({ ...(kind === "customer" ? personForModel(row) : supplierForModel(row)), match: row.match })), total_count: rows.length, complete: rows.length < 5 },
      ...(show === "table" ? { view: kind === "customer" ? peopleTable("Customers", rows, rows.length, run.mine.shop.currency) : supplierTable(rows, rows.length, run.mine.shop.currency) } : {}),
    };
  },
});
