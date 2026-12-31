"use client";

import { t, tAt } from "@/lib/businessWords";
import { useState } from "react";
import { leads, type MyBusiness } from "@/lib/business";
import { useStockVersion } from "@/lib/businessChats";
import { openDialog } from "@/lib/businessDialogs";
import { dayLabel } from "@/lib/businessSales";
import { getTax, hasTax, lastMonths, type TaxReport } from "@/lib/businessStaff";
import { amount } from "@/lib/businessWork";
import { DataTable, Tiles } from "./DataView";
import { Bar, Empty, Filter, Head, Lines, Short, TOGGLE } from "./listParts";
import { BOX, ErrorLine } from "./parts";
import { useLoaded } from "./useLoaded";
import { Leave, WithBusiness } from "./WithBusiness";

/** GST of a month: what the record holds, and which bills have none. No tax advice. */

export const TaxPage = () => <WithBusiness>{(business) => (hasTax(business) ? <Tax business={business} /> : <Leave />)}</WithBusiness>;

function Tax({ business }: { business: MyBusiness }) {
  const leader = leads(business);
  const months = lastMonths(13);
  const [month, setMonth] = useState(months[0]!.key);
  const { data, error } = useLoaded(`tax-${month}-${useStockVersion()}`, () => getTax(month));
  const set = () => data !== null && openDialog({ kind: "tax-form", tax: data });
  const fresh = data !== null && data.rate === null && data.bills === 0 && data.purchases_with.length === 0;
  return (
    <>
      <Head title={t("Tax (GST)")} button={null} onClick={() => undefined} />
      <Bar>
        <Filter label={t("Month")} value={month} options={months} onPick={setMonth} />
        {leader && data !== null && (
          <button type="button" onClick={set} className={`${TOGGLE} ml-auto max-lg:ml-0`}>
            {data.rate === null ? t("Set the GST rate") : t("Rate and tax number")}
          </button>
        )}
      </Bar>
      <ErrorLine>{error}</ErrorLine>
      {data === null ? (
        error === null && <Lines />
      ) : fresh && data.sales_without.count === 0 && data.purchases_without.count === 0 ? (
        <Empty
          icon="file"
          text={leader ? t("No GST yet. Write the rate once. Then bills show GST and this page shows the month total.") : t("No GST yet. The owner or a manager writes the rate.")}
          button={leader ? t("Set the GST rate") : null}
          onClick={set}
        />
      ) : (
        <Month report={data} currency={business.shop.currency} />
      )}
    </>
  );
}

function Month({ report, currency }: { report: TaxReport; currency: string }) {
  const bills = (count: number) => (count === 1 ? "1 bill" : t`${amount(count)} bills`);
  const { sales_without: open, purchases_without: missing } = report;
  return (
    <>
      <Tiles
        tiles={[
          { label: t("GST from sales"), value: `${amount(report.collected)} ${currency}`, note: t`in ${bills(report.bills)}` },
          { label: t("GST paid on buying"), value: `${amount(report.paid)} ${currency}`, note: t`in ${bills(report.purchases_with.length)}` },
          { label: t("Gap"), value: `${amount(Math.round((report.collected - report.paid) * 100) / 100)} ${currency}`, note: t("sales GST minus buying GST") },
          { label: t("Rate now"), value: report.rate === null ? t("Not set") : `${amount(report.rate)}%`, note: report.tax_no ?? t("no tax number") },
        ]}
      />
      {report.rates.length > 1 && (
        <Part title={t("Sales by rate")}>
          <DataTable label={t("Sales by rate")} columns={[{ label: t("Rate"), number: false }, { label: t("Sales"), number: true }, { label: t("GST amount"), number: true }]} rows={report.rates.map((row) => [`${amount(row.rate)}%`, amount(row.sales), amount(row.tax)])} />
        </Part>
      )}
      {report.purchases_with.length > 0 && (
        <section aria-label={t("Supplier bills with GST")} className="flex shrink-0 flex-col gap-2.5">
          <h2 className="font-medium">{t("Supplier bills with GST")}</h2>
          <Short
            rows={report.purchases_with}
            icon="file"
            columns={[{ label: t("Supplier") }, { label: t("Bill") }, { label: tAt("Day", "list") }, { label: t("Total"), number: true }, { label: t("GST"), number: true }]}
            cells={(row) => [row.person, `${row.kind === "return" ? t("Return ") : ""}${row.bill_no ?? row.no}`, dayLabel(row.day), amount(row.total), amount(row.tax)]}
            title={(row) => row.person}
            sub={(row) => `${row.kind === "return" ? t("Return ") : t("Bill ")}${row.bill_no ?? row.no}, ${dayLabel(row.day)}`}
            right={(row) => amount(row.tax)}
            idOf={(row) => String(row.no)}
            open={(row) => openDialog({ kind: "purchase", no: row.no })}
          />
        </section>
      )}
      {missing.count > 0 && (
        <section aria-label={t("Supplier bills without GST")} className="flex shrink-0 flex-col gap-2.5">
          <h2 className="font-medium">{t("Supplier bills without GST")}</h2>
          <Short
            rows={missing.rows}
            icon="file"
            columns={[{ label: t("Supplier") }, { label: t("Bill") }, { label: tAt("Day", "list") }, { label: t("Total"), number: true }]}
            cells={(row) => [row.person, row.bill_no ?? String(row.no), dayLabel(row.day), amount(row.total)]}
            title={(row) => row.person}
            sub={(row) => t`Bill ${row.bill_no ?? row.no}, ${dayLabel(row.day)}`}
            right={(row) => amount(row.total)}
            idOf={(row) => String(row.no)}
            open={(row) => openDialog({ kind: "purchase", no: row.no })}
          />
          {missing.count > missing.rows.length && <p className="text-[12.5px] text-text-secondary">{missing.rows.length}{" "}{t("of")}{" "}{missing.count}{" "}{t("are shown")}</p>}
        </section>
      )}
      <p className="text-[12.5px] leading-[1.45] text-text-secondary">
        {open.count > 0 && t`${bills(open.count)} of ${amount(open.total)} ${currency} were sold with no GST. `}
        {t("This is only what is saved in dYna. Ask your tax person how much to pay.")}
      </p>
    </>
  );
}

const Part = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section aria-label={title} className="flex shrink-0 flex-col gap-2.5">
    <h2 className="font-medium">{title}</h2>
    <div className={BOX}>{children}</div>
  </section>
);
