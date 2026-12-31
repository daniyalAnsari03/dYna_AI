import { t } from "./businessWords";
import { tsRequest } from "./api";
import { across, baseUnit, draftOf, editStyle, holds, isStyle, joined, readStyle, readStyleForm, same, type Goods, type Style } from "./businessStyles";
import { noRate, rateFor } from "./businessRates";
import { amount, send, typedNumber, unitsOf, type Product, type Saved } from "./businessWork";

/** Sets: several products with one price. A set has no stock of its own. */

type Which = "retail" | "wholesale";
export type SetItem = {
  style_id: string | null;
  product_id: string | null;
  name: string;
  size: string | null;
  /** null: chosen while selling */
  colour: string | null;
  qty: number;
  unit: string;
  any: boolean;
  /** the product is no longer in the shop */
  gone: boolean;
  /** an ordinary product as it is now */
  product: Product | null;
};
export type GoodsSet = {
  id: string;
  name: string;
  rev: number;
  retail: number | null;
  wholesale: number | null;
  /** "S, M, L, XL, 1 of each, any colour" */
  text: string;
  /** null when not everything in it is counted in pieces */
  pieces: number | null;
  can: { colour: string | null; count: number; products: string[] }[];
  singly: Record<Which, number | null>;
  items: SetItem[];
};
export type SetForm = {
  name: string;
  retail: number | null;
  wholesale: number | null;
  items: { style_id: string | null; product_id: string | null; size: string | null; colour: string | null; qty: number; unit: string }[];
};

export const listSets = async () => (await tsRequest<{ rows: GoodsSet[] }>("/business/sets")).rows;
export const addSet = (requestId: string, form: SetForm) => send<Saved>("/business/sets", "POST", { request_id: requestId, ...form });
export const editSet = (requestId: string, { id, rev }: GoodsSet, form: SetForm) => send<Saved>(`/business/sets/${id}`, "PUT", { request_id: requestId, rev, ...form });
export const archiveSet = (requestId: string, id: string) => send<Saved>(`/business/sets/${id}/archive`, "POST", { request_id: requestId });

/** The colours of a set, each once: what it holds, and what a buyer can choose. */
export const setColours = ({ items, can }: Pick<GoodsSet, "items" | "can">): string[] => joined([...items, ...can].flatMap(({ colour }) => colour ?? []));

/** "Black 1, Blue 0" or "3" */
export const canText = (can: readonly { colour: string | null; count: number }[]) =>
  can.length === 0 ? "0" : can.map(({ colour, count }) => (colour === null ? amount(count) : `${colour} ${amount(count)}`)).join(", ");

// ---------------------------------------------------------------- on a bill

/** colour: null until one is picked; a set with one colour has nothing to pick */
export type SetPick = { set: GoodsSet; colour: string | null; qty: string; /** the price of an accepted offer */ agreed?: number };
export type SetSold = { set_id: string; colour: string | null; qty: number; price: null };

export const pickOf = (set: GoodsSet): SetPick => ({ set, colour: set.can.length === 1 ? set.can[0]!.colour : null, qty: "1" });
export const setRate = ({ set, agreed }: SetPick, kind: Which): number | null => agreed ?? rateFor(set, kind)?.rate ?? null;
export const canOf = ({ set, colour }: SetPick) => set.can.find((row) => row.colour === colour);

export function readSets(picks: readonly SetPick[], kind: Which): { sets: SetSold[] } | { mistake: string } {
  const sets: SetSold[] = [];
  for (const pick of picks) {
    const { set, colour } = pick;
    if (canOf(pick) === undefined) return { mistake: set.can.length === 0 ? t`A product of ${set.name} is not there any more. Change the set first.` : t`${set.name}: choose the colour.` };
    const qty = typedNumber(pick.qty);
    if (qty === null || !(qty > 0) || !Number.isInteger(qty)) return { mistake: t`${set.name}: write how many full sets.` };
    if (setRate(pick, kind) === null) return { mistake: noRate(set.name, "set") };
    sets.push({ set_id: set.id, colour, qty, price: null });
  }
  return { sets };
}
/** null while something is missing */
export function setsTotal(picks: readonly SetPick[], kind: Which): number | null {
  const read = readSets(picks, kind);
  return "mistake" in read ? null : Math.round(read.sets.reduce((sum, row, at) => sum + row.qty * setRate(picks[at]!, kind)!, 0) * 100) / 100;
}

