import { z } from "zod";
import type { SaleInput, StyleInput } from "../inputs.js";
import { problem, type Problem } from "../problems.js";
import { usesSizes, type Run } from "../registry.js";
import { roundQty } from "../rules/money.js";
import { partText, sameWord, tidyColour, tidySize, unique } from "../rules/variants.js";
import { setColours, setParts, setsLeft, setText } from "../setWork.js";
import type { GoodsSet, Product, Style } from "../store.js";
import { fromStock, maybeMoney, per, productId, qty, unit } from "./fields.js";

/** What several tools need for sizes, colours and sets. Not in a file of tools: there, everything that is exported is a tool. */

export const styleId = z.string().uuid().describe("The style_id of an answer of find_product in this chat. Never invent one.");
export const sizeWord = z.string().min(1).max(12);
export const colourWord = z.string().min(1).max(24);

/** Said in every tool that takes one product or all sizes and colours of it. */
export const ALL_SIZES = "For a product in sizes and colours, send its style_id as product_id to mean all of them together, or the product_id of one size and colour.";

/** Every style_id stands for all its sizes and colours. */
export async function eachSize<T extends { product_id: string }>(run: Run, asked: readonly (T & { size?: string | null })[]): Promise<Omit<T, "size">[] | Problem> {
  const items = asked.map(({ size: _size, ...item }) => item);
  if (!usesSizes(run.mine)) return items;
  const styles = new Map((await run.shop.styles([...new Set(items.map((item) => item.product_id))])).map((style) => [style.id, style]));
  // a size that is named by itself beside its style keeps its own figures
  const named = new Set(items.map((item) => item.product_id));
  const all: Omit<T, "size">[] = [];
  // first the sizes with a price of their own, then the rest of the product
  const order = [...asked.keys()].sort((a, b) => Number((asked[a]!.size ?? null) === null) - Number((asked[b]!.size ?? null) === null));
  for (const at of order) {
    const [item, style, size] = [items[at]!, styles.get(items[at]!.product_id), asked[at]!.size ?? null];
    if (style === undefined) {
      all.push(item);
      continue;
    }
    const rows = style.rows.filter((row) => size === null || sameWord(row.size ?? null, tidySize(size, style.sizes)));
    if (rows.length === 0) return problem("unknown_size", `${style.name} has no size ${size}.`, `Its sizes are: ${style.sizes.join(", ") || "none"}.`);
    for (const row of rows) {
      if (named.has(row.id)) continue;
      named.add(row.id);
      all.push({ ...item, product_id: row.id });
    }
  }
  return all;
}

export async function isStyle(run: Run, id: string): Promise<Style | null> {
  return usesSizes(run.mine) ? ((await run.shop.styles([id]))[0] ?? null) : null;
}

/** A product in a list: what it has altogether, and only the sizes and colours that the list is about. */
export const goodsForModel = (style: Style, about: "all" | "low" | "out") => {
  const prices = style.rows.flatMap((row) => row.retail ?? []);
  return {
    style_id: style.id, name: style.name, category: style.category, base_unit: style.rows[0]?.base_unit ?? "piece",
    ...(about === "all"
      ? { sizes: style.sizes, colours: style.colours, in_stock_all_together: roundQty(style.rows.reduce((sum, row) => sum + row.stock, 0)),
        retail_rate: prices.length === 0 ? null : { from: Math.min(...prices), to: Math.max(...prices) },
        out_of_stock: style.rows.filter((row) => row.state === "out").map((row) => partText({ colour: row.colour ?? null, size: row.size ?? null })) }
      : { sizes_and_colours: style.rows.map((row) => ({ product_id: row.id, is: partText({ colour: row.colour ?? null, size: row.size ?? null }), in_stock: row.stock })) }),
  };
};

// ---------------------------------------------------------------------- sets

