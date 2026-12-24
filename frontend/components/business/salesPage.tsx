"use client";

import { useEffect, useState } from "react";
import Icon from "@/components/ui/icons";
import type { MyBusiness } from "@/lib/business";
import { openDialog } from "@/lib/businessDialogs";
import { dayLabel, daysAgo, listCustomers, listSales, today, type Customer, type SaleRow, type SaleState } from "@/lib/businessSales";
import { amount } from "@/lib/businessWork";
import { useIsPhone } from "@/lib/useIsPhone";
import { Empty, Filter, Head, Lines, More, PERIODS, PressTable, TOGGLE, usePages } from "./listParts";
import { BOX, ErrorLine, IconBox, Row } from "./parts";
import { StatePill } from "./SaleDetails";
import { balanceLabel, personLine } from "./SaleForms";
import { Leave, WithBusiness } from "./WithBusiness";

/** Sales and Customers: both are a list with a filter, one row opens its dialog. */

export const SalesPage = () => <WithBusiness>{(business) => <Sales business={business} />}</WithBusiness>;
export const CustomersPage = () => (
  <WithBusiness>{(business) => (business.shop.sections.includes("customers") ? <Customers business={business} /> : <Leave />)}</WithBusiness>
);

// ---------------------------------------------------------------- sales

const STATES: readonly { key: SaleState; label: string }[] = [
  { key: "all", label: "All sales" },
  { key: "unpaid", label: "Not paid" },
  { key: "paid", label: "Paid" },
  { key: "cancelled", label: "Cancelled" },
];

