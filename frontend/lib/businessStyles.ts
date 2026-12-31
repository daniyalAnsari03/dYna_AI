import { t } from "./businessWords";
import { hueOf } from "./businessColours";
import { tsRequest } from "./api";
import type { MyBusiness } from "./business";
import { amount, send, typedNumber, zone, type Product, type Reason, type Saved, type TableView, type Unit } from "./businessWork";

/** One product in sizes and colours: its shapes, its calls and the words of the screens. */

export type SizePrice = { size: string; retail: number | null; wholesale: number | null };
/** Every size and colour is a product of its own in rows. */
export type Style = {
  id: string;
  name: string;
  category: string | null;
  sizes: string[];
  colours: string[];
  rev: number;
  rows: Product[];
  retail: number | null;
  wholesale: number | null;
  /** not sent to a role that may not see purchase rates */
  cost?: number | null;
  description?: string | null;
  size_prices: SizePrice[];
};
export type Goods = Product | Style;
export type GoodsList = { total: number; rows: Goods[]; categories: string[] };
export type Words = { colours: string[]; sizes: string[]; units: string[]; categories: string[] };
export type StyleForm = {
  name: string;
  category: string | null;
  base_unit: string;
  units: Unit[];
  sizes: string[];
  colours: string[];
  retail: number | null;
  wholesale: number | null;
  size_prices: SizePrice[];
  low_stock_at: number | null;
  description?: string | null;
};
export type StyleOpening = { cells: { size: string | null; colour: string | null; qty: number }[]; unit: string; cost: number | null };

export const hasVariants = (business: MyBusiness) => business.shop.sections.includes("variants");
export const isStyle = (row: Goods): row is Style => "rows" in row;

export function listGoods(query: { filter: "all" | "low"; query: string; category: string | null; offset: number }) {
  const params = new URLSearchParams({ filter: query.filter, query: query.query, limit: "50", offset: String(query.offset) });
  if (query.category !== null) params.set("category", query.category);
  return tsRequest<GoodsList>(`/business/goods?${params}`);
}
export const styleWords = () => tsRequest<Words>("/business/styles/words");
export const readStyle = (id: string) => tsRequest<Style>(`/business/styles/${id}`);
export const styleHistory = (id: string) => tsRequest<TableView>(`/business/styles/${id}/history?${new URLSearchParams({ timezone: zone() })}`);
export const addStyle = (requestId: string, form: StyleForm, opening: StyleOpening | null) =>
  send<Saved>("/business/styles", "POST", { request_id: requestId, ...form, opening });
export const editStyle = (requestId: string, { id, rev }: Style, form: StyleForm) =>
  send<Saved>(`/business/styles/${id}`, "PUT", { request_id: requestId, rev, ...form });
type Cells = { product_id: string; amount: number }[];
export const changeStyleStock = (requestId: string, id: string, body: { items: Cells; unit: string; reason: Reason; cost: number | null; note: string | null }) =>
  send<Saved>(`/business/styles/${id}/stock`, "POST", { request_id: requestId, ...body });
export const countStyle = (requestId: string, id: string, body: { items: Cells; unit: string }) =>
  send<Saved>(`/business/styles/${id}/count`, "POST", { request_id: requestId, ...body });
export const archiveStyle = (requestId: string, id: string) => send<Saved>(`/business/styles/${id}/archive`, "POST", { request_id: requestId });

// ---------------------------------------------------------------- words that are ready to tap

export const SIZE_SETS: readonly { name: string; sizes: readonly string[] }[] = [
  { name: "S to XXL", sizes: ["S", "M", "L", "XL", "XXL"] },
  { name: "28 to 40", sizes: ["28", "30", "32", "34", "36", "38", "40"] },
  { name: "Kids", sizes: ["2 Y", "4 Y", "6 Y", "8 Y", "10 Y", "12 Y", "14 Y"] },
  { name: "Free size", sizes: ["Free size"] },
];
export const COLOURS = ["Blue", "Black", "Red", "White", "Green", "Pink", "Maroon", "Beige", "Navy", "Mustard", "Grey", "Peach"];
/** "Lawn Suit, Blue, M": the colour with a dot, so a bill line can show it. */
export const colourIn = (name: string): string | null => name.split(", ").slice(1).find((word) => hueOf(word) !== undefined) ?? null;
const IN_SIZE = / (\d*X*[SL]|M|\d+( Y)?|Free size)$/i;
/**
 * All colours of a text that names goods, each once: "Lawn Suit: Blue, Red S", "20 gaz Lawn, Blue, 2 piece Shirt, Red and 3 more".
 * The first word is the name of the product and never a colour.
 */