const setForModel = (set: GoodsSet) => ({
  set_id: set.id, name: set.name, in_one_set: setText(set), retail_price_of_one_set: set.retail, wholesale_price_of_one_set: set.wholesale,
  can_sell_now: setColours(set).map((colour) => ({ ...(colour === null ? {} : { colour }), full_sets: setsLeft(setParts(set, colour)!) })),
});

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\bsets?\b/gu, " ").replace(/\s+/g, " ").trim();
/** Sets with this name, and sets that hold one of these products. */
export async function setsFor(run: Run, query: string, found: readonly Product[]) {
  // accounts sees no sets, and no supplier bill has one; asking would refuse the whole search
  if (!usesSizes(run.mine) || run.mine.me.role === "accounts") return [];
  const words = plain(query);
  const ids = new Set(found.flatMap((row) => [row.id, ...(row.style_id === undefined ? [] : [row.style_id])]));
  const named = (set: GoodsSet) => {
    const name = plain(set.name);
    return words !== "" && name !== "" && (name.includes(words) || words.includes(name));
  };
  return (await run.shop.sets()).filter((set) => named(set) || set.items.some((item) => ids.has(item.style_id ?? item.product_id ?? "")))
    .sort((a, b) => Number(named(b)) - Number(named(a))).slice(0, 10).map(setForModel);
}

export const soldSets = z.array(z.object({
  set_id: z.string().uuid().describe("The set_id of an answer of find_product in this chat."),
  colour: colourWord.nullable().describe("The colour of the whole set, when can_sell_now names colours; null when it names none. Ask when it was not said."),
  qty: z.number().int().positive().max(10_000).describe("How many full sets."),
  price: maybeMoney("What the person said one full set costs; null when nothing was said. The rate comes from the set, and the app refuses another one."),
})).max(30).nullable().describe("Full sets that go out, each for the price of a set; null without one. Never write the products of the set into items as well.");
export const itemsBesideSets = (what: string, leaves = false) => z.array(z.object({
  ...(leaves ? { from_stock: fromStock } : {}) as { from_stock: typeof fromStock },
  product_id: productId, qty, unit,
  price: maybeMoney("What the person said these goods cost, as it was said; null when nothing was said. The rate comes from the product: the app compares the two and refuses another one."),
  price_per: per("this price"),
  discount: maybeMoney("Discount on this line as an amount of money; null when none was said."),
})).max(100).describe(`One entry per product, size and colour that ${what}; an empty list when only full sets are meant.`);
export const SELL_SIZES = "Every size and colour is a line of its own with its own product_id from sizes_and_colours. A full set goes into sets, not into items.";

/** The field sets is only there in a shop with sizes and colours, and null without one. */
export function withSets<T extends object>(input: T): Omit<T, "sets"> & Pick<SaleInput, "sets"> {
  const { sets, ...rest } = input as T & { sets?: SaleInput["sets"] | null };
  return { ...rest, ...(sets === null || sets === undefined ? {} : { sets }) };
}

// --------------------------------------------------------------- one product

type Change = Omit<StyleInput, "sizes" | "colours"> & { sizes: string[] | null; colours: string[] | null; take_off: { sizes: string[]; colours: string[] } | null };
/** For a product that is there, the model sends only what comes and what goes. The app keeps the rest, so no size is lost by leaving it out. */
export async function styleChange({ take_off, ...input }: Change, run: Run): Promise<StyleInput | Problem> {
  if (input.style_id === null) return input;
  const old = (await run.shop.styles([input.style_id]))[0];
  if (old === undefined) return problem("not_found", "This product is not in the shop.", "Call find_product and use a style_id from its answer.");
  const next = (now: readonly string[], more: readonly string[] | null, less: readonly string[], tidy: (word: string, used: readonly string[]) => string): string[] | string => {
    const gone = less.map((word) => tidy(word, now));
    const missing = gone.find((word) => !now.some((one) => sameWord(one, word)));
    if (missing !== undefined) return missing;
    return unique([...now, ...(more ?? []).map((word) => tidy(word, now))]).filter((word) => !gone.some((one) => sameWord(one, word)));
  };
  const sizes = next(old.sizes, input.sizes, take_off?.sizes ?? [], tidySize);
  const colours = next(old.colours, input.colours, take_off?.colours ?? [], tidyColour);
  for (const word of [sizes, colours]) if (typeof word === "string") return problem("unknown_size", `${old.name} has no ${word}.`, `Its sizes are: ${old.sizes.join(", ") || "none"}. Its colours are: ${old.colours.join(", ") || "none"}.`);
  return { ...input, sizes: sizes as string[], colours: colours as string[] };
}
