import { change, emptyCard, orDash, type Card, type Cell } from "./cards.js";
import type { AdjustInput, StyleInput } from "./inputs.js";
import { isProblem, problem, type Problem } from "./problems.js";
import { MAX_QTY, money, qty, roundMoney, roundQty, roundUnit } from "./rules/money.js";
import { costPerBase } from "./rules/per.js";
import { findUnit, unitKey } from "./rules/units.js";
import { goesOut, sizesText, thaansIn, type Taken } from "./thaanWork.js";
import { MAX_CELLS, MAX_COLOURS, MAX_SIZES, partText, sameWord, tidyColour, tidySize, unique, variantName } from "./rules/variants.js";
import { awayProblem, stillAway } from "./givenWork.js";
import { warnElsewhere } from "./placeWork.js";
import type { Product, Style } from "./store.js";
import { amountText, NO_PRODUCT, priceWarnings, REASON_TEXT, squash, unknownUnit, words as wordsAbout, type Desk, type Extra, type WorkedOut } from "./workOut.js";

/** One product in sizes and colours: its card, its stock and taking it off the list. */

type Which = "retail" | "wholesale";
type SizePrice = { size: string; retail: number | null; wholesale: number | null };
export type StylePrices = { retail: number | null; wholesale: number | null; cost: number | null | undefined; size_prices: SizePrice[] };

