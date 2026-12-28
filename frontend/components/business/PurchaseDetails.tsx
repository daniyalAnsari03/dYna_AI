"use client";

import { useEffect, useState } from "react";
import { businessErrorMessage } from "@/lib/businessApi";
import { openDialog } from "@/lib/businessDialogs";
import { getBillPhoto, getPurchase, type Purchase } from "@/lib/businessPurchases";
import { countOf, rateOf } from "@/lib/businessLines";
import { dayLabel, returnable } from "@/lib/businessSales";
import { amount } from "@/lib/businessWork";
import { Facts } from "./CustomerDialogs";
import { DataTable } from "./DataView";
import { BOX, ErrorLine, IconBox, Pill, Row } from "./parts";
import { useLoaded } from "./useLoaded";

export function PurchasePill({ bill }: { bill: Pick<Purchase, "kind" | "cancelled" | "open"> }) {
  if (bill.cancelled) return <Pill tone="bad">Cancelled</Pill>;
  if (bill.kind === "return") return <Pill>Return</Pill>;
  return bill.open > 0 ? <Pill tone="bad">Not paid</Pill> : <Pill>Paid</Pill>;
}

/** One supplier bill or return: lines, amounts, its photo, and what can still be done with it. */
export default function PurchaseDetails({ no, leader, currency }: { no: number; leader: boolean; currency: string }) {
  const { data: bill, error } = useLoaded(String(no), () => getPurchase(no));
  if (bill === null) return error === null ? <p role="status" className="text-text-secondary">Loading…</p> : <ErrorLine>{error}</ErrorLine>;
  const back = bill.kind === "return";
  const extras = bill.extra_cost > 0 || bill.tax > 0;
  const lines = [
    ["Day", dayLabel(bill.day)],
    ["Supplier", bill.person.name],
    bill.bill_no !== null && ["Bill number", bill.bill_no],
    back && ["From purchase", String(bill.of_purchase)],
    extras && ["Goods", amount(bill.subtotal)],
    bill.extra_cost > 0 && ["Delivery and other costs", amount(bill.extra_cost)],
    bill.tax > 0 && ["Tax", amount(bill.tax)],
    ["Total", amount(bill.total)],
    bill.returned > 0 && ["Goods sent back", amount(bill.returned)],
    bill.open > 0 && ["Still to pay", amount(bill.open)],
    bill.returns.length > 0 && ["Returns", bill.returns.join(", ")],
    bill.cancel_reason !== null && ["Cancelled", bill.cancel_reason],
    bill.note !== null && ["Note", bill.note],
    ["By", bill.by],
  ].filter((line): line is [string, string] => line !== false);
  const changeable = !back && !bill.cancelled;
  const canReturn = changeable && returnable(bill).length > 0;
  const canCancel = changeable && leader && bill.returns.length === 0;
  const expiring = bill.items.some((item) => item.expiry !== null);
  return (
    <>
      <div className="flex shrink-0">
        <PurchasePill bill={bill} />
      </div>
      <div className={`${BOX} shrink-0`}>
        <DataTable
          label="Products"
          columns={[
            { label: "Product", number: false }, { label: "Quantity", number: true }, { label: "Rate", number: true },
            ...(expiring ? [{ label: "Expires", number: true }] : []), { label: "Amount", number: true },
          ]}
          rows={bill.items.map((item) => [
            item.name, countOf(item), rateOf(item, null, currency),
            ...(expiring ? [item.expiry === null ? "—" : dayLabel(item.expiry)] : []), amount(item.net),
          ])}
        />
      </div>
      <Facts rows={lines} />
      <p className="px-0.5 text-[12.5px] text-text-secondary">Amounts in {currency}</p>
      {(bill.photo || canReturn || canCancel) && (
        <div className={`${BOX} shrink-0`}>
          {bill.photo && <Row left={<IconBox name="image" />} title="Photo of the bill" sub="As it was sent" onClick={() => openDialog({ kind: "purchase-photo", no })} />}
          {canReturn && <Row left={<IconBox name="back" />} title="Send goods back" sub="You give goods back" onClick={() => openDialog({ kind: "purchase-return", bill })} />}
          {canCancel && (
            <Row left={<IconBox name="close" />} title={<span className="text-bad">Cancel the bill</span>} sub="It was a mistake" onClick={() => openDialog({ kind: "purchase-cancel", bill })} />
          )}
        </div>
      )}
    </>
  );
}

export function BillPhoto({ no }: { no: number }) {
  const [address, setAddress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let open = true;
    let made: string | null = null;
    getBillPhoto(no).then(
      (url) => {
        made = url;
        if (open) setAddress(url);
        else URL.revokeObjectURL(url);
      },
      (reason) => open && setError(businessErrorMessage(reason)),
    );
    return () => {
      open = false;
      if (made !== null) URL.revokeObjectURL(made);
    };
  }, [no]);
  if (address === null) return error === null ? <p role="status" className="text-text-secondary">Loading…</p> : <ErrorLine>{error}</ErrorLine>;
  return (
    // the picture comes from the server with the login, so it cannot go through next/image
    // eslint-disable-next-line @next/next/no-img-element
    <img src={address} alt={`Photo of the bill of purchase ${no}`} className="h-auto w-full rounded-[14px] border border-card-line" />
  );
}
