"use client";

import { useState } from "react";
import Icon from "@/components/ui/icons";
import { businessErrorMessage } from "@/lib/businessApi";
import { openDialog } from "@/lib/businessDialogs";
import { countOf, rateOf } from "@/lib/businessLines";
import { billRows, dayLabel, downloadBill, getSale, returnable, type Sale, type SoldStock } from "@/lib/businessSales";
import { colourIn } from "@/lib/businessStyles";
import { amount, cash } from "@/lib/businessWork";
import { Facts } from "./CustomerDialogs";
import { DataTable } from "./DataView";
import { BOX, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Pill, Row } from "./parts";
import { useLoaded } from "./useLoaded";
import { Dot } from "./variantParts";

export function StatePill({ sale }: { sale: Pick<Sale, "kind" | "cancelled" | "open"> }) {
  if (sale.cancelled) return <Pill tone="bad">Cancelled</Pill>;
  if (sale.kind === "return") return <Pill>Return</Pill>;
  return sale.open > 0 ? <Pill tone="bad">Not paid</Pill> : <Pill>Paid</Pill>;
}

/** The PDF bill; the server makes it from the saved sale. */
export const BillButton = ({ sale, className }: { sale: Pick<Sale, "no" | "kind">; className?: string }) => (
  <PdfButton label="Download bill" run={() => downloadBill(sale)} className={className} />
);

/** For the owner and managers: the stock this sale took, at its purchase rate, and what it earned. */
function SoldFrom({ sale, currency }: { sale: Sale; currency: string }) {
  if (sale.stock === undefined || sale.cancelled) return null;
  const { cost } = sale.stock;
  const lines = sale.stock.lines.filter((line) => line.qty > 0);
  if (lines.length === 0) return null;
  const itemOf = (id: string) => sale.items.find((item) => item.id === id);
  const rate = (line: SoldStock) => {
    if (line.waiting) return "More than the stock in the app";
    const which = line.which === null ? "" : line.which === "old" ? "Old stock, " : "New stock, ";
    return `${which}${line.cost === null ? "purchase rate not written" : cash(line.cost, currency)}${line.thaan === null ? "" : `, from the thaan of ${amount(line.thaan)}`}`;
  };
  return (
    <section aria-label="Stock sold" className="flex shrink-0 flex-col gap-2">
      <h3 className="px-0.5 text-[13px] text-text-secondary">Stock sold (only you see this)</h3>
      <div className={BOX}>
        {lines.map((line, index) => {
          const item = itemOf(line.item_id);
          return (
            <div key={index} className="flex items-start justify-between gap-4 border-t border-row-line px-[17px] py-2.5 first:border-t-0 max-lg:px-4">
              <div className="min-w-0">
                <p className="flex items-center gap-2 font-medium">
                  <Dot colour={colourIn(item?.name ?? "")} />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{item?.name}</span>
                </p>
                <p className="mt-0.5 text-[13px] text-text-secondary">{rate(line)}</p>
              </div>
              <span className="shrink-0 tabular-nums">{amount(line.qty)} {item?.base_unit ?? ""}</span>
            </div>
          );
        })}
        <div className="flex justify-between gap-4 border-t border-card-line bg-card-strip px-[17px] py-2.5 font-semibold max-lg:px-4">
          <span>Profit</span>
          <span className="text-right tabular-nums">{cost === null ? "Not known, a purchase rate is missing" : cash(sale.total - sale.returned - cost, currency)}</span>
        </div>
      </div>
    </section>
  );
}

