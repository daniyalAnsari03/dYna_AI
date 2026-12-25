import { GAZ } from "./variants.js";

/** Units of a product: stock and prices are always kept per base unit. */

export type Unit = { name: string; contains: number };
export type Units = { base_unit: string; units: readonly Unit[] };

/** Other spellings of the same unit. Never a different unit. */
const SPELLINGS: Record<string, string> = {
  pc: "piece", pcs: "piece", pce: "piece", nos: "piece", no: "piece",
  dz: "dozen", doz: "dozen",
  ctn: "carton", cartoon: "carton",
  pkt: "packet", pack: "packet",
  kgs: "kg", kilo: "kg", kilogram: "kg",
  gm: "g", gram: "g", gms: "g",
  l: "litre", ltr: "litre", lt: "litre", liter: "litre",
  btl: "bottle",
  yard: "gaz", yd: "gaz", gazz: "gaz", gaj: "gaz", guz: "gaz",
  meter: "metre", mtr: "metre",
  than: "thaan",
};

/** Sizes that are the same in every shop. */
const FIXED: Record<string, Record<string, number>> = {
  piece: { dozen: 12 },
  kg: { g: 0.001 },
  g: { kg: 1000 },
  litre: { ml: 0.001 },
  ml: { litre: 1000 },
  gaz: { metre: Math.round(1e6 / GAZ) / 1e6 },
  metre: { gaz: GAZ },
};
/** Cloth that is kept in gaz can be sold in metre and the other way round, also when nobody wrote that down. */
export function lengthUnit(product: Units): Unit | null {
  const [other] = { gaz: ["metre"], metre: ["gaz"] }[unitKey(product.base_unit)] ?? [];
  return other === undefined || product.units.some((unit) => unitKey(unit.name) === other) ? null : { name: other, contains: FIXED[unitKey(product.base_unit)]![other]! };
}

export function unitKey(name: string): string {
  const word = name.trim().toLowerCase().replace(/[.\s]+/g, " ").trim();
  if (SPELLINGS[word] !== undefined) return SPELLINGS[word];
  const single = /(?:x|ch|sh|ss)es$/.test(word) ? word.slice(0, -2) : /[^s]s$/.test(word) ? word.slice(0, -1) : word;
  return SPELLINGS[single] ?? single;
}

/** The unit of this product with that name, or null. */
export function findUnit(product: Units, name: string): Unit | null {
  const key = unitKey(name);
  if (key === unitKey(product.base_unit)) return { name: product.base_unit, contains: 1 };
  const own = product.units.find((unit) => unitKey(unit.name) === key);
  if (own !== undefined) return own;
  const fixed = FIXED[unitKey(product.base_unit)]?.[key];
  return fixed === undefined ? null : { name: key, contains: fixed };
}

export const unitNames = (product: Units): string[] => [product.base_unit, ...product.units.map((unit) => unit.name)];