// ---------------------------------------------------------------- the form

/** One product of the set. sizes: words written by the person that the product does not have yet. */
export type SetBlock = { goods: Goods; colour: string; sizes: string[]; qty: Record<string, string>; unit: string };

export const blockOf = (goods: Goods): SetBlock => ({ goods, colour: "", sizes: [], qty: {}, unit: isStyle(goods) ? baseUnit(goods) : goods.base_unit });
export const blockSizes = ({ goods, sizes }: Pick<SetBlock, "goods" | "sizes">): (string | null)[] => (isStyle(goods) ? across(joined(goods.sizes, sizes)) : [null]);
export const blockUnits = ({ goods }: Pick<SetBlock, "goods">) => (isStyle(goods) ? unitsOf(goods.rows[0] ?? { base_unit: "piece", units: [] }) : unitsOf(goods));

/** The blocks of a set that is there; one block for all sizes of a product in one colour. */
export async function blocksOf(set: GoodsSet): Promise<SetBlock[]> {
  const styles = new Map((await Promise.all([...new Set(set.items.flatMap((item) => (item.style_id === null || item.gone ? [] : [item.style_id])))].map(readStyle))).map((style) => [style.id, style]));
  const blocks: SetBlock[] = [];
  for (const item of set.items) {
    const goods = item.style_id === null ? item.product : styles.get(item.style_id);
    if (goods === null || goods === undefined) continue;
    const colour = item.colour ?? "";
    let block = blocks.find((row) => row.goods.id === goods.id && same(row.colour, colour) && row.unit === item.unit);
    if (block === undefined) blocks.push((block = { ...blockOf(goods), colour, unit: item.unit }));
    block.qty[item.size ?? ""] = String(item.qty);
  }
  return blocks;
}

type Read = SetForm["items"][number] & { goods: Goods; row: Product | null };
const notANumber = () => t("write how many, as a number.");
function readBlocks(blocks: readonly SetBlock[]): { items: Read[] } | { mistake: string } {
  const items: Read[] = [];
  for (const block of blocks) {
    const { goods, unit } = block;
    const colour = block.colour === "" ? null : block.colour;
    const before = items.length;
    for (const size of blockSizes(block)) {
      const qty = typedNumber(block.qty[size ?? ""] ?? "");
      if (qty === null || qty === 0) continue;
      if (!(qty > 0)) return { mistake: `${goods.name}: ${notANumber()}` };
      const row = isStyle(goods) ? (goods.rows.find((item) => same(item.size, size) && (colour === null || same(item.colour, colour))) ?? null) : goods;
      items.push({ style_id: isStyle(goods) ? goods.id : null, product_id: isStyle(goods) ? null : goods.id, size, colour, qty, unit, goods, row });
    }
    if (items.length === before) return { mistake: t`${goods.name}: write how many are in 1 set.` };
  }
  return { items };
}

export function readSetForm(name: string, retail: string, wholesale: string, blocks: readonly SetBlock[]): { form: SetForm } | { mistake: string } {
  if (name.trim() === "") return { mistake: t("Write the name of the set.") };
  if (blocks.length === 0) return { mistake: t("Add what is in the set.") };
  const read = readBlocks(blocks);
  if ("mistake" in read) return read;
  const [one, more] = [typedNumber(retail), typedNumber(wholesale)];
  if (Number.isNaN(one) || Number.isNaN(more)) return { mistake: t("Price: write only a number.") };
  if (one === null && more === null) return { mistake: t("Write the price for 1 set.") };
  return { form: { name: name.trim(), retail: one, wholesale: more, items: read.items.map(({ style_id, product_id, size, colour, qty, unit }) => ({ style_id, product_id, size, colour, qty, unit })) } };
}