export function coloursIn(text: string): string[] {
  const words = text.replace(/ and \d+ more$/, "").replace(/ \([^()]*\)$/, "").split(/: |, /).slice(1);
  return joined(words.map((word) => (hueOf(word) === undefined ? word.replace(IN_SIZE, "") : word)).filter((word) => hueOf(word) !== undefined));
}
/** The colours of a product, or of one in sizes and colours. A colour without a known shade counts too. */
export const coloursOf = (item: Goods): readonly string[] => ("rows" in item ? item.colours : item.colour ? [item.colour] : coloursIn(item.name));

export const MAX_SIZES = 20;
export const MAX_COLOURS = 30;
/** 1 gaz in metre, exactly */
export const GAZ = 0.9144;

// ---------------------------------------------------------------- sizes and colours

/** "XL" and "XXL" are two words; only big and small letters are the same. */
export const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").toLowerCase() === (b ?? "").toLowerCase();
export const holds = (words: readonly string[], word: string) => words.some((item) => same(item, word));
/** The words of both lists, each once, as the first list writes them. */
export const joined = (...lists: readonly (readonly string[])[]) =>
  lists.flat().reduce<string[]>((all, word) => (holds(all, word) ? all : [...all, word]), []);
/** One word a person wrote, without commas; the word that is already there when it is the same. */
export function ownWord(typed: string, known: readonly string[]): string {
  const word = typed.replace(/[,\s]+/g, " ").trim();
  return known.find((item) => same(item, word)) ?? word;
}
export const cellKey = (colour: string | null | undefined, size: string | null | undefined) => `${(colour ?? "").toLowerCase()}|${(size ?? "").toLowerCase()}`;
/** The sizes across and the colours down; one without words has a single row or column. */
export const across = (sizes: readonly string[]): (string | null)[] => (sizes.length === 0 ? [null] : [...sizes]);
/** The rows as the grid shows them: colour by colour, the sizes in their order. */
export function inOrder<T extends Pick<Product, "size" | "colour">>(style: Pick<Style, "sizes" | "colours"> & { rows: readonly T[] }): T[] {
  const place = (words: readonly string[], word: string | null | undefined) => words.findIndex((item) => same(item, word));
  return [...style.rows].sort((a, b) => place(style.colours, a.colour) - place(style.colours, b.colour) || place(style.sizes, a.size) - place(style.sizes, b.size));
}
export const partText = (row: Pick<Product, "size" | "colour">) => [row.colour, row.size].filter((part) => part !== null && part !== undefined).join(" ");

/** "S to XL", "Free size" */
/** What other shops have to show: "Red 25 gaz, Pink 10 gaz"; empty when they have nothing. */
export const awayOf = (style: Pick<Style, "rows">) =>
  style.rows.flatMap((row) => (row.with_others === undefined ? [] : [`${partText(row)} ${amount(row.with_others)} ${row.base_unit}`.trim()])).join(", ");

export const sizesText = (sizes: readonly string[]) => (sizes.length > 1 ? t`${sizes[0]} to ${sizes[sizes.length - 1]}` : (sizes[0] ?? ""));
export const baseUnit = (style: Pick<Style, "rows">) => style.rows[0]?.base_unit ?? "piece";
export const stockOf = (style: Pick<Style, "rows">) => Math.round(style.rows.reduce((sum, row) => sum + row.stock, 0) * 1000) / 1000;

