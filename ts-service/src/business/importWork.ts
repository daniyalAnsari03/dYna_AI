import { emptyCard, orDash } from "./cards.js";
import type { ImportInput } from "./inputs.js";
import { problem, type Problem } from "./problems.js";
import { money, priceRange, qty, roundQty } from "./rules/money.js";
import { unitKey } from "./rules/units.js";
import { MAX_CELLS, MAX_COLOURS, MAX_SIZES, partText, sameWord, sizeOrder, tidyColour, tidySize, variantName } from "./rules/variants.js";
import type { Style } from "./store.js";
import { stylePrices } from "./styleWork.js";
import type { Desk, WorkedOut } from "./workOut.js";
import { readRows, type ImportRow, type RowProblem } from "./workbook.js";

/** Products of an Excel file. Rows with a size or a colour that have the same name become one product. */

type Part = { size: string | null; colour: string | null };
type Fresh = ImportRow & { part: Part };
/** one product in sizes and colours: what is there already, and the new rows of the file */
type Grown = { old: Style | null; name: string; sizes: string[]; colours: string[]; unit: string; rows: Fresh[]; known: number };

const SHOWN_ROWS = 8;
const openingOf = (row: ImportRow) => (row.qty === null || row.qty === 0 ? null : { qty: row.qty, cost: row.cost });

async function grow(rows: readonly ImportRow[], desk: Desk, problems: RowProblem[]): Promise<Grown[]> {
  if (rows.length === 0) return [];
  const words = await desk.shop.styleWords();
  const groups = new Map<string, ImportRow[]>();
  for (const row of rows) groups.set(row.name.toLowerCase(), [...(groups.get(row.name.toLowerCase()) ?? []), row]);
  const names = [...groups.values()].map((group) => group[0]!.name);
  // one question for every name; a file has few products in sizes, but each has many rows
  const there = new Map<string, Style>();
  const goods = await desk.shop.goods({ filter: "all", query: null, category: null, limit: 5000, offset: 0 });
  for (const row of goods.rows) if ("rows" in row) there.set(row.name.toLowerCase(), row);
  const taken = new Set(await desk.shop.takenNames(names));
  const grown: Grown[] = [];
  for (const [key, group] of groups) {
    const old = there.get(key) ?? null;
    const sample = group[0]!;
    const one: Grown = { old, name: old?.name ?? sample.name.slice(0, 80), sizes: [...(old?.sizes ?? [])], colours: [...(old?.colours ?? [])], unit: old?.rows[0]?.base_unit ?? sample.unit, rows: [], known: 0 };
    const fail = (row: ImportRow, say: string) => problems.push({ line: row.line, name: row.name, say });
    if (old === null && taken.has(key)) {
      for (const row of group) fail(row, "a product with this name is there without sizes and colours");
      continue;
    }
    // what the first row has, all rows need
    const needs = { size: old === null ? sample.size !== null : old.sizes.length > 0, colour: old === null ? sample.colour !== null : old.colours.length > 0 };
    for (const row of group) {
      const wrong = (["size", "colour"] as const).find((what) => (row[what] !== null) !== needs[what]);
      if (wrong !== undefined) {
        fail(row, needs[wrong] ? `no ${wrong}` : `this product has no ${wrong}s`);
        continue;
      }
      const part: Part = {
        size: row.size === null ? null : tidySize(row.size, [...one.sizes, ...words.sizes]),
        colour: row.colour === null ? null : tidyColour(row.colour, [...one.colours, ...words.colours]),
      };
      if ((part.size?.length ?? 0) > 12 || (part.colour?.length ?? 0) > 24) {
        fail(row, "the size or the colour is too long");
        continue;
      }
      if (!row.no_unit && unitKey(row.unit) !== unitKey(one.unit)) {
        fail(row, `the unit is not ${one.unit}`);
        continue;
      }
      if (old?.rows.some((other) => sameWord(other.size ?? null, part.size) && sameWord(other.colour ?? null, part.colour))) {
        one.known += 1;
        continue;
      }
      const [size, colour] = [part.size === null || one.sizes.some((word) => sameWord(word, part.size)), part.colour === null || one.colours.some((word) => sameWord(word, part.colour))];
      const [sizes, colours] = [one.sizes.length + (size ? 0 : 1), one.colours.length + (colour ? 0 : 1)];
      if (sizes > MAX_SIZES || colours > MAX_COLOURS || Math.max(sizes, 1) * Math.max(colours, 1) > MAX_CELLS) {
        fail(row, "too many sizes and colours for one product");
        continue;
      }
      if (!size) one.sizes.push(part.size!);
      if (!colour) one.colours.push(part.colour!);
      one.rows.push({ ...row, part });
    }
    if (old === null) one.sizes = sizeOrder(one.sizes);
    grown.push(one);
  }
  return grown;
}

/** The same shape as a style that is saved by hand: all its rows, the new ones without an id. */
function styleOf({ old, name, sizes, colours, unit, rows }: Grown) {
  const sample = old?.rows[0];
  const base = old === null ? null : stylePrices(old);
  return {
    id: old?.id ?? null, rev: old?.rev ?? null, name, sizes, colours, base_unit: unit, category: old === null ? (rows.find((row) => row.category !== null)?.category ?? null) : old.category,
    units: sample?.units ?? [], low_stock_at: sample?.low_stock_at ?? null, gone: [],
    rows: [
      ...(old?.rows ?? []).map((row) => ({ id: row.id, rev: row.rev, size: row.size ?? null, colour: row.colour ?? null, name: row.name, retail: row.retail, wholesale: row.wholesale, opening: null })),
      ...rows.map((row) => {
        const own = base?.size_prices.find((price) => sameWord(price.size, row.part.size));
        return {
          id: null, rev: null, ...row.part, name: variantName(name, row.part),
          retail: row.retail ?? own?.retail ?? base?.retail ?? null, wholesale: row.wholesale ?? own?.wholesale ?? base?.wholesale ?? null, opening: openingOf(row),
        };
      }),
    ],
  };
}

