/** Sizes and colours of one product (plan, "Clothing in detail"). */

/** The lists that are ready to tap; a person can always write another word. */
export const SIZE_SETS: readonly { name: string; sizes: readonly string[] }[] = [
  { name: "S to XXL", sizes: ["S", "M", "L", "XL", "XXL"] },
  { name: "28 to 40", sizes: ["28", "30", "32", "34", "36", "38", "40"] },
  { name: "Kids", sizes: ["2 Y", "4 Y", "6 Y", "8 Y", "10 Y", "12 Y", "14 Y"] },
  { name: "Free size", sizes: ["Free size"] },
];
export const COLOURS = ["Blue", "Black", "Red", "White", "Green", "Pink", "Maroon", "Beige", "Navy", "Mustard", "Grey", "Peach"] as const;

export const MAX_SIZES = 20;
export const MAX_COLOURS = 30;
export const MAX_CELLS = 200;

const LETTERS = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL", "4XL", "5XL"];
const KNOWN_SIZES = [...LETTERS, ...SIZE_SETS.flatMap((set) => set.sizes)];
/** Other ways to write exactly the same size. */
const SAME_SIZE: Record<string, string> = {
  small: "S", medium: "M", large: "L", "extra large": "XL", "x-large": "XL", "2xl": "XXL", "3xl": "XXXL", xxxxl: "4XL", free: "Free size", "one size": "Free size",
};
const SAME_COLOUR: Record<string, string> = { gray: "Grey" };

/** A comma parts the name of a product from its colour and size, so no word may hold one. */
const squash = (word: string) => word.replace(/[,\p{Cc}\p{Zl}\p{Zp}\s]+/gu, " ").trim();
const exact = (word: string, words: readonly string[]) => words.find((other) => other.toLowerCase() === word.toLowerCase());

/** One spelling for a size. "XL" and "XXL" are never the same. used: words of this shop. */
export function tidySize(word: string, used: readonly string[] = []): string {
  const size = squash(word);
  return exact(size, used) ?? SAME_SIZE[size.toLowerCase()] ?? exact(size, KNOWN_SIZES) ?? size;
}
/** Known sizes from small to large; a file or a sentence can name them in any order. Other words stay behind, as they came. */
export function sizeOrder(sizes: readonly string[]): string[] {
  const at = (size: string) => {
    const known = KNOWN_SIZES.indexOf(size);
    return known >= 0 ? known : KNOWN_SIZES.length;
  };
  if (sizes.length > 0 && sizes.every((size) => /^\d+(\.\d+)?$/.test(size))) return [...sizes].sort((a, b) => Number(a) - Number(b));
  return [...sizes].sort((a, b) => at(a) - at(b));
}
/** "blue" is the "Blue" that is there; a new colour keeps its words with a big first letter. */
export function tidyColour(word: string, used: readonly string[] = []): string {
  const colour = squash(word);
  return exact(colour, used) ?? SAME_COLOUR[colour.toLowerCase()] ?? exact(colour, COLOURS) ?? colour.charAt(0).toUpperCase() + colour.slice(1);
}

export const sameWord = (a: string | null, b: string | null): boolean => (a ?? "").toLowerCase() === (b ?? "").toLowerCase();
export const unique = (words: readonly string[]): string[] => [...new Map(words.filter((word) => word !== "").map((word) => [word.toLowerCase(), word])).values()];

/** "Lawn Suit, Blue, M" */
export const partText = ({ colour, size }: { colour: string | null; size: string | null }): string => [colour, size].filter((part) => part !== null).join(", ");
export const variantName = (name: string, part: { colour: string | null; size: string | null }): string => [name, partText(part)].filter((word) => word !== "").join(", ");

/** "Lawn Suit: Blue M, Blue L", and only their number when there are many. */
export function manyName(items: readonly { style?: string; name: string; size?: string | null; colour?: string | null }[]): string {
  const [first] = items;
  if (first === undefined || items.length === 1) return first?.name ?? "";
  if (items.length > 6) return `${first.style ?? first.name} (${items.length} sizes and colours)`;
  return `${first.style ?? first.name}: ${items.map((item) => partText({ colour: item.colour ?? null, size: item.size ?? null }).replace(", ", " ")).join(", ")}`;
}
/** The goods of a card in the words of the shop: one product in 6 colours is one product. "Dohra Satan in 6 colours", "3 products" */
export function goodsText(items: readonly { style_id?: string; style?: string; name: string; size?: string | null; colour?: string | null }[]): string {
  const products = new Set(items.map((item, at) => item.style_id ?? at)).size;
  const [first] = items;
  if (first === undefined || items.length === 1) return first?.name ?? "";
  if (products > 1) return `${products} products`;
  const many = (of: "size" | "colour") => new Set(items.map((item) => item[of] ?? "")).size;
  const [sizes, colours] = [many("size"), many("colour")];
  return `${first.style ?? first.name} in ${items.length} ${sizes === 1 ? "colours" : colours === 1 ? "sizes" : "sizes and colours"}`;
}
/** "Blue XL, Black S and 3 more" */
export function partsText(parts: readonly { colour: string | null; size: string | null }[]): string {
  const words = parts.map((part) => partText(part).replace(", ", " "));
  return words.length <= 3 ? words.join(", ") : `${words.slice(0, 2).join(", ")} and ${words.length - 2} more`;
}
/** The rows of one style that write the same stand together. */
export function bySize<T extends { style_id?: string }>(items: readonly T[], same: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  items.forEach((item, at) => {
    const key = item.style_id === undefined ? String(at) : `${item.style_id} ${same(item)}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  });
  return [...groups.values()];
}

/** One warning for each product; several sizes or colours of one product share theirs. */
export function warnTogether<T extends { style_id?: string; style?: string; size?: string | null; colour?: string | null }>(
  found: readonly T[], one: (item: T) => string, many: (name: string, parts: string) => string,
): string[] {
  const groups = new Map<string | T, T[]>();
  for (const item of found) {
    const key = item.style_id ?? item;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.values()].map((items) => items.length === 1 ? one(items[0]!)
    : many(items[0]!.style!, items.map((item) => [item.colour ?? null, item.size ?? null].filter((part) => part !== null).join(" ")).join(", ")));
}

/** 1 gaz in metre, exactly. */
export const GAZ = 0.9144;
