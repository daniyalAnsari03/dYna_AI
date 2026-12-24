import { z } from "zod";
import { weOwe, type Customer, type Product } from "../store.js";
import { defineTool, type Run } from "../registry.js";
import { peopleTable, productTable, supplierTable } from "../views.js";
import { ALL } from "./fields.js";
import { liesIn } from "./reading.js";

/** A product as the model reads it: names that explain themselves, no field that its role may not see. */
export const forModel = (product: Product) => ({
  product_id: product.id,
  name: product.name,
  other_names: product.nicknames,
  category: product.category,
  base_unit: product.base_unit,
  bigger_units: product.units.map((unit) => ({ unit: unit.name, holds: unit.contains, of: product.base_unit })),
  in_stock: product.stock,
  stock_state: product.state,
  low_stock_at: product.low_stock_at,
  retail_price_per_base_unit: product.retail,
  wholesale_price_per_base_unit: product.wholesale,
  ...(product.cost === undefined ? {} : { buy_price_per_base_unit: product.cost }),
});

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
    "It returns the best matches first, each with product_id, units, stock, prices and match from 0 to 1, and lies_in with the quantity in each place when the shop has several places. One row with match 0.9 or more, clearly ahead of the next, is the product; with two close rows ask which one is meant.",
  input: {
    query: z.string().min(1).max(100).describe("The name as the person said it, without amounts and units: from '5 dozen blue mugs' take 'blue mug', from '3 piece of mug 5' take 'mug 5'."),
    limit: z.number().int().min(1).max(10).describe("How many matches to get. Take 5; more only when the person wants to choose."),
  },
  show: ["none", "table"],
  roles: ALL,
  sections: ["products"],
  step: 2,
  example: { say: "how many blue mugs are left?", input: { query: "blue mug", limit: 5 } },
  busy: "Looking up the product",
  async run({ query, limit }, run, show) {
    const longer = numberedName(query, run.said);
    const [found, numbered] = await Promise.all([
      run.shop.findProducts(query, limit),
      longer === null ? { rows: [] } : run.shop.findProducts(longer, 1),
    ]);
    const exact = numbered.rows.filter((row) => row.name.toLowerCase() === longer?.toLowerCase());
    const rows = [...exact, ...found.rows.filter((row) => row.id !== exact[0]?.id)].slice(0, limit);
    remember(run, rows.filter((row) => row.match >= 0.8).slice(0, 5).reverse());
    if (rows.length === 0) return { data: { rows: [], checked: `all products of the shop for "${query}"` } };
    const places = await liesIn(run, rows);
    return {
      data: { rows: rows.map((row) => ({ ...forModel(row), ...places(row.id), match: row.match })), total_count: rows.length, complete: rows.length < limit,
        ...(exact[0] === undefined ? {} : { note: `The message says "${longer}" and a product has exactly this name, so it is the first row. Only when the number can just as well be the amount, ask which one is meant.` }) },
      ...(show === "table" ? { view: productTable("Products", rows, rows.length, run.mine.shop.currency, null) } : {}),
    };
  },
});

export const findPerson = defineTool({
  name: "find_person",
  does: "read",
  agents: ["front_desk", "sales", "purchase", "accounts", "reports"],
  short: "find a customer or a supplier",
  description:
    "Finds customers or suppliers by name or phone number, also when the name is misspelled. " +
    "Use it for every person or firm that is named, and always before a tool that needs a person_id. " +
    "Do not use it for staff of the shop, and do not use it for a whole list of people who owe money; the dues report does that. " +
    "Nothing has to be called first. " +
    "It returns the matches with person_id, phone and the balance: balance_owed is what a customer owes the shop, we_owe is what the shop owes a supplier. Two people with the same name are two rows: ask which one, with the area or the phone, and never choose yourself.",
  input: {
    query: z.string().min(1).max(100).describe("The name or the phone number as the person said it, without titles such as sahib or bhai."),
    kind: z.enum(["customer", "supplier"]).describe("customer buys from the shop, supplier sells to the shop."),
  },
  show: ["none", "table"],
  roles: ALL,
  sections: ["sales", "customers", "suppliers"],
  step: 3,
  example: { say: "what does Example Store owe us?", input: { query: "Example Store", kind: "customer" } },
  busy: "Looking up the person",
  async run({ query, kind }, run, show) {
    const longer = numberedName(query, run.said);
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