/** The value that most rows have; the first one when several are equally often. */
function most<T>(values: readonly T[]): T | undefined {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** One price for the whole product, and the sizes that have another one. */
export function stylePrices(style: Pick<Style, "sizes" | "rows">): StylePrices {
  const base = { retail: most(style.rows.map((row) => row.retail)) ?? null, wholesale: most(style.rows.map((row) => row.wholesale)) ?? null };
  const size_prices = style.sizes.flatMap((size) => {
    const rows = style.rows.filter((row) => sameWord(row.size ?? null, size));
    const other = (which: Which) => {
      const price = most(rows.map((row) => row[which])) ?? null;
      return price === base[which] || rows.some((row) => row[which] !== price) ? null : price;
    };
    const found = { size, retail: other("retail"), wholesale: other("wholesale") };
    return found.retail === null && found.wholesale === null ? [] : [found];
  });
  const costs = style.rows.map((row) => row.cost);
  return { ...base, cost: most(costs.filter((cost) => cost !== null && cost !== undefined)) ?? (costs.some((cost) => cost !== undefined) ? null : undefined), size_prices };
}

/** "Rs 3,500, XL Rs 3,800" */
export const stylePriceText = (prices: Pick<StylePrices, "size_prices" | Which>, which: Which, currency: string): string =>
  [orDash(prices[which], (value) => money(value, currency)),
    ...prices.size_prices.flatMap((row) => (row[which] === null ? [] : [`${row.size} ${money(row[which], currency)}`]))].join(", ");

type Cells = readonly { size?: string | null; colour?: string | null }[];
/** Colours down, sizes across; the figures come from write, "" where there is no such size and colour. */
export function gridTable<T extends Cells[number]>(style: Pick<Style, "sizes" | "colours">, rows: readonly T[], write: (row: T) => Cell, total: ((rows: readonly T[]) => string) | null): NonNullable<Card["table"]> {
  const sizes: (string | null)[] = style.sizes.length === 0 ? [null] : style.sizes;
  const colours: (string | null)[] = style.colours.length === 0 ? [null] : style.colours;
  const sum = total !== null && sizes.length > 1;
  return {
    columns: [{ label: style.colours.length === 0 ? "Size" : "Colour", number: false }, ...sizes.map((size) => ({ label: size ?? "Stock", number: true })), ...(sum ? [{ label: "Total", number: true }] : [])],
    rows: colours.map((colour) => {
      const mine = rows.filter((row) => sameWord(row.colour ?? null, colour));
      const cell = (size: string | null) => {
        const row = mine.find((item) => sameWord(item.size ?? null, size));
        return row === undefined ? "" : write(row);
      };
      return [colour ?? "All", ...sizes.map(cell), ...(sum ? [total(mine)] : [])];
    }),
    more: 0,
  };
}

const list = (words: readonly string[]) => (words.length === 0 ? "—" : words.join(", "));

export async function style(input: StyleInput, desk: Desk, extra: Extra): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  const [words, found] = await Promise.all([desk.shop.styleWords(), input.style_id === null ? null : desk.shop.styles([input.style_id])]);
  const old = found === null ? null : found[0];
  if (old === undefined) return NO_PRODUCT;
  if (old !== null && extra.rev !== undefined && extra.rev !== old.rev) {
    return problem("changed", `${old.name} was changed.`, "Open it again to see the new details.");
  }
  const keep = extra.full === true ? null : old;
  const sample = old?.rows[0];
  const name = squash(input.name).slice(0, 80);
  const baseUnit = squash(input.base_unit ?? sample?.base_unit ?? "piece");
  if (name === "" || baseUnit === "") return problem("missing_name", "A product needs a name and a unit.", "Ask for the missing one.");
  const sizes = unique((input.sizes ?? old?.sizes ?? []).map((size) => tidySize(size, words.sizes)));
  const colours = unique((input.colours ?? old?.colours ?? []).map((colour) => tidyColour(colour, words.colours)));
  if (sizes.length === 0 && colours.length === 0) return problem("no_sizes", "Choose at least one size or one colour.", "When the person named no size and no colour, call prepare_product with the same values now; do not ask. Ask only when they said that it comes in sizes or colours without naming them.");
  if (sizes.some((size) => size.length > 12) || colours.some((colour) => colour.length > 24)) {
    return problem("long_word", "A size can have 12 letters, a colour 24.", "Ask for a shorter word.");
  }
  if (sizes.length > MAX_SIZES || colours.length > MAX_COLOURS || Math.max(sizes.length, 1) * Math.max(colours.length, 1) > MAX_CELLS) {
    return problem("too_many", `One product can have ${MAX_SIZES} sizes, ${MAX_COLOURS} colours and ${MAX_CELLS} of both together.`, "Make two products of it.");
  }
  if (old !== null && input.opening !== null) return problem("no_opening", "Opening stock is only for a new product.", "Use prepare_stock_adjustment for goods that came in.");

  const units: { name: string; contains: number }[] = [];
  for (const unit of input.units ?? keep?.rows[0]?.units ?? []) {
    const one = { name: squash(unit.name), contains: roundUnit(unit.contains) };
    if (one.name === "" || one.contains <= 0) return problem("wrong_unit", "Every extra unit needs a name and how many it holds.", "Ask how many it holds.");
    if (unitKey(one.name) === unitKey(baseUnit) || units.some((other) => unitKey(other.name) === unitKey(one.name))) {
      return problem("wrong_unit", `The unit "${one.name}" is named twice.`, "Name every unit once and leave the base unit out of units.");
    }
    units.push(one);
  }

  const before = old === null ? null : stylePrices(old);
  const next: StylePrices = {
    cost: undefined,
    retail: input.retail === null ? (keep === null ? null : before!.retail) : roundMoney(input.retail),
    wholesale: input.wholesale === null ? (keep === null ? null : before!.wholesale) : roundMoney(input.wholesale),
    size_prices: [],
  };
  for (const row of input.size_prices ?? (keep === null ? [] : before!.size_prices)) {
    const size = sizes.find((item) => sameWord(item, tidySize(row.size, words.sizes)));
    if (size === undefined) {
      if (input.size_prices === null) continue;
      return problem("unknown_size", `${name} has no size "${squash(row.size).slice(0, 12)}".`, `Its sizes are: ${list(sizes)}.`);
    }
    if (next.size_prices.some((item) => item.size === size)) return problem("twice", `The size ${size} has two prices.`, "Give one price for it.");
    const own = (which: Which) => (row[which] === null || roundMoney(row[which]) === next[which] ? null : roundMoney(row[which]));
    const one = { size, retail: own("retail"), wholesale: own("wholesale") };
    if (one.retail !== null || one.wholesale !== null) next.size_prices.push(one);
  }
  next.size_prices.sort((a, b) => sizes.indexOf(a.size) - sizes.indexOf(b.size));
  const priceFor = (prices: Pick<StylePrices, "size_prices" | Which>, size: string | null, which: Which) =>
    prices.size_prices.find((row) => sameWord(row.size, size))?.[which] ?? prices[which];

  // ---- every size with every colour; what is there already keeps its row
  const has = (words_: readonly string[], word: string | null | undefined) => (word === null || word === undefined ? words_.length === 0 : words_.some((item) => sameWord(item, word)));
  const wanted = (colours.length === 0 ? [null] : colours).flatMap((colour) => (sizes.length === 0 ? [null] : sizes).map((size) => ({ size, colour })));
  const oldRows = old?.rows ?? [];
  const gone = oldRows.filter((row) => !has(sizes, row.size) || !has(colours, row.colour));
  const away = stillAway(gone);
  if (away !== null) return away;
  const cells = wanted.flatMap((part) => {
    const row = oldRows.find((item) => sameWord(item.size ?? null, part.size) && sameWord(item.colour ?? null, part.colour));
    // a size that never came in this colour stays away; a new size or colour comes in full
    if (row === undefined && old !== null && has(old.sizes, part.size) && has(old.colours, part.colour)) return [];
    return [{ ...part, row, name: variantName(name, part) }];
  });

  const opening = new Map<number, number>();
  const lengths = new Map<number, number[]>();
  let cost: number | null = null;
  if (input.opening !== null) {
    const unit = findUnit({ base_unit: baseUnit, units }, input.opening.unit);
    if (unit === null) return unknownUnit({ name, base_unit: baseUnit, units }, input.opening.unit);
    const put = (at: number, amount: number) => {
      const base = roundQty(amount * unit.contains);
      if (base > MAX_QTY) return false;
      if (base > 0) opening.set(at, base); else opening.delete(at);
      const thaans = base > 0 ? thaansIn(amount, unit, base) : null;
      if (Array.isArray(thaans)) lengths.set(at, thaans); else lengths.delete(at);
      return true;
    };
    if (input.opening.each !== null && !cells.every((_, at) => put(at, input.opening!.each!))) return problem("wrong_quantity", "This quantity is too large.", "Ask for the quantity again.");
    const named = new Set<number>();
    for (const cell of input.opening.cells) {
      const size = cell.size === null ? null : tidySize(cell.size, words.sizes);
      const colour = cell.colour === null ? null : tidyColour(cell.colour, words.colours);
      const at = cells.findIndex((item) => sameWord(item.size, size) && sameWord(item.colour, colour));
      if (at < 0) return problem("unknown_size", `${name} has no ${partText({ size, colour }) || "such size"}.`, `Sizes: ${list(sizes)}. Colours: ${list(colours)}. Name both for every cell.`);
      if (named.has(at)) return problem("twice", `${partText({ size, colour })} is written twice.`, "Send every size and colour once.");
      named.add(at);
      if (!put(at, cell.qty)) return problem("wrong_quantity", "This quantity is too large.", "Ask for the quantity again.");
    }
    if (input.opening.cost !== null) {
      const all = roundQty([...opening.values()].reduce((sum, amount) => sum + amount, 0));
      cost = costPerBase(input.opening.cost, input.opening.cost_per, unit.contains, all, { base_unit: baseUnit, units });
      if (cost === null) return all === 0 ? problem("wrong_quantity", "There is no quantity for this price.", "Ask how many there are of each size and colour.")
        : unknownUnit({ name, base_unit: baseUnit, units }, input.opening.cost_per ?? "");
    }
  }

  const renamed = old === null || !sameWord(old.name, name);
  const own = new Set(oldRows.map((row) => row.name.toLowerCase()));
  const fresh = [...(renamed ? [name] : []), ...cells.filter((cell) => !own.has(cell.name.toLowerCase())).map((cell) => cell.name)];
  if (fresh.length > 0) {
    const [taken] = await desk.shop.takenNames(fresh);
    if (taken !== undefined) {
      return problem("name_taken", `A product with the name "${fresh.find((item) => item.toLowerCase() === taken) ?? taken}" is already in the shop.`,
        "Call find_product. Change that product, or ask for a name that tells the two apart.");
    }
  }

  const rows = cells.map((cell, at) => {
    const price = (which: Which) => {
      const value = priceFor(next, cell.size, which);
      // a price of one single colour stays when the prices of the form did not change
      return cell.row !== undefined && before !== null && priceFor(before, cell.size, which) === value ? cell.row[which] : value;
    };
    return {
      id: cell.row?.id ?? null, rev: cell.row?.rev ?? null, size: cell.size, colour: cell.colour, name: cell.name, retail: price("retail"), wholesale: price("wholesale"),
      opening: opening.has(at) ? { qty: opening.get(at)!, cost, ...(lengths.has(at) ? { thaans: lengths.get(at)! } : {}) } : null,
    };
  });
  const category = input.category === null ? (keep?.category ?? null) : squash(input.category) || null;
  const description = wordsAbout(input.description, old?.description ?? null);
  const low = input.low_stock_at === null ? (sample?.low_stock_at ?? null) : roundQty(input.low_stock_at);

  const unitsText = (items: readonly { name: string; contains: number }[], base: string) => (items.length === 0 ? "—" : items.map((unit) => `1 ${unit.name} = ${qty(unit.contains)} ${base}`).join(", "));
  const perBase = `per ${baseUnit}`;
  const lowText = (value: number | null, unit: string) => (value === null ? "—" : `${qty(value)} ${unit}`);
  const nothing = { retail: null, wholesale: null, size_prices: [] };
  const lines: [string, string, string][] = [
    ["Name", old?.name ?? "—", name],
    ["Category", old?.category ?? "—", category ?? "—"],
    ["Unit", sample?.base_unit ?? "—", baseUnit],
    ["Other units", sample === undefined ? "—" : unitsText(sample.units, sample.base_unit), unitsText(units, baseUnit)],
    ["Colours", list(old?.colours ?? []), list(colours)],
    ["Sizes", list(old?.sizes ?? []), list(sizes)],
    [`Retail rate ${perBase}`, stylePriceText(before ?? nothing, "retail", currency), stylePriceText(next, "retail", currency)],
    [`Wholesale rate ${perBase}`, stylePriceText(before ?? nothing, "wholesale", currency), stylePriceText(next, "wholesale", currency)],
    ["Description", old?.description ?? "—", description ?? "—"],
    ["Low stock at", lowText(sample?.low_stock_at ?? null, sample?.base_unit ?? ""), lowText(low, baseUnit)],
  ];
  const card = emptyCard(old === null ? "Save this product?" : "Save these changes?", old?.name ?? name);
  const pieces = roundQty([...opening.values()].reduce((sum, amount) => sum + amount, 0));
  if (old === null) {
    for (const [label, , value] of lines) if (label !== "Name" && value !== "—") card.lines.push({ label, value });
    if (pieces > 0) {
      card.lines.push({ label: "Stock now", value: `${qty(pieces)} ${baseUnit}` }, { label: `Purchase rate ${perBase}`, value: orDash(cost, (value) => money(value, currency)) });
      card.table = gridTable({ sizes, colours }, rows, (row) => qty(row.opening?.qty ?? 0), (mine) => qty(mine.reduce((sum, row) => sum + (row.opening?.qty ?? 0), 0)));
      if (cost !== null) card.total = { label: "Value of stock", value: money(pieces * cost, currency) };
      else card.warnings.push("No purchase rate, so profit on this stock cannot be counted later.");
    }
    if (rows.every((row) => row.retail === null && row.wholesale === null)) card.warnings.push("No selling rate yet.");
    const near = (await desk.shop.findProducts(name, 1)).rows[0];
    if (near !== undefined && near.match >= 0.8) card.warnings.push(`A product with a similar name is already there: ${near.style ?? near.name}.`);
  } else {
    for (const [label, from, to] of lines) if (from !== to) card.lines.push({ label, value: { from, to } });
    if (card.lines.length === 0 && gone.length === 0) return problem("no_change", `Nothing changes for ${old.name}.`, "Tell the person that it is already like this.");
    const left = gone.filter((row) => row.stock > 0);
    if (left.length > 0) {
      card.warnings.push(`Still in stock, but not counted any more: ${left.slice(0, 6).map((row) => `${partText({ colour: row.colour ?? null, size: row.size ?? null })} ${qty(row.stock)} ${row.base_unit}`).join("; ")}${left.length > 6 ? ` and ${left.length - 6} more` : ""}.`);
    }
  }
  // the dearest one: a price can be fine for one colour and a loss for another
  const costs = oldRows.flatMap((row) => row.cost ?? []);
  const cheapest = { cost: old === null ? cost : costs.length === 0 ? null : Math.max(...costs), retail: next.retail, wholesale: next.wholesale };
  card.warnings.push(...priceWarnings(name, cheapest, currency));
  return {
    payload: {
      id: old?.id ?? null, rev: old?.rev ?? null, name, category, sizes, colours, base_unit: baseUnit, units, low_stock_at: low, description,
      rows, gone: gone.map((row) => ({ id: row.id, stock: row.stock })),
    },
    card,
    facts: { name, new: old === null, sizes_and_colours: rows.length, ...(old === null ? { in_stock: pieces } : {}) },
  };
}

