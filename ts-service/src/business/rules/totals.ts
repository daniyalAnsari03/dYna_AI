import { roundQty } from "./money.js";

type Any = Record<string, unknown>;
/** Money of people in a list; bills and payments bring their own sums, which leave out what was cancelled. */
const MONEY = ["monthly_salary", "open_advances"];

/**
 * A whole list of goods or people gets its sums from the app, each with its unit, so that the model never adds up and
 * "kul kitna hai" has its answer. A cut list and the candidates of a search get none: their sum would mean nothing.
 */
export function withTotals(data: Any): Any {
  const rows = data.rows;
  if (!Array.isArray(rows) || rows.length < 2 || data.complete === false || rows.some((row) => typeof row !== "object" || row === null || "match" in row)) return data;
  const sums: Record<string, number> = {};
  const add = (label: string, value: unknown) => { if (typeof value === "number") sums[label] = roundQty((sums[label] ?? 0) + value); };
  for (const row of rows as Any[]) {
    if (typeof row.base_unit === "string") add(`sum_in_stock_${row.base_unit}`, row.in_stock_all_together ?? row.in_stock);
    for (const label of MONEY) add(`sum_${label}`, row[label]);
  }
  return { ...data, ...sums };
}