export async function importFile(input: ImportInput, desk: Desk): Promise<WorkedOut | Problem> {
  const file = await desk.sheet(input.file_id);
  if ("problem" in file) return file;
  const { sheet } = file;
  for (const column of Object.values(input.columns)) {
    if (column !== null && column !== undefined && !sheet.columns.includes(column)) {
      return problem("unknown_column", `The file has no column "${column.slice(0, 60)}". Its columns are: ${sheet.columns.join(", ")}.`, "Use the headings exactly as they are written.");
    }
  }
  const { rows, problems } = readRows(sheet, input.columns);
  const sized = new Set(rows.filter((row) => row.size !== null || row.colour !== null).map((row) => row.name.toLowerCase()));
  const grown = await grow(rows.filter((row) => sized.has(row.name.toLowerCase())), desk, problems);
  const single = rows.filter((row) => !sized.has(row.name.toLowerCase()));
  const taken = new Set(single.length === 0 ? [] : await desk.shop.takenNames(single.map((row) => row.name)));
  const items = single.filter((row) => !taken.has(row.name.toLowerCase()));
  const styles = grown.filter((one) => one.rows.length > 0);
  const cells = styles.flatMap((one) => one.rows);
  const known = single.length - items.length + grown.reduce((sum, one) => sum + one.known, 0);
  const all: ImportRow[] = [...cells, ...items];
  if (all.length === 0) {
    return problem("nothing_to_add",
      known > 0 ? `All ${known} products of this file are already in the shop.` : "No row of this file could be read as a product.",
      known > 0 ? "Say so. To change prices or stock use the other tools." : "Check which column holds the product name.");
  }
  problems.sort((a, b) => a.line - b.line);
  const fresh = styles.filter((one) => one.old === null);
  const card = emptyCard("Add these products?", file.name);
  const added = items.length + fresh.length;
  card.goods = added > 0 ? `${qty(added)} ${added === 1 ? "product was" : "products were"}` : `${qty(cells.length)} ${cells.length === 1 ? "size or colour was" : "sizes and colours were"}`;
  if (items.length + fresh.length > 0) card.lines.push({ label: "New products", value: qty(items.length + fresh.length) });
  if (cells.length > 0) card.lines.push({ label: "New sizes and colours", value: qty(cells.length) });
  if (known > 0) card.lines.push({ label: "Already in the shop, left as they are", value: qty(known) });
  if (problems.length > 0) card.lines.push({ label: "Rows left out", value: qty(problems.length) });
  const { currency } = desk;
  const show = (value: number | null) => orDash(value, (v) => money(v, currency));
  const range = (one: Grown, which: "cost" | "retail" | "wholesale") => priceRange(one.rows.map((row) => row[which]), currency);
  const table = [
    ...styles.map((one) => [
      `${one.name}: ${one.rows.length <= 3 ? one.rows.map((row) => partText(row.part).replace(", ", " ")).join(", ") : `${one.rows.length} sizes and colours`}`,
      `${qty(roundQty(one.rows.reduce((sum, row) => sum + (row.qty ?? 0), 0)))} ${one.unit}`, range(one, "cost"), range(one, "retail"), range(one, "wholesale"),
    ]),
    ...items.map((row) => [row.name, row.qty === null ? "—" : `${qty(row.qty)} ${row.unit}`, show(row.cost), show(row.retail), show(row.wholesale)]),
  ];
  card.table = {
    columns: [
      { label: "Product", number: false }, { label: "Stock", number: true }, { label: "Purchase rate", number: true },
      { label: "Retail", number: true }, { label: "Wholesale", number: true },
    ],
    rows: table.slice(0, SHOWN_ROWS), more: Math.max(0, table.length - SHOWN_ROWS),
  };
  const value = all.reduce((sum, row) => sum + (row.qty ?? 0) * (row.cost ?? 0), 0);
  if (value > 0) card.total = { label: "Value of stock", value: money(value, currency) };
  for (const row of problems.slice(0, 5)) card.warnings.push(`Row ${row.line}${row.name === null ? "" : ` (${row.name})`}: ${row.say}.`);
  if (problems.length > 5) card.warnings.push(`${problems.length - 5} more rows have a problem.`);
  if (sheet.left_out > 0) card.warnings.push(`${qty(sheet.left_out)} rows at the end were not read. One file can hold ${qty(sheet.rows.length)} products.`);
  const noCost = all.filter((row) => (row.qty ?? 0) > 0 && row.cost === null).length;
  if (noCost > 0) card.warnings.push(`${noCost} ${noCost === 1 ? "product has" : "products have"} stock but no purchase rate.`);
  const below = all.filter((row) => row.cost !== null && row.retail !== null && row.retail < row.cost).length;
  if (below > 0) card.warnings.push(`${below} ${below === 1 ? "product has" : "products have"} a retail rate below the purchase rate.`);
  return {
    payload: {
      file: file.name,
      items: items.map((row) => ({
        id: null, name: row.name, category: row.category, base_unit: row.unit, units: [], nicknames: [], low_stock_at: null,
        retail: row.retail, wholesale: row.wholesale, opening: openingOf(row),
      })),
      ...(styles.length === 0 ? {} : { styles: styles.map(styleOf) }),
    },
    card,
    facts: { new_products: items.length + fresh.length, ...(cells.length === 0 ? {} : { new_sizes_and_colours: cells.length }), already_in_the_shop: known, rows_left_out: problems.length + sheet.left_out },
  };
}