const labelOf = (row: Product) => partText({ colour: row.colour ?? null, size: row.size ?? null }) || row.name;

/** Goods that came or went in several sizes and colours of one product. */
export async function styleStock(input: AdjustInput & { items: NonNullable<AdjustInput["items"]> }, desk: Desk): Promise<WorkedOut | Problem> {
  const found = new Map((await desk.shop.products([...new Set(input.items.map((item) => item.product_id))])).map((row) => [row.id, row]));
  const comes = input.reason === "received" || input.reason === "found";
  const parts: { thaans: number[] | null; gone: Taken | null; row: Product; base: number; after: number; holds: number; cost: number | null; text: string }[] = [];
  for (const item of input.items) {
    const row = found.get(item.product_id);
    if (row === undefined) return NO_PRODUCT;
    if (parts.some((part) => part.row.id === row.id)) return problem("twice", `${row.name} is in the list twice.`, "Send every size and colour once.");
    const unit = findUnit(row, item.unit);
    if (unit === null) return unknownUnit(row, item.unit);
    const base = roundQty(Math.abs(item.change) * unit.contains);
    if (base <= 0 || base > MAX_QTY) return problem("wrong_quantity", "This quantity is too small or too large.", "Ask for the quantity again.");
    const after = roundQty(comes ? row.stock + base : row.stock - base);
    if (after < 0) {
      return problem("too_little", `Only ${qty(Math.max(row.stock, 0))} ${row.base_unit} of ${row.name} are in stock, ${qty(base)} cannot go out.`,
        "Tell the person the stock and ask for the right quantity, or offer a stock count.");
    }
    const away = comes ? null : awayProblem(row, base);
    if (away !== null) return away;
    const lengths = comes ? thaansIn(item.change, unit, base, item.thaans) : null;
    if (isProblem(lengths)) return lengths;
    const gone = comes ? null : await goesOut([{ product: row, count: Math.abs(item.change), unit, base, choice: item.stock }], desk.shop, desk.currency);
    if (isProblem(gone)) return gone;
    parts.push({ thaans: lengths, gone: gone?.[0] ?? null, row, base, after, holds: unit.contains, cost: null, text: amountText(Math.abs(item.change), unit.name, base, row.base_unit) });
  }
  if (input.reason === "received" && input.cost !== null) {
    // one amount for everything is shared by the quantity, so the same units are needed
    const all = roundQty(parts.reduce((sum, part) => sum + part.base, 0));
    for (const part of parts) {
      part.cost = costPerBase(input.cost, input.cost_per, part.holds, all, part.row);
      if (part.cost === null) return unknownUnit(part.row, input.cost_per ?? "");
    }
  }
  const [first] = parts;
  if (first === undefined) return problem("empty", "Write how many came or went.", "Ask for the sizes and colours.");
  const one = parts.every((part) => part.row.style_id !== undefined && part.row.style_id === first.row.style_id);
  const name = one ? first.row.style! : first.row.name;
  const note = input.note === null ? null : squash(input.note).slice(0, 300) || null;
  const card = emptyCard("Save this stock change?", one ? name : null);
  const unit = first.row.base_unit;
  card.lines.push({ label: "Reason", value: REASON_TEXT[input.reason] });
  if (parts.every((part) => part.row.base_unit === unit)) {
    card.lines.push({ label: "Quantity", value: `${comes ? "+" : "-"}${qty(parts.reduce((sum, part) => sum + part.base, 0))} ${unit}` });
  }
  card.table = {
    columns: [{ label: "Product", number: false }, { label: "Quantity", number: true }, { label: "In stock", number: true }],
    rows: parts.map(({ row, after, text }): Cell[] => [one ? labelOf(row) : row.name, `${comes ? "+" : "-"}${text}`, change(qty(row.stock), qty(after))]), more: 0,
  };
  card.colours = parts.map(({ row }) => row.colour ?? null);
  const came = parts.flatMap(({ thaans }) => thaans ?? []);
  if (came.length > 0) card.lines.push({ label: "Thaans", value: sizesText(came, unit) });
  card.lines.push(...parts.flatMap(({ gone }) => gone?.lines ?? []));
  if (input.reason === "received") {
    if (input.cost === null) card.warnings.push("No purchase rate, so profit on these goods cannot be counted later.");
    else card.total = { label: "Value of goods", value: money(parts.reduce((sum, part) => sum + part.base * part.cost!, 0), desk.currency) };
  }
  if (note !== null) card.lines.push({ label: "Note", value: note });
  if (!comes) await warnElsewhere(parts.map(({ row, base }) => ({ product: row, base })), desk, card);
  return {
    payload: { name, reason: input.reason, note, items: parts.map(({ row, base, cost, thaans, gone }) => ({ id: row.id, stock: row.stock, change: comes ? base : -base, cost, ...(thaans === null ? {} : { thaans }), ...(gone === null ? {} : { take: gone.take }) })) },
    card,
    facts: { name, sizes_and_colours: parts.length },
  };
}

export async function styleArchive(id: string, desk: Desk): Promise<WorkedOut | Problem> {
  const [old] = await desk.shop.styles([id]);
  if (old === undefined) return NO_PRODUCT;
  const away = stillAway(old.rows);
  if (away !== null) return away;
  const unit = old.rows[0]?.base_unit ?? "piece";
  const stock = roundQty(old.rows.reduce((sum, row) => sum + row.stock, 0));
  const card = emptyCard("Remove this product from the list?", old.name);
  card.lines.push({ label: "In stock", value: `${qty(stock)} ${unit}` });
  if (stock > 0) card.warnings.push(`${qty(stock)} ${unit} are still in stock. They will not be counted now.`);
  return {
    payload: { style_id: old.id, rev: old.rev, stock, items: old.rows.map((row) => ({ id: row.id, stock: row.stock })) }, card,
    facts: { name: old.name, stock },
  };
}
