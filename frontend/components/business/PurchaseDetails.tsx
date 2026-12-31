"use client";

import { t, tAt } from "@/lib/businessWords";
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
  if (bill.cancelled) return <Pill tone="bad">{t("Cancelled")}</Pill>;
  if (bill.kind === "return") return <Pill>{t("Return")}</Pill>;
  return bill.open > 0 ? <Pill tone="bad">{tAt("Not paid", "to others")}</Pill> : <Pill>{tAt("Paid", "to others")}</Pill>;
}

/** One supplier bill or return: lines, amounts, its photo, and what can still be done with it. */
export default function PurchaseDetails({ no, leader, currency }: { no: number; leader: boolean; currency: string }) {
  const { data: bill, error } = useLoaded(String(no), () => getPurchase(no));
  if (bill === null) return error === null ? <p role="status" className="text-text-secondary">{t("Loading…")}</p> : <ErrorLine>{error}</ErrorLine>;
  const back = bill.kind === "return";
  const extras = bill.extra_cost > 0 || bill.tax > 0;
  const lines = [
    [t("Day"), dayLabel(bill.day)],
    [t("Supplier"), bill.person.name],
    bill.bill_no !== null && [t("Bill number"), bill.bill_no],
    back && [t("From purchase"), String(bill.of_purchase)],
    extras && [t("Goods"), amount(bill.subtotal)],
    bill.extra_cost > 0 && [t("Delivery and other costs"), amount(bill.extra_cost)],
    bill.tax > 0 && [t("Tax"), amount(bill.tax)],
    [t("Total"), amount(bill.total)],
    bill.returned > 0 && [t("Goods sent back"), amount(bill.returned)],
    bill.open > 0 && [t("Still to pay"), amount(bill.open)],
    bill.returns.length > 0 && [t("Returns"), bill.returns.join(", ")],
    bill.cancel_reason !== null && [t("Cancelled"), bill.cancel_reason],
    bill.note !== null && [t("Note"), bill.note],
    [t("By"), bill.by],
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
          label={t("Products")}
          columns={[
            { label: t("Product"), number: false }, { label: t("Quantity"), number: true }, { label: t("Rate"), number: true },
            ...(expiring ? [{ label: t("Expires"), number: true }] : []), { label: t("Amount"), number: true },
          ]}
          rows={bill.items.map((item) => [
            item.name, countOf(item), rateOf(item, null, currency),
            ...(expiring ? [item.expiry === null ? "—" : dayLabel(item.expiry)] : []), amount(item.net),
          ])}
        />
      </div>
      <Facts rows={lines} />
      <p className="px-0.5 text-[12.5px] text-text-secondary">{t("Amounts in")}{" "}{currency}</p>
      {(bill.photo || canReturn || canCancel) && (
        <div className={`${BOX} shrink-0`}>
          {bill.photo && <Row left={<IconBox name="image" />} title={t("Photo of the bill")} sub={t("As it was sent")} onClick={() => openDialog({ kind: "purchase-photo", no })} />}
          {canReturn && <Row left={<IconBox name="back" />} title={t("Send goods back")} sub={t("You give goods back")} onClick={() => openDialog({ kind: "purchase-return", bill })} />}
          {canCancel && (
            <Row left={<IconBox name="close" />} title={<span className="text-bad">{t("Cancel the bill")}</span>} sub={t("It was a mistake")} onClick={() => openDialog({ kind: "purchase-cancel", bill })} />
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
  if (address === null) return error === null ? <p role="status" className="text-text-secondary">{t("Loading…")}</p> : <ErrorLine>{error}</ErrorLine>;
  return (
    // the picture comes from the server with the login, so it cannot go through next/image
    // eslint-disable-next-line @next/next/no-img-element
    <img src={address} alt={t`Photo of the bill of purchase ${no}`} className="h-auto w-full rounded-[14px] border border-card-line" />
  );
}
