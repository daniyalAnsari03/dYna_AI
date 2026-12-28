import { money, priceRange, qty, roundMoney, roundQty } from "./rules/money.js";
import { shortDay } from "./rules/dates.js";
import type { Customer, Order, Product, Sale, Style } from "./store.js";
import { freeOf, heldText, sizesText, stockName, thaanUnit, which, type StockParts } from "./thaanWork.js";
import { balanceText, coloursOf, DETAILS, orderState, partsTable, saleState, type View } from "./views.js";

/** The complete detail of one product, customer, sale or order, as the page shows it. What this role may not see never comes from the database. */

type Line = readonly [string, string | null | undefined | false];


const detailsTable = (title: string, lines: readonly Line[]): View => {
  const rows = lines.flatMap(([label, value]) => (typeof value === "string" && value !== "" ? [[label, value]] : []));
  return { type: "table", title: `${title}${DETAILS}`, note: null, columns: [{ label: "Detail", number: false }, { label: "Value", number: false }], rows, marks: rows.map(() => null), total: rows.length };
};

const partName = (row: Product) => [row.colour, row.size].filter((word) => word !== null && word !== undefined && word !== "").join(", ");
const differ = (values: readonly (number | null | undefined)[]) => new Set(values.map((value) => value ?? null)).size > 1;

/** The colours of one product on a row each: stock and the rates; narrow, so that a phone shows every column. */
function colourTable(style: Style, parts: StockParts, currency: string): View {
  const { rows } = style;
  const unit = rows[0]?.base_unit ?? "piece";
  const costs = rows.some((row) => row.cost !== undefined);
  const bought = (row: Product) => {
    const known = (parts[row.id]?.groups ?? []).map((group) => group.cost);
    return priceRange(known.length === 0 ? [row.cost] : known, currency);
  };
  const [retail, wholesale] = [differ(rows.map((row) => row.retail)), differ(rows.map((row) => row.wholesale))];
  const columns: { label: string; write: (row: Product) => string }[] = [
    { label: "Stock", write: (row) => `${qty(row.stock)} ${unit}` },
    ...(costs ? [{ label: "Purchase rate", write: bought }] : []),
    ...(retail ? [{ label: "Retail rate", write: (row: Product) => priceRange([row.retail], currency) }] : []),
    ...(wholesale ? [{ label: "Wholesale rate", write: (row: Product) => priceRange([row.wholesale], currency) }] : []),
  ];
  return {
    type: "table", title: style.name, note: `Total stock: ${qty(roundQty(rows.reduce((sum, row) => sum + row.stock, 0)))} ${unit}`,
    columns: [{ label: "Colour", number: false }, ...columns.map(({ label }) => ({ label, number: true }))],
    rows: rows.map((row) => [row.colour ?? "All", ...columns.map(({ write }) => write(row))]), marks: rows.map((row) => (row.state === "ok" ? null : row.state)), total: rows.length,
    ...coloursOf(rows.map((row) => [row.colour])),
  };
}