/** "3 colours, S to XL", "3 colours, by gaz", "6 colours, no size" */
export function styleText(style: Style): string {
  const { sizes, colours } = style;
  const colour = colours.length === 0 ? null : `${colours.length} ${colours.length === 1 ? "colour" : "colours"}`;
  const unit = baseUnit(style);
  const size = sizes.length > 0 ? sizesText(sizes) : unit === "piece" ? t("no size") : t`by ${unit}`;
  return colour === null ? size : `${colour}, ${size}`;
}

/** "2 sizes out", "Out", "Low" */
export function styleMark(style: Style): string | null {
  const out = style.rows.filter((row) => row.state === "out").length;
  if (out > 0 && out === style.rows.length) return t("Out");
  if (out > 0) return t`${out} ${style.sizes.length > 0 ? (out === 1 ? "size" : "sizes") : out === 1 ? "colour" : "colours"} out`;
  return style.rows.some((row) => row.state === "low") ? t("Low") : null;
}

/** "3,500, XL 3,800" */
export const priceText = (style: Pick<Style, "retail" | "wholesale" | "size_prices">, which: "retail" | "wholesale") =>
  [amount(style[which]), ...style.size_prices.flatMap((row) => (row[which] === null ? [] : [`${row.size} ${amount(row[which])}`]))].join(", ");

/** "500", or "500 to 550" when the sizes and colours did not cost the same. holds: base units in the unit that is shown */
export function costText(style: Pick<Style, "rows">, holds = 1): string {
  const known = style.rows.flatMap((row) => (row.costs ?? [row.cost]).flatMap((cost) => (cost === undefined || cost === null ? [] : [Math.round(cost * holds * 100) / 100])));
  const [low, high] = [Math.min(...known), Math.max(...known)];
  return known.length === 0 ? "—" : low === high ? amount(low) : t`${amount(low)} to ${amount(high)}`;
}

// ---------------------------------------------------------------- cloth by the gaz or metre

export const isGaz = (unit: string) => /^(gaz|gazz|gaj|guz|yard|yd)$/i.test(unit.trim());
export const isMetre = (unit: string) => /^(metre|meter|mtr)$/i.test(unit.trim());
export const isThaan = (unit: string) => /^(thaan|than)$/i.test(unit.trim());
/** The other length as a unit of cloth sold in base; null for a unit without one. */
export function otherLength(base: string): Unit | null {
  if (isGaz(base)) return { name: "metre", contains: Math.round(1e6 / GAZ) / 1e6 };
  if (isMetre(base)) return { name: "gaz", contains: GAZ };
  return null;
}

// ---------------------------------------------------------------- the form

export type StyleDraft = {
  kind: "size" | "length" | "none";
  name: string;
  category: string;
  retail: string;
  wholesale: string;
  cost: string;
  colours: string[];
  sizes: string[];
  /** what was typed for a size and colour, by cellKey */
  cells: Record<string, string>;
  prices: { size: string; retail: string; wholesale: string }[];
  /** the unit of cloth */
  unit: string;
  both: boolean;
  thaan: string;
  /** units of an old product that this form does not show */
  units: Unit[];
  low: number | null;
  about?: string;
};

const shown = (value: number | null) => (value === null ? "" : amount(value));

export function draftOf(style: Style | null): StyleDraft {
  const first = style?.rows[0];
  const unit = first?.base_unit ?? "gaz";
  const other = otherLength(unit)?.name;
  const units = first?.units ?? [];
  const thaan = units.find((item) => isThaan(item.name));
  return {
    kind: style === null || style.sizes.length > 0 ? "size" : unit === "piece" ? "none" : "length",
    name: style?.name ?? "",
    category: style?.category ?? "",
    retail: shown(style?.retail ?? null),
    wholesale: shown(style?.wholesale ?? null),
    cost: "",
    colours: style?.colours ?? [],
    sizes: style?.sizes ?? [],
    cells: {},
    prices: (style?.size_prices ?? []).map((row) => ({ size: row.size, retail: shown(row.retail), wholesale: shown(row.wholesale) })),
    unit,
    both: style === null || units.some((item) => item.name === other),
    thaan: thaan === undefined ? "" : amount(thaan.contains),
    units: units.filter((item) => item.name !== other && item !== thaan),
    low: first?.low_stock_at ?? null,
    about: style?.description ?? "",
  };
}

