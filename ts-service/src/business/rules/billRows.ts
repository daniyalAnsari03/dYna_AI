/** Lines of a bill. A set is one line with its price, its products stand smaller below it. */
export type InSet = { id: string; no: number; name: string; qty: number; price: number };

/** Marks a line that belongs to the set above it. */
export const PART = "· ";

export function billRows<T extends { name: string; set?: InSet }, R>(items: readonly T[], plain: (item: T) => R[], head: (set: InSet) => R[], part: (item: T, name: string) => R[]): R[][] {
  return items.flatMap((item, at) => {
    if (item.set === undefined) return [plain(item)];
    const first = items[at - 1]?.set?.no !== item.set.no;
    return [...(first ? [head(item.set)] : []), part(item, `${PART}${item.name}`)];
  });
}
