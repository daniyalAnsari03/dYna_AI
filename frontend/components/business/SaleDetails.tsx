"use client";

import { t } from "@/lib/businessWords";
import { useState } from "react";
import Icon from "@/components/ui/icons";
import { businessErrorMessage } from "@/lib/businessApi";
import { openDialog } from "@/lib/businessDialogs";
import { countOf, rateOf } from "@/lib/businessLines";
import { billRows, dayLabel, downloadBill, getSale, returnable, type Sale, type SoldStock } from "@/lib/businessSales";
import { amount, cash } from "@/lib/businessWork";
import { Facts } from "./CustomerDialogs";
import { DataTable, Named } from "./DataView";
import { BOX, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Pill, Row } from "./parts";
import { useLoaded } from "./useLoaded";

export function StatePill({ sale }: { sale: Pick<Sale, "kind" | "cancelled" | "open"> }) {
  if (sale.cancelled) return <Pill tone="bad">{t("Cancelled")}</Pill>;
  if (sale.kind === "return") return <Pill>{t("Return")}</Pill>;
  return sale.open > 0 ? <Pill tone="bad">{t("Not paid")}</Pill> : <Pill>{t("Paid")}</Pill>;
}

/** The PDF bill; the server makes it from the saved sale. */
export const BillButton = ({ sale, className }: { sale: Pick<Sale, "no" | "kind">; className?: string }) => (
  <PdfButton label={t("Download bill")} run={() => downloadBill(sale)} className={className} />
);

/** For the owner and managers: the stock this sale took, at its purchase rate, and what it earned. */
function SoldFrom({ sale, currency }: { sale: Sale; currency: string }) {
  if (sale.stock === undefined || sale.cancelled) return null;
  const { cost } = sale.stock;
  const lines = sale.stock.lines.filter((line) => line.qty > 0);
  if (lines.length === 0) return null;
  const itemOf = (id: string) => sale.items.find((item) => item.id === id);
  const rate = (line: SoldStock) => {
    if (line.waiting) return t("More than the stock in the app");
    const which = line.which === null ? "" : line.which === "old" ? t("Old stock, ") : t("New stock, ");
    return `${which}${line.cost === null ? t("purchase rate not written") : cash(line.cost, currency)}${line.thaan === null ? "" : t`, from the thaan of ${amount(line.thaan)}`}`;
  };
  return (
    <section aria-label={t("Stock sold")} className="flex shrink-0 flex-col gap-2">
      <h3 className="px-0.5 text-[13px] text-text-secondary">{t("Stock sold (only you see this)")}</h3>
      <div className={BOX}>
        {lines.map((line, index) => {
          const item = itemOf(line.item_id);
          return (
            <div key={index} className="flex items-start justify-between gap-4 border-t border-row-line px-[17px] py-2.5 first:border-t-0 max-lg:px-4">
              <div className="min-w-0">
                <p className="flex items-center gap-2 font-medium">
                  <Named name={item?.name ?? ""} />
                </p>
                <p className="mt-0.5 text-[13px] text-text-secondary">{rate(line)}</p>
              </div>
              <span className="shrink-0 tabular-nums">{amount(line.qty)} {item?.base_unit ?? ""}</span>
            </div>
          );
        })}
        <div className="flex justify-between gap-4 border-t border-card-line bg-card-strip px-[17px] py-2.5 font-semibold max-lg:px-4">
          <span>{t("Profit")}</span>
          <span className="text-right tabular-nums">{cost === null ? t("Not known, a purchase rate is missing") : cash(sale.total - sale.returned - cost, currency)}</span>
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
        <Icon name="download" size={16} /> {busy ? t("Making the PDF…") : label}
      </button>
      <ErrorLine>{error}</ErrorLine>
    </>
  );
}

