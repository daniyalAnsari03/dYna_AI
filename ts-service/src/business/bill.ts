import { drawPdf } from "../files/pdf/draw.js";
import type { Pair, PdfDoc } from "../files/pdf/model.js";
import { cleanText, mostlyUrdu } from "../files/pdf/text.js";
import { billRows } from "./rules/billRows.js";
import { savedCount, savedRate } from "./rules/lineText.js";
import { shortDay } from "./rules/dates.js";
import { money, qty } from "./rules/money.js";
import type { Order, Sale, Shop } from "./store.js";
import { ORDER_NAMES } from "./views.js";

/** The bill of a saved sale, or the slip of a return. Every figure is the saved one; nothing is worked out by a model. */

const tidy = (text: string) => cleanText(text).replace(/\s+/gu, " ").trim();
/** the rate, and under it what one full thaan costs */
const lines = (text: string) => text.split("\n").map(tidy).join("\n");

export function billDoc(shop: Pick<Shop, "name" | "city" | "currency">, sale: Sale): PdfDoc {
  const cash = (value: number) => money(value, shop.currency);
  const back = sale.kind === "return";
  const details: Pair[] = [
    { label: "Date", value: shortDay(sale.day) },
    ...(sale.person === null ? [] : [{ label: "Customer", value: tidy(sale.person.name) }]),
    ...(sale.person?.phone ? [{ label: "Phone", value: tidy(sale.person.phone) }] : []),
    ...(sale.person?.area ? [{ label: "Area", value: tidy(sale.person.area) }] : []),
    ...(sale.tax_rate !== null && sale.tax_no !== null ? [{ label: "Our tax number", value: tidy(sale.tax_no) }] : []),
    ...(sale.due_on !== null && sale.open > 0 && !sale.cancelled ? [{ label: "To pay by", value: shortDay(sale.due_on) }] : []),
  ];
  const discounted = sale.items.some((item) => item.discount > 0);
  const paid = sale.total - sale.returned - sale.open;
  const total = { label: "Total", value: cash(sale.total) };
  // the last line is the big one: what the customer has to know
  const totals: Pair[] = [
    ...(sale.bill_discount > 0 ? [{ label: "Before discount", value: cash(sale.subtotal) }, { label: "Discount", value: `-${cash(sale.bill_discount)}` }] : []),
    ...(sale.tax_rate === null ? [] : [{ label: `Includes GST ${qty(sale.tax_rate)}%`, value: cash(sale.tax) }]),
    total,
    ...(back || sale.cancelled ? [] : [
      ...(sale.returned > 0 ? [{ label: "Goods came back", value: `-${cash(sale.returned)}` }] : []),
      ...(sale.open > 0 ? [{ label: "Paid", value: cash(Math.max(paid, 0)) }, { label: "Still to pay", value: cash(sale.open) }] : []),
    ]),
  ];
  const seller = sale.by === null ? "" : `Served by ${tidy(sale.by)}`;
  const names = [shop.name, sale.person?.name ?? "", ...sale.items.map((item) => item.name)];
  return {
    title: back ? `Return ${sale.no}` : `Bill ${sale.no}`,
    subtitle: sale.cancelled ? "CANCELLED" : back ? `Goods came back from bill ${sale.of_sale}` : sale.order_no == null ? "" : `Order ${sale.order_no}`,
    date: shortDay(sale.day), business: tidy(shop.name), businessInfo: [shop.city ?? "", seller].filter((part) => part !== "").join("\n"),
    details, numbers: [], totals, rtl: mostlyUrdu(names),
    sections: [{
      heading: "Items",
      blocks: [{
        kind: "table", total: false,
        columns: ["Product", "Quantity", "Rate", ...(discounted ? ["Discount"] : []), "Amount"],
        rows: billRows(sale.items, (item) => [
          tidy(item.name), tidy(savedCount(item)), lines(savedRate(item, sale.price_kind, shop.currency)), ...(discounted ? [item.discount > 0 ? cash(item.discount) : "—"] : []),
          // a line of a return holds the value that was given back
          cash(back ? item.net : item.qty * item.price - item.discount),
        ], (set) => [tidy(set.name), `${qty(set.qty)} set`, `${cash(set.price)} per set`, ...(discounted ? ["—"] : []), cash(set.qty * set.price)],
        (item, name) => [tidy(name), tidy(savedCount(item)), "", ...(discounted ? [""] : []), ""]),
      }],
    }, ...(sale.note === null ? [] : [{ heading: "Note", blocks: [{ kind: "text" as const, text: tidy(sale.note) }] }])],
  };
}

export const drawBill = (shop: Pick<Shop, "name" | "city" | "currency">, sale: Sale): Promise<Buffer> =>
  drawPdf(billDoc(shop, sale), { layout: "clean_invoice", color: "navy" });

/** The paper of an order or a quotation. It is no bill: nothing was handed over yet. */
export function orderDoc(shop: Pick<Shop, "name" | "city" | "currency">, order: Order): PdfDoc {
  const cash = (value: number) => money(value, shop.currency);
  const discounted = order.items.some((item) => item.discount > 0);
  const { person } = order;
  const maker = order.by === null ? "" : `Written by ${tidy(order.by)}`;
  return {
    title: `${ORDER_NAMES[order.kind]} ${order.no}`,
    subtitle: order.state === "cancelled" ? "CANCELLED" : order.state === "delivered" ? `Delivered with bill ${order.sale_no}` : "",
    date: shortDay(order.day), business: tidy(shop.name), businessInfo: [shop.city ?? "", maker].filter((part) => part !== "").join("\n"),
    details: [
      { label: "Date", value: shortDay(order.day) },
      ...(person === null ? [] : [{ label: "Customer", value: tidy(person.name) }]),
      ...(person?.phone ? [{ label: "Phone", value: tidy(person.phone) }] : []),
      ...(person?.area ? [{ label: "Area", value: tidy(person.area) }] : []),
      ...(order.for_day === null ? [] : [{ label: order.kind === "order" ? "Wanted on" : "Valid until", value: shortDay(order.for_day) }]),
    ],
    numbers: [], totals: [{ label: "Total", value: cash(order.total) }],
    rtl: mostlyUrdu([shop.name, person?.name ?? "", ...order.items.map((item) => item.name)]),
    sections: [{
      heading: "Items",
      blocks: [{
        kind: "table", total: false,
        columns: ["Product", "Quantity", "Rate", ...(discounted ? ["Discount"] : []), "Amount"],
        rows: billRows(order.items, (item) => [
          tidy(item.name), tidy(savedCount(item)), lines(savedRate(item, order.price_kind, shop.currency)), ...(discounted ? [item.discount > 0 ? cash(item.discount) : "—"] : []), cash(item.net),
        ], (set) => [tidy(set.name), `${qty(set.qty)} set`, `${cash(set.price)} per set`, ...(discounted ? ["—"] : []), cash(set.qty * set.price)],
        (item, name) => [tidy(name), tidy(savedCount(item)), "", ...(discounted ? [""] : []), ""]),
      }],
    }, ...(order.note === null ? [] : [{ heading: "Note", blocks: [{ kind: "text" as const, text: tidy(order.note) }] }])],
  };
}

export const drawOrder = (shop: Pick<Shop, "name" | "city" | "currency">, order: Order): Promise<Buffer> =>
  drawPdf(orderDoc(shop, order), { layout: "clean_invoice", color: "navy" });
