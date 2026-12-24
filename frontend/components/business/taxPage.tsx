"use client";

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
      <Head title="Tax (GST)" button={null} onClick={() => undefined} />
      <Bar>
        <Filter label="Month" value={month} options={months} onPick={setMonth} />
        {leader && data !== null && (
          <button type="button" onClick={set} className={`${TOGGLE} ml-auto max-lg:ml-0`}>
            {data.rate === null ? "Set the GST rate" : "Rate and tax number"}
          </button>
        )}
      </Bar>
      <ErrorLine>{error}</ErrorLine>
      {data === null ? (
        error === null && <Lines />
      ) : fresh && data.sales_without.count === 0 && data.purchases_without.count === 0 ? (
        <Empty
          icon="file"
          text={leader ? "No GST is set. Write the rate once, then every bill names its share and this page adds up the month." : "No GST is set. The owner or a manager writes the rate."}
          button={leader ? "Set the GST rate" : null}
          onClick={set}
        />
      ) : (
        <Month report={data} currency={business.shop.currency} />
      )}
    </>
  );
}

function Month({ report, currency }: { report: TaxReport; currency: string }) {
  const bills = (count: number) => (count === 1 ? "1 bill" : `${amount(count)} bills`);
  const { sales_without: open, purchases_without: missing } = report;
  return (
    <>
      <Tiles
        tiles={[
          { label: "Collected on sales", value: `${amount(report.collected)} ${currency}`, note: `in ${bills(report.bills)}` },
          { label: "Paid on purchases", value: `${amount(report.paid)} ${currency}`, note: `in ${bills(report.purchases_with.length)}` },
          { label: "Difference", value: `${amount(Math.round((report.collected - report.paid) * 100) / 100)} ${currency}`, note: "collected less paid" },
          { label: "Rate now", value: report.rate === null ? "Not set" : `${amount(report.rate)}%`, note: report.tax_no ?? "no tax number" },
        ]}
      />
      {report.rates.length > 1 && (
        <Part title="Sales by rate">
          <DataTable label="Sales by rate" columns={[{ label: "Rate", number: false }, { label: "Sales", number: true }, { label: "GST in them", number: true }]} rows={report.rates.map((row) => [`${amount(row.rate)}%`, amount(row.sales), amount(row.tax)])} />
        </Part>
      )}
      {report.purchases_with.length > 0 && (
        <section aria-label="Supplier bills with GST" className="flex shrink-0 flex-col gap-2.5">
          <h2 className="font-medium">Supplier bills with GST</h2>
          <Short
            rows={report.purchases_with}
            icon="file"
            columns={[{ label: "Supplier" }, { label: "Bill" }, { label: "Day" }, { label: "Total", number: true }, { label: "GST", number: true }]}
            cells={(row) => [row.person, `${row.kind === "return" ? "Return " : ""}${row.bill_no ?? row.no}`, dayLabel(row.day), amount(row.total), amount(row.tax)]}
            title={(row) => row.person}
            sub={(row) => `${row.kind === "return" ? "Return " : "Bill "}${row.bill_no ?? row.no}, ${dayLabel(row.day)}`}
            right={(row) => amount(row.tax)}
            idOf={(row) => String(row.no)}
            open={(row) => openDialog({ kind: "purchase", no: row.no })}
          />
        </section>
      )}
      {missing.count > 0 && (
        <section aria-label="Supplier bills without GST" className="flex shrink-0 flex-col gap-2.5">
          <h2 className="font-medium">Supplier bills without GST</h2>
          <Short
            rows={missing.rows}
            icon="file"
            columns={[{ label: "Supplier" }, { label: "Bill" }, { label: "Day" }, { label: "Total", number: true }]}
            cells={(row) => [row.person, row.bill_no ?? String(row.no), dayLabel(row.day), amount(row.total)]}
            title={(row) => row.person}
            sub={(row) => `Bill ${row.bill_no ?? row.no}, ${dayLabel(row.day)}`}
            right={(row) => amount(row.total)}
            idOf={(row) => String(row.no)}
            open={(row) => openDialog({ kind: "purchase", no: row.no })}
          />
          {missing.count > missing.rows.length && <p className="text-[12.5px] text-text-secondary">{missing.rows.length} of {missing.count} are shown</p>}
        </section>
      )}
      <p className="text-[12.5px] leading-[1.45] text-text-secondary">
        {open.count > 0 && `${bills(open.count)} of ${amount(open.total)} ${currency} were sold without a GST rate. `}
        This is what your record holds. What you have to pay, your tax adviser knows.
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