/** The number a person typed, or a sentence. */
function numbersOf<K extends string>(fields: Record<K, [label: string, text: string]>): { read: Record<K, number | null> } | { mistake: string } {
  const read = {} as Record<K, number | null>;
  for (const key of Object.keys(fields) as K[]) {
    const [label, text] = fields[key];
    const value = typedNumber(text);
    if (Number.isNaN(value)) return { mistake: t`${label}: write only a number.` };
    read[key] = value;
  }
  return { read };
}

/** What the form says, ready to send, or a sentence about the first mistake. */
export function readStyleForm(draft: StyleDraft, base: string | null = null): { form: StyleForm; opening: StyleOpening | null } | { mistake: string } {
  const name = draft.name.trim();
  const length = draft.kind === "length";
  const unit = base ?? (length ? draft.unit.trim() : "piece");
  const sizes = draft.kind === "size" ? draft.sizes : [];
  if (name === "") return { mistake: t("Write the name of the product.") };
  if (unit === "") return { mistake: t("Choose the unit.") };
  if (draft.kind === "size" && sizes.length === 0) return { mistake: t("Choose the sizes.") };
  // cloth without colours is an ordinary product, so only an old one needs its colours
  if (sizes.length === 0 && draft.colours.length === 0 && (!length || base !== null)) return { mistake: t("Choose the colours.") };
  const main = numbersOf({ retail: [t("Retail rate"), draft.retail], wholesale: [t("Wholesale rate"), draft.wholesale], cost: [t("Purchase rate"), draft.cost], thaan: [t("Thaan"), length ? draft.thaan : ""] });
  if ("mistake" in main) return main;
  const { retail, wholesale, cost, thaan } = main.read;
  const size_prices: SizePrice[] = [];
  for (const row of draft.prices) {
    if (!holds(sizes, row.size)) continue;
    const own = numbersOf({ retail: [t`Price of ${row.size}`, row.retail], wholesale: [t`Price of ${row.size}`, row.wholesale] });
    if ("mistake" in own) return own;
    if (own.read.retail !== null || own.read.wholesale !== null) size_prices.push({ size: row.size, ...own.read });
  }
  const cells: StyleOpening["cells"] = [];
  for (const colour of across(draft.colours)) {
    for (const size of across(sizes)) {
      const qty = typedNumber(draft.cells[cellKey(colour, size)] ?? "");
      if (Number.isNaN(qty)) return { mistake: t`Stock of ${partText({ colour, size })}: write only a number.` };
      if (qty !== null && qty > 0) cells.push({ size, colour, qty });
    }
  }
  if (cost !== null && cells.length === 0) return { mistake: t("Write how many you have, or leave purchase rate empty.") };
  const other = length && draft.both ? otherLength(unit) : null;
  return {
    form: {
      name,
      category: draft.category.trim() || null,
      base_unit: unit,
      units: [...(other === null ? [] : [other]), ...(thaan === null || thaan === 0 ? [] : [{ name: "thaan", contains: thaan }]), ...draft.units],
      sizes,
      colours: draft.colours,
      retail,
      wholesale,
      size_prices,
      low_stock_at: draft.low,
      description: draft.about?.trim() || null,
    },
    opening: cells.length === 0 ? null : { cells, unit, cost },
  };
}

/** The amounts of a grid for the rows that are there; empty ones are left out. */
export function readCells(style: Style, cells: Readonly<Record<string, string>>, zero = false): { items: Cells } | { mistake: string } {
  const items: Cells = [];
  for (const row of style.rows) {
    const qty = typedNumber(cells[cellKey(row.colour, row.size)] ?? "");
    if (Number.isNaN(qty)) return { mistake: t`${partText(row)}: write only a number.` };
    if (qty !== null && (zero || qty > 0)) items.push({ product_id: row.id, amount: qty });
  }
  return { items };
}