function Sales({ business }: { business: MyBusiness }) {
  const phone = useIsPhone();
  const seller = business.me.role !== "accounts";
  const [period, setPeriod] = useState<(typeof PERIODS)[number]["key"]>("29");
  const [state, setState] = useState<SaleState>("all");
  const { list, shown, error, more } = usePages<SaleRow, Awaited<ReturnType<typeof listSales>>>(
    `${period}-${state}`,
    (offset) => listSales({ from: daysAgo(Number(period)), to: today(), state, offset }),
    (row) => row.no,
  );
  const add = () => openDialog({ kind: "new-sale", person: null });
  const open = (row: SaleRow) => openDialog({ kind: "sale", no: row.no });
  const nameOf = (row: SaleRow) => row.person ?? "Without a name";
  const sum = (row: SaleRow) => amount(row.kind === "return" ? -row.total : row.total);
  return (
    <>
      <Head title="Sales" button={seller ? "New sale" : null} onClick={add} />
      <div className="flex shrink-0 flex-wrap items-center gap-2.5">
        <Filter label="Time" value={period} options={PERIODS} onPick={setPeriod} />
        <Filter label="State" value={state} options={STATES} onPick={setState} />
        {list !== null && list.total > 0 && (
          <p className="ml-auto text-[13px] tabular-nums text-text-secondary max-lg:ml-0 max-lg:basis-full">
            {state !== "cancelled" && `Total ${amount(list.sum)} ${business.shop.currency}`}
            {list.open > 0 && `, not paid ${amount(list.open)}`}
          </p>
        )}
      </div>
      <ErrorLine>{error}</ErrorLine>
      {list === null ? (
        error === null && <Lines />
      ) : list.total === 0 ? (
        <Empty
          icon="sale"
          text={shown === "29-all" || shown === "364-all" ? "No sales in this time. Write the first one here, or tell dYna in the chat." : "No sale was found for this choice."}
          button={seller ? "New sale" : null}
          onClick={add}
        />
      ) : (
        <>
          {phone ? (
            <div className={`${BOX} shrink-0`}>
              {list.rows.map((row) => (
                <Row
                  key={row.no}
                  left={<IconBox name="sale" />}
                  title={nameOf(row)}
                  sub={`${row.no}, ${dayLabel(row.day)}`}
                  right={
                    <span className="flex shrink-0 flex-col items-end gap-1 tabular-nums">
                      {sum(row)}
                      <StatePill sale={row} />
                    </span>
                  }
                  onClick={() => open(row)}
                />
              ))}
            </div>
          ) : (
            <PressTable
              columns={[{ label: "Number" }, { label: "Day" }, { label: "Customer" }, { label: "By" }, { label: "Total", number: true }, { label: "Not paid", number: true }, { label: "State", number: true }]}
              rows={list.rows.map((row) => ({
                key: row.no,
                open: () => open(row),
                cells: [
                  row.no,
                  <span key="day" className="whitespace-nowrap">{dayLabel(row.day)}</span>,
                  nameOf(row),
                  <span key="by" className="text-text-secondary">{row.by}</span>,
                  sum(row),
                  row.open > 0 ? amount(row.open) : "—",
                  <StatePill key="state" sale={row} />,
                ],
              }))}
            />
          )}
          {list.rows.length < list.total && <More onClick={() => void more()} />}
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------- customers

function Customers({ business }: { business: MyBusiness }) {
  const phone = useIsPhone();
  const seller = business.me.role !== "accounts";
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  const [owing, setOwing] = useState(false);
  const { list, shown, error, more } = usePages<Customer, Awaited<ReturnType<typeof listCustomers>>>(
    JSON.stringify([query, owing]),
    (offset) => listCustomers({ query, owing, offset }),
    (row) => row.id,
  );
  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);
  const add = () => openDialog({ kind: "customer-form", person: null });
  const open = (person: Customer) => openDialog({ kind: "customer", person });
  const nothingYet = list !== null && list.total === 0 && shown === JSON.stringify(["", false]);
  return (
    <>
      <Head title="Customers" button={seller ? "Add customer" : null} onClick={add} />
      {!nothingYet && (
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <label className="relative min-w-[200px] flex-1 max-lg:basis-full">
            <span className="sr-only">Search customers</span>
            <Icon name="search" size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={typed}
              maxLength={100}
              autoComplete="off"
              placeholder="Search by name or phone"
              onChange={(event) => setTyped(event.target.value)}
              className="ui-field h-[43px] !rounded-[11px] !py-0 !pl-[42px] !text-[14px] max-lg:!rounded-[22px] max-lg:!text-[16px] [&::-webkit-search-cancel-button]:hidden"
            />
          </label>
          <button type="button" aria-pressed={owing} onClick={() => setOwing((now) => !now)} className={`${TOGGLE} ${owing ? "!bg-sel" : ""}`}>
            {owing && <Icon name="check" size={15} strokeWidth={2} />}
            Owes money
          </button>
          {list !== null && list.owed > 0 && (
            <p className="text-[13px] tabular-nums text-text-secondary max-lg:basis-full">
              To collect {amount(list.owed)} {business.shop.currency}
            </p>
          )}
        </div>
      )}
      <ErrorLine>{error}</ErrorLine>
      {list === null ? (
        error === null && <Lines />
      ) : list.total === 0 ? (
        <Empty
          icon="users"
          text={nothingYet ? "No customers yet. Add those who buy on credit or come often." : owing && query === "" ? "Nobody owes you money." : "No customer was found for this search."}
          button={nothingYet && seller ? "Add customer" : null}
          onClick={add}
        />
      ) : (
        <>
          {phone ? (
            <div className={`${BOX} shrink-0`}>
              {list.rows.map((row) => (
                <Row
                  key={row.id}
                  left={<IconBox name="users" />}
                  title={row.name}
                  sub={personLine(row)}
                  right={<span className="shrink-0 text-right text-[13.5px] tabular-nums">{balanceLabel(row.balance)}</span>}
                  onClick={() => open(row)}
                />
              ))}
            </div>
          ) : (
            <PressTable
              columns={[{ label: "Name" }, { label: "Phone" }, { label: "Area" }, { label: "Credit limit", number: true }, { label: "Balance", number: true }]}
              rows={list.rows.map((row) => ({
                key: row.id,
                open: () => open(row),
                cells: [row.name, row.phone ?? "—", row.area ?? "—", amount(row.credit_limit), balanceLabel(row.balance)],
              }))}
            />
          )}
          {list.rows.length < list.total && <More onClick={() => void more()} />}
        </>
      )}
    </>
  );
}
