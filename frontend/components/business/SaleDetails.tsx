"use client";

import { useState } from "react";
import Icon from "@/components/ui/icons";
import { businessErrorMessage } from "@/lib/businessApi";
import { openDialog } from "@/lib/businessDialogs";
import { billRows, dayLabel, downloadBill, getSale, returnable, type Sale } from "@/lib/businessSales";
import { amount } from "@/lib/businessWork";
import { Facts } from "./CustomerDialogs";
import { DataTable } from "./DataView";
import { BOX, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Pill, Row } from "./parts";
import { useLoaded } from "./useLoaded";

export function StatePill({ sale }: { sale: Pick<Sale, "kind" | "cancelled" | "open"> }) {
  if (sale.cancelled) return <Pill tone="bad">Cancelled</Pill>;
  if (sale.kind === "return") return <Pill>Return</Pill>;
  return sale.open > 0 ? <Pill tone="bad">Not paid</Pill> : <Pill>Paid</Pill>;
}

/** The PDF bill; the server makes it from the saved sale. */
export const BillButton = ({ sale, className }: { sale: Pick<Sale, "no" | "kind">; className?: string }) => (
  <PdfButton label="Download bill" run={() => downloadBill(sale)} className={className} />
);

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
          columns={[{ label: "Product", number: false }, { label: "Quantity", number: true }, { label: "Price", number: true }, { label: "Amount", number: true }]}
          rows={billRows(
            sale.items,
            (item) => [
              item.name,
              `${amount(item.qty)} ${item.unit}`,
              amount(item.price),
              amount(back ? item.net : Math.round((item.qty * item.price - item.discount) * 100) / 100),
            ],
            (set) => [set.name, `${amount(set.qty)} set`, amount(set.price), amount(Math.round(set.qty * set.price * 100) / 100)],
            (item, name) => [name, `${amount(item.qty)} ${item.unit}`, "", ""],
          )}
        />
      </div>
      <Facts rows={lines} />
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
