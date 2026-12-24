import { drawXlsx } from "../files/xlsx/draw.js";
import { readSheet, type ColumnType, type SheetInput } from "../files/xlsx/model.js";
import type { Product, Shop } from "./store.js";

/** All products as an Excel file, with the columns that the import knows. */
export async function exportProducts(shop: Shop, products: readonly Product[], day: string): Promise<Buffer> {
  // a role that may not see purchase prices has no such field, so it has no such column
  const costs = products.some((product) => product.cost !== undefined);
  type Line = [heading: string, type: ColumnType, value: (product: Product) => string | number | null];
  const lines: Line[] = [
    ["Product", "text", (p) => p.name],
    ["Category", "text", (p) => p.category],
    ["Unit", "text", (p) => p.base_unit],
    ["In stock", "number", (p) => p.stock],
    ...(costs ? [["Buy price", "money", (p) => p.cost ?? null] satisfies Line] : []),
    ["Retail price", "money", (p) => p.retail],
    ["Wholesale price", "money", (p) => p.wholesale],
    ["Low stock at", "number", (p) => p.low_stock_at],
  ];
  const input: SheetInput = {
    name: "Products", title: shop.name, columns: lines.map(([heading]) => heading), types: lines.map(([, type]) => type),
    rows: products.map((product) => lines.map(([, , value]) => value(product))),
  };
  const book = { filename: "products", sheets: [input], title: shop.name, subtitle: `Products and stock on ${day}. Prices in ${shop.currency}.` };
  return drawXlsx([{ name: "Products", sheet: readSheet(input, book, 0) }], { layout: "minimal_list", color: "navy" });
}