/** What the goods cost one by one, and how many sets the stock is enough for, while the form is filled. */
export function setFacts(blocks: readonly SetBlock[]): { pieces: number | null; singly: number | null; can: { colour: string | null; count: number }[] } {
  const read = readBlocks(blocks);
  if ("mistake" in read || read.items.length === 0) return { pieces: null, singly: null, can: [] };
  const { items } = read;
  const open = items.filter((item) => isStyle(item.goods) && item.goods.colours.length > 0 && item.colour === null);
  const colours: (string | null)[] =
    open.length === 0 ? [null] : (open[0]!.goods as Style).colours.filter((colour) => open.every((item) => holds((item.goods as Style).colours, colour)));
  const rowOf = (item: Read, colour: string | null): Product | null =>
    isStyle(item.goods) ? (item.goods.rows.find((row) => same(row.size, item.size) && same(row.colour, item.colour ?? colour)) ?? null) : item.goods;
  const contains = (item: Read, row: Product) => unitsOf(row).find((unit) => unit.name === item.unit)?.contains ?? 1;
  const can = colours.map((colour) => {
    const need = new Map<string, { stock: number; base: number }>();
    for (const item of items) {
      const row = rowOf(item, colour);
      if (row === null) return { colour, count: 0 };
      const before = need.get(row.id)?.base ?? 0;
      need.set(row.id, { stock: row.stock, base: before + item.qty * contains(item, row) });
    }
    return { colour, count: Math.max(0, Math.min(...[...need.values()].map(({ stock, base }) => Math.floor(stock / base + 1e-9)))) };
  });
  let singly: number | null = 0;
  for (const item of items) {
    const row = rowOf(item, colours[0] ?? null);
    const price = row === null ? null : (row.retail ?? row.wholesale);
    singly = row === null || price === null || singly === null ? null : Math.round((singly + item.qty * price * contains(item, row)) * 100) / 100;
  }
  return { pieces: items.every((item) => item.unit === "piece") ? items.reduce((sum, item) => sum + item.qty, 0) : null, singly, can };
}

/** Words of a block that its product does not have. */
export function newWords({ goods, colour, sizes, qty }: SetBlock): { sizes: string[]; colours: string[] } {
  if (!isStyle(goods)) return { sizes: [], colours: [] };
  return {
    sizes: sizes.filter((size) => !holds(goods.sizes, size) && (typedNumber(qty[size] ?? "") ?? 0) > 0),
    colours: colour === "" || holds(goods.colours, colour) ? [] : [colour],
  };
}
/** A size or colour that is new in the set is new in the product too, with nothing in stock. */
export async function addWords(blocks: readonly SetBlock[]): Promise<Map<string, Style>> {
  const wanted = new Map<string, { style: Style; sizes: string[]; colours: string[] }>();
  for (const block of blocks) {
    const { sizes, colours } = newWords(block);
    if (!isStyle(block.goods) || sizes.length + colours.length === 0) continue;
    const before = wanted.get(block.goods.id);
    wanted.set(block.goods.id, { style: block.goods, sizes: joined(before?.sizes ?? [], sizes), colours: joined(before?.colours ?? [], colours) });
  }
  const changed = new Map<string, Style>();
  for (const [id, { style, sizes, colours }] of wanted) {
    const draft = draftOf(style);
    const read = readStyleForm({ ...draft, sizes: joined(draft.sizes, sizes), colours: joined(draft.colours, colours) }, baseUnit(style));
    if ("mistake" in read) throw new Error(read.mistake);
    await editStyle(crypto.randomUUID(), style, read.form);
    changed.set(id, await readStyle(id));
  }
  return changed;
}