/** `stock`: the table that shows how much there is, for a product with sizes or without colours. */
export function productDetails(product: Product | Style, parts: StockParts, currency: string, stock: View, places: (id: string) => Record<string, unknown>): View[] {
  const style = "rows" in product ? product : null;
  const rows: Product[] = "rows" in product ? product.rows : [product];
  const first = rows[0];
  if (first === undefined) return [stock];
  const unit = first.base_unit;
  const rate = (kind: "retail" | "wholesale") => {
    const known = rows.filter((row) => row[kind] !== null);
    if (known.length === 0) return "Not written yet";
    const per = (contains: number, name: string) => `1 ${name}: ${priceRange(known.map((row) => roundMoney(row[kind]! * contains)), currency)}`;
    return [per(1, unit), ...first.units.map((one) => per(one.contains, one.name))].join(", ");
  };
  const costs = rows.flatMap((row) => {
    if (row.cost === undefined) return [];
    const known = (parts[row.id]?.groups ?? []).map((group) => group.cost);
    return known.length === 0 ? [row.cost] : known;
  });
  // old and new stock and the thaans, wherever there is more than one plain heap
  const heaps = rows.flatMap((row): Line[] => {
    const groups = parts[row.id]?.groups ?? [];
    if (groups.length < 2 && !groups.some((group) => group.thaans.length > 0)) return [];
    return groups.map((group, at): Line => {
      const loose = roundQty(group.lots.reduce((sum, lot) => sum + lot.loose, 0));
      const text = [
        `${qty(group.qty)} ${unit}`, ...(group.cost === undefined ? [] : [group.cost === null ? "purchase rate not known" : money(group.cost, currency)]),
        ...(group.thaans.length === 0 ? [] : [sizesText(group.thaans.map((thaan) => thaan.gaz), unit)]),
        ...(loose > 0 && thaanUnit(row) !== null ? [`${qty(loose)} ${unit} not divided into thaans`] : []),
      ].join(", ");
      const name = stockName(which(groups, at));
      return [partName(row) === "" ? name : `${partName(row)}: ${name.toLowerCase()}`, text];
    });
  });
  const named = (row: Product, text: string) => (partName(row) === "" ? text : `${partName(row)}: ${text}`);
  const held = rows.flatMap((row) => { const part = parts[row.id]; return part !== undefined && part.held > 0 ? [named(row, heldText(part, unit))] : []; });
  const away = rows.flatMap((row) => ((row.with_others ?? 0) > 0 ? [named(row, `${qty(row.with_others!)} ${unit}`)] : []));
  // the colours that are not free in full, and what is free of all together
  const free = [...(style === null ? [] : rows.flatMap((row) => (freeOf(row, parts[row.id]) === row.stock ? [] : [named(row, `${qty(freeOf(row, parts[row.id]))} ${unit}`)]))),
    `${style === null ? "" : "all together: "}${qty(roundQty(rows.reduce((sum, row) => sum + freeOf(row, parts[row.id]), 0)))} ${unit}`].join("; ");
  const spots = new Map<string, number>();
  for (const row of rows) for (const [place, count] of Object.entries((places(row.id).lies_in ?? {}) as Record<string, number>)) spots.set(place, roundQty((spots.get(place) ?? 0) + count));
  const out = rows.filter((row) => row.state === "out");
  const sized = style !== null && style.sizes.length > 0;
  const byPart = sized && (differ(rows.map((row) => row.retail)) || differ(rows.map((row) => row.wholesale)) || differ(rows.map((row) => row.cost)));
  return [
    style === null || sized ? stock : colourTable(style, parts, currency),
    ...(byPart ? [partsTable([style], 1, currency)] : []),
    detailsTable(product.name, [
      ["Total stock", `${qty(roundQty(rows.reduce((sum, row) => sum + row.stock, 0)))} ${unit}`],
      ["In open orders", held.join("; ")], ["With other shops", away.join("; ")],
      ["Free to sell", (held.length > 0 || away.length > 0) && free],
      ...heaps,
      ["Purchase rate", costs.length > 0 && `${costs.every((cost) => cost === null) ? "Not written yet" : `1 ${unit}: ${priceRange(costs, currency)}`}`],
      ["Retail rate", rate("retail")], ["Wholesale rate", rate("wholesale")],
      ["Unit", unit], ...first.units.map((one): Line => [`1 ${one.name}`, `${qty(one.contains)} ${unit}`]),
      ["Category", product.category], ["Colours", style !== null && style.colours.join(", ")], ["Sizes", style !== null && style.sizes.join(", ")],
      ["Out of stock", out.length > 0 && (style === null ? "Yes" : out.map(partName).join("; "))],
      ["Low stock at", first.low_stock_at !== null && `${qty(first.low_stock_at)} ${unit}`],
      ["Where it is", spots.size > 1 && [...spots].map(([place, count]) => `${place}: ${qty(count)} ${unit}`).join(", ")],
      ["Other names", first.nicknames.join(", ")], ["About it", product.description],
    ]),
  ];
}

