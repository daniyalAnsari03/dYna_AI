import { z } from "zod";
import { MAX_MONEY, MAX_QTY } from "./rules/money.js";

/** Input of the cards. The tools add their descriptions, the screens use them as they are. */

export const Id = z.string().uuid();
export const Money = z.number().min(0).max(MAX_MONEY);
export const Qty = z.number().positive().max(MAX_QTY);
export const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const REASONS = ["received", "found", "damaged", "lost", "own_use", "expired"] as const;
export type Reason = (typeof REASONS)[number];

export type ProductInput = {
  product_id: string | null;
  name: string;
  category: string | null;
  base_unit: string;
  units: { name: string; contains: number }[] | null;
  nicknames: string[] | null;
  low_stock_at: number | null;
  opening: { qty: number; unit: string; cost: number | null } | null;
  retail: number | null;
  wholesale: number | null;
};
export type PricesInput = {
  items: { product_id: string; retail: number | null; wholesale: number | null }[];
  by_percent: { percent: number; which: "retail" | "wholesale" | "both" } | null;
};
export type AdjustInput = {
  product_id: string; change: number; unit: string; reason: Reason; cost: number | null; note: string | null;
};
export type CountInput = { items: { product_id: string; counted: number; unit: string }[] };
export type ArchiveInput = { product_id: string };
export type ImportInput = {
  file_id: string;
  columns: {
    name: string; category: string | null; unit: string | null; qty: string | null;
    cost: string | null; retail: string | null; wholesale: string | null;
  };
};
export type Inputs = {
  product: ProductInput; prices: PricesInput; adjust: AdjustInput;
  count: CountInput; archive: ArchiveInput; import: ImportInput;
};
