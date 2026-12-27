import { z } from "zod";
import { Day, Id, Money, Qty } from "../inputs.js";
import type { Role } from "../rules/roles.js";

/** Fields that several tools share, always with the same words. */

export const ALL: readonly Role[] = ["owner", "manager", "accounts", "salesman"];
export const HEADS: readonly Role[] = ["owner", "manager"];
export const BOOKS: readonly Role[] = ["owner", "manager", "accounts"];
export const SELLERS: readonly Role[] = ["owner", "manager", "salesman"];

export const productId = Id.describe("The product_id of an answer of find_product or list_products in this chat. Never invent one.");
export const personId = Id.describe("The person_id of an answer of find_person in this chat. Never invent one.");
export const unit = z.string().min(1).max(30).describe("A unit of this product as find_product names it, for example piece, dozen or carton.");
export const qty = Qty.describe("How many of the unit named beside it. Never convert to another unit yourself; the app does that.");
export const note = z.string().max(300).nullable().describe("Only what the person asked to note down; null when nothing was.");
export const method = z.enum(["cash", "bank", "easypaisa", "jazzcash", "cheque"]);

export const range = {
  from: Day.describe("First day, YYYY-MM-DD, worked out from today's date in the facts."),
  to: Day.describe("Last day, YYYY-MM-DD, included. For one day the same as from."),
};
/** Beside a price: what it was said for, when that is not the unit of the quantity. The app divides. */
export const per = (of: string) => z.string().min(1).max(30).nullable().describe(`What ${of} is for when it is not one of the unit beside the quantity: the name of another unit of the product, for "2 cartons at 480 a piece" piece; or total, when the amount is for the whole line, for "20 kg for 9500". null when it is for one of the unit beside it. Send the amount as it was said and never divide it yourself.`);
export const page = {
  limit: z.number().int().min(1).max(100).describe("How many rows, 1 to 100. Take 50 unless the person wants fewer."),
  offset: z.number().int().min(0).describe("Rows to skip; 0 for the first page. Only raise it when complete was false and more rows are wanted."),
};
export const money = (what: string) => Money.describe(what);
export const maybeMoney = (what: string) => Money.nullable().describe(what);