/** One sale or return: lines, amounts, the bill, and what can still be done with it. */
export default function SaleDetails({ no, leader, variants = false, currency }: { no: number; leader: boolean; variants?: boolean; currency: string }) {
  const { data: sale, error } = useLoaded(String(no), () => getSale(no));
  if (sale === null) return error === null ? <p role="status" className="text-text-secondary">{t("Loading…")}</p> : <ErrorLine>{error}</ErrorLine>;
  const back = sale.kind === "return";
  const lines: [string, string][] = [
    [t("Day"), dayLabel(sale.day)],
    [t("Customer"), sale.person?.name ?? t("Without a name")],
    ...(back ? [[t("From sale"), String(sale.of_sale)] as [string, string]] : []),
    ...(sale.order_no == null ? [] : [[t("Order"), String(sale.order_no)] as [string, string]]),
    ...(sale.exchange_of === undefined ? [] : [[t("Exchange for sale"), String(sale.exchange_of)] as [string, string]]),
    ...(sale.bill_discount > 0 ? [[t("Before discount"), amount(sale.subtotal)], [t("Discount"), amount(sale.bill_discount)]] as [string, string][] : []),
    [t("Total"), amount(sale.total)],
    ...(typeof sale.tax_rate === "number" ? [[t`GST ${amount(sale.tax_rate)}% in it`, amount(sale.tax)] as [string, string]] : []),
    ...(sale.returned > 0 ? [[t("Goods came back"), amount(sale.returned)] as [string, string]] : []),
    ...(sale.open > 0 ? [[t("Still to pay"), amount(sale.open)] as [string, string]] : []),
    ...(sale.due_on !== null && sale.open > 0 ? [[t("Pays on"), dayLabel(sale.due_on)] as [string, string]] : []),
    ...(sale.returns.length > 0 ? [[t("Returns"), sale.returns.join(", ")] as [string, string]] : []),
    ...(sale.cancel_reason !== null ? [[t("Cancelled"), sale.cancel_reason] as [string, string]] : []),
    ...(sale.note !== null ? [[t("Note"), sale.note] as [string, string]] : []),
    [t("By"), sale.by],
    ...(sale.approver ? [[t("Lower price allowed by"), sale.approver] as [string, string]] : []),
  ];
  const changeable = leader && !back && !sale.cancelled;
  return (
    <>
      <div className="flex shrink-0">
        <StatePill sale={sale} />
      </div>
      <div className={`${BOX} shrink-0`}>
        <DataTable
          label={t("Products")}
          columns={[{ label: t("Product"), number: false }, { label: t("Quantity"), number: true }, { label: t("Rate"), number: true }, { label: t("Amount"), number: true }]}
          rows={billRows(
            sale.items,
            (item) => [
              item.name,
              countOf(item),
              rateOf(item, sale.price_kind, currency),
              amount(back ? item.net : Math.round((item.qty * item.price - item.discount) * 100) / 100),
            ],
            (set) => [set.name, t`${amount(set.qty)} set`, t`${cash(set.price, currency)} per set`, amount(Math.round(set.qty * set.price * 100) / 100)],
            (item, name) => [name, countOf(item), "", ""],
          )}
        />
      </div>
      <Facts rows={lines} />
      <SoldFrom sale={sale} currency={currency} />
      <p className="px-0.5 text-[12.5px] text-text-secondary">{t("Amounts in")}{" "}{currency}</p>
      <BillButton sale={sale} className={`${changeable ? GHOST_BTN : MAIN_BTN} shrink-0`} />
      {changeable && (returnable(sale).length > 0 || sale.returns.length === 0) && (
        <div className={`${BOX} shrink-0`}>
          {returnable(sale).length > 0 && (
            <Row left={<IconBox name="back" />} title={t("Goods came back")} sub={t("The customer gave goods back")} onClick={() => openDialog({ kind: "return", sale })} />
          )}
          {variants && returnable(sale).length > 0 && (
            <Row left={<IconBox name="box" />} title={t("Exchange")} sub={t("Goods came back, other goods go out")} onClick={() => openDialog({ kind: "exchange", sale })} />
          )}
          {sale.returns.length === 0 && (
            <Row left={<IconBox name="close" />} title={<span className="text-bad">{t("Cancel the sale")}</span>} sub={t("It was a mistake")} onClick={() => openDialog({ kind: "cancel", sale })} />
          )}
        </div>
      )}
    </>
  );
}