export const customerDetails = (person: Customer, currency: string): View => detailsTable(person.name, [
  ["Balance", balanceText(person.balance, currency)], ["Phone", person.phone ?? "Not written"], ["Area", person.area ?? "Not written"],
  ["Credit limit", person.credit_limit === null ? "No limit" : money(person.credit_limit, currency)], ["Special prices", person.rate_list?.name],
]);

export function saleDetails(sale: Sale, currency: string): View {
  const back = sale.kind === "return";
  const item = (id: string) => sale.items.find((one) => one.id === id);
  const sold = sale.cancelled ? [] : (sale.stock?.lines ?? []).filter((line) => line.qty > 0);
  return detailsTable(`${back ? "Return" : "Sale"} ${sale.no}`, [
    ["State", back ? "Return" : saleState(sale, currency)], ["Day", shortDay(sale.day)], ["Customer", sale.person?.name ?? "Without a name"], ["Phone", sale.person?.phone], ["Area", sale.person?.area],
    ["From sale", back && String(sale.of_sale)], ["Exchange for sale", sale.exchange_of !== undefined && String(sale.exchange_of)],
    ["Before discount", sale.bill_discount > 0 && money(sale.subtotal, currency)], ["Discount", sale.bill_discount > 0 && money(sale.bill_discount, currency)],
    ...sale.items.flatMap((one): Line[] => (one.discount > 0 && one.set === undefined ? [[`Discount on ${one.name}`, money(one.discount, currency)]] : [])),
    ["Total", money(sale.total, currency)], ["GST in it", sale.tax_rate !== null && `${money(sale.tax, currency)} (${qty(sale.tax_rate)}%)`],
    ...sale.payments.map((one): Line => [`Paid on ${shortDay(one.day)}`, `${money(one.amount, currency)}, ${one.method}`]),
    ["Goods came back", sale.returned > 0 && money(sale.returned, currency)], ["Returns", sale.returns.join(", ")],
    ["Still to pay", !back && !sale.cancelled && money(sale.open, currency)], ["Pays on", sale.open > 0 && !sale.cancelled && (sale.due_on === null ? "No day written" : shortDay(sale.due_on))],
    ["Cancelled", sale.cancel_reason], ["Note", sale.note], ["Sold by", sale.by], ["Lower price allowed by", sale.approver],
    ...sold.map((line): Line => [`Stock sold: ${item(line.item_id)?.name ?? ""}`, [
      `${qty(line.qty)} ${item(line.item_id)?.base_unit ?? ""}`.trim(),
      ...(line.waiting ? ["more than the stock in the app"] : [
        ...(line.which === null ? [] : [`${line.which} stock`]), line.cost === null ? "purchase rate not written" : `purchase rate ${money(line.cost, currency)}`,
        ...(line.thaan === null ? [] : [`from the thaan of ${qty(line.thaan)}`]),
      ]),
    ].join(", ")]),
    ["Profit", sold.length > 0 && (sale.stock!.cost === null ? "Not known, a purchase rate is missing" : money(roundMoney(sale.total - sale.returned - sale.stock!.cost), currency))],
  ]);
}

export const orderDetails = (order: Order, currency: string): View => detailsTable(`${order.kind === "order" ? "Order" : "Price offer"} ${order.no}`, [
  ["State", order.kind === "order" && orderState(order)], ["Day", shortDay(order.day)], [order.kind === "order" ? "Wanted on" : "Valid until", order.for_day === null ? "No day written" : shortDay(order.for_day)],
  ["Customer", order.person?.name ?? "Without a name"], ["Phone", order.person?.phone], ["Area", order.person?.area],
  ...order.items.flatMap((one): Line[] => (one.discount > 0 && one.set === undefined ? [[`Discount on ${one.name}`, money(one.discount, currency)]] : [])),
  ["Total", money(order.total, currency)], ["Note", order.note], ["Written by", order.by],
  [order.state === "delivered" ? "Delivered by" : "Cancelled by", order.closed_by],
]);
