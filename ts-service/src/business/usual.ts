import type { z } from "zod";

/** Fields that take the custom of the shop when nobody said anything; the card shows it, and nobody is asked. */
const known = new WeakMap<object, string>();
export function usual<T extends z.ZodType>(field: T, value: string): T {
  known.set(field, value);
  return field;
}
export const usualOf = (field: unknown): string | null => (typeof field === "object" && field !== null ? known.get(field) ?? null : null);
