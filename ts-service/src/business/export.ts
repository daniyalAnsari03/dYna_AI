import { drawXlsx } from "../files/xlsx/draw.js";
import { readSheet, type ColumnType, type SheetInput } from "../files/xlsx/model.js";
import type { Product, Shop } from "./store.js";

/** All products as an Excel file, with the columns that the import knows. */
export async function exportProducts(shop: Shop, products: readonly Product[], day: string): Promise<Buffer> {
  // a role that may not see purchase prices has no such field, so it has no such column
  const costs = products.some((product) => product.cost !== undefined);
  // a shop with sizes and colours gets them in columns of their own, as the import reads them
  const sizes = shop.sections.includes("variants") && products.some((product) => product.style_id !== undefined);
  type Line = [heading: string, type: ColumnType, value: (product: Product) => string | number | null];
  const lines: Line[] = [
    ["Product", "text", (p) => (sizes ? (p.style ?? p.name) : p.name)],
    ...(sizes ? [["Colour", "text", (p) => p.colour ?? null] satisfies Line, ["Size", "text", (p) => p.size ?? null] satisfies Line] : []),
    ["Category", "text", (p) => p.category],
    ["Unit", "text", (p) => p.base_unit],
    ["In stock", "number", (p) => p.stock],
    ...(costs ? [["Purchase rate", "money", (p) => p.cost ?? null] satisfies Line] : []),
    ["Retail rate", "money", (p) => p.retail],
    ["Wholesale rate", "money", (p) => p.wholesale],
    ["Low stock at", "number", (p) => p.low_stock_at],
  ];
  const input: SheetInput = {
    name: "Products", title: shop.name, columns: lines.map(([heading]) => heading), types: lines.map(([, type]) => type),
    rows: products.map((product) => lines.map(([, , value]) => value(product))),
  };
  const book = { filename: "products", sheets: [input], title: shop.name, subtitle: `Products and stock on ${day}. Prices in ${shop.currency}.` };
  return drawXlsx([{ name: "Products", sheet: readSheet(input, book, 0) }], { layout: "minimal_list", color: "navy" });
}