export function PdfButton({ label, run, className = MAIN_BTN }: { label: string; run: () => Promise<void>; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await run();
    } catch (reason) {
      setError(businessErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" disabled={busy} onClick={() => void save()} className={className}>
        <Icon name="download" size={16} /> {busy ? "Making the PDF…" : label}
      </button>
      <ErrorLine>{error}</ErrorLine>
    </>
  );
}

/** One sale or return: lines, amounts, the bill, and what can still be done with it. */
export default function SaleDetails({ no, leader, variants = false, currency }: { no: number; leader: boolean; variants?: boolean; currency: string }) {
  const { data: sale, error } = useLoaded(String(no), () => getSale(no));
  if (sale === null) return error === null ? <p role="status" className="text-text-secondary">Loading…</p> : <ErrorLine>{error}</ErrorLine>;
  const back = sale.kind === "return";
  const lines: [string, string][] = [
    ["Day", dayLabel(sale.day)],
    ["Customer", sale.person?.name ?? "Without a name"],
    ...(back ? [["From sale", String(sale.of_sale)] as [string, string]] : []),
    ...(sale.exchange_of === undefined ? [] : [["Exchange for sale", String(sale.exchange_of)] as [string, string]]),
    ...(sale.bill_discount > 0 ? [["Before discount", amount(sale.subtotal)], ["Discount", amount(sale.bill_discount)]] as [string, string][] : []),
    ["Total", amount(sale.total)],
    ...(typeof sale.tax_rate === "number" ? [[`GST ${amount(sale.tax_rate)}% in it`, amount(sale.tax)] as [string, string]] : []),
    ...(sale.returned > 0 ? [["Goods came back", amount(sale.returned)] as [string, string]] : []),
    ...(sale.open > 0 ? [["Still to pay", amount(sale.open)] as [string, string]] : []),
    ...(sale.due_on !== null && sale.open > 0 ? [["Pays on", dayLabel(sale.due_on)] as [string, string]] : []),
    ...(sale.returns.length > 0 ? [["Returns", sale.returns.join(", ")] as [string, string]] : []),
    ...(sale.cancel_reason !== null ? [["Cancelled", sale.cancel_reason] as [string, string]] : []),
    ...(sale.note !== null ? [["Note", sale.note] as [string, string]] : []),
    ["By", sale.by],
    ...(sale.approver ? [["Lower price allowed by", sale.approver] as [string, string]] : []),
  ];
  const changeable = leader && !back && !sale.cancelled;
  return (
    <>
      <div className="flex shrink-0">
        <StatePill sale={sale} />
      </div>
      <div className={`${BOX} shrink-0`}>
        <DataTable
          label="Products"
          columns={[{ label: "Product", number: false }, { label: "Quantity", number: true }, { label: "Rate", number: true }, { label: "Amount", number: true }]}
          rows={billRows(
            sale.items,
            (item) => [
              item.name,
              countOf(item),
              rateOf(item, sale.price_kind, currency),
              amount(back ? item.net : Math.round((item.qty * item.price - item.discount) * 100) / 100),
            ],
            (set) => [set.name, `${amount(set.qty)} set`, `${cash(set.price, currency)} per set`, amount(Math.round(set.qty * set.price * 100) / 100)],
            (item, name) => [name, countOf(item), "", ""],
          )}
        />
      </div>
      <Facts rows={lines} />
      <SoldFrom sale={sale} currency={currency} />
      <p className="px-0.5 text-[12.5px] text-text-secondary">Amounts in {currency}</p>
      <BillButton sale={sale} className={`${changeable ? GHOST_BTN : MAIN_BTN} shrink-0`} />
      {changeable && (returnable(sale).length > 0 || sale.returns.length === 0) && (
        <div className={`${BOX} shrink-0`}>
          {returnable(sale).length > 0 && (
            <Row left={<IconBox name="back" />} title="Goods came back" sub="The customer gave goods back" onClick={() => openDialog({ kind: "return", sale })} />
          )}
          {variants && returnable(sale).length > 0 && (
            <Row left={<IconBox name="box" />} title="Exchange" sub="Goods came back, other goods go out" onClick={() => openDialog({ kind: "exchange", sale })} />
          )}
          {sale.returns.length === 0 && (
            <Row left={<IconBox name="close" />} title={<span className="text-bad">Cancel the sale</span>} sub="It was a mistake" onClick={() => openDialog({ kind: "cancel", sale })} />
          )}
        </div>
      )}
    </>
  );
}
