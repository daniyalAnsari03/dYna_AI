"use client";

import { useEffect, useState } from "react";
import Icon from "@/components/ui/icons";
import { buys, type MyBusiness } from "@/lib/business";
import { openDialog } from "@/lib/businessDialogs";
import { listPurchases, listSuppliers, type PurchaseRow, type Supplier } from "@/lib/businessPurchases";
import { dayLabel, daysAgo, today, type SaleState } from "@/lib/businessSales";
import { amount } from "@/lib/businessWork";
import { useIsPhone } from "@/lib/useIsPhone";
import { useNewChat } from "./chatPages";
import { Empty, Filter, Head, Lines, More, PERIODS, PressTable, TOGGLE, usePages } from "./listParts";
import { BOX, ErrorLine, IconBox, Row } from "./parts";
import { PurchasePill } from "./PurchaseDetails";
import { owedLabel } from "./SupplierDialogs";
import { useScan } from "./useScan";
import { Leave, WithBusiness } from "./WithBusiness";

/** Supplier bills and suppliers in one page, with a switch between the two lists. */

export const SuppliersPage = () => <WithBusiness>{(business) => (buys(business) ? <Suppliers business={business} /> : <Leave />)}</WithBusiness>;

const LISTS = [
  { key: "bills", label: "Bills" },
  { key: "suppliers", label: "Suppliers" },
] as const;

function Suppliers({ business }: { business: MyBusiness }) {
  const [list, setList] = useState<(typeof LISTS)[number]["key"]>("bills");
  const scan = useScan(useNewChat());
  const bills = list === "bills";
  return (
    <>
      <Head
        title="Suppliers & purchases"
        button={bills ? "New bill" : "New supplier"}
        onClick={() => openDialog(bills ? { kind: "new-purchase", person: null } : { kind: "supplier-form", person: null })}
      />
      <div className="flex shrink-0 flex-wrap items-center gap-2.5">
        {LISTS.map((item) => (
          <button key={item.key} type="button" aria-pressed={item.key === list} onClick={() => setList(item.key)} className={`${TOGGLE} ${item.key === list ? "!bg-sel" : ""}`}>
            {item.label}
          </button>
        ))}
        <button type="button" disabled={scan.busy} onClick={scan.pick} className={`${TOGGLE} ml-auto`}>
          <Icon name="camera" size={16} strokeWidth={1.5} /> {scan.busy ? "Reading…" : "Scan a bill"}
        </button>
        {scan.input}
      </div>
      <ErrorLine>{scan.error}</ErrorLine>
      {bills ? <Bills currency={business.shop.currency} /> : <SupplierList currency={business.shop.currency} />}
    </>
  );
}

const STATES: readonly { key: SaleState; label: string }[] = [
  { key: "all", label: "All bills" },
  { key: "unpaid", label: "Not paid" },
  { key: "paid", label: "Paid" },
  { key: "cancelled", label: "Cancelled" },
];

function Bills({ currency }: { currency: string }) {
  const phone = useIsPhone();
  const [period, setPeriod] = useState<(typeof PERIODS)[number]["key"]>("29");
  const [state, setState] = useState<SaleState>("all");
  const { list, shown, error, more } = usePages<PurchaseRow, Awaited<ReturnType<typeof listPurchases>>>(
    `${period}-${state}`,
    (offset) => listPurchases({ from: daysAgo(Number(period)), to: today(), state, offset }),
    (row) => row.no,
  );
  const open = (row: PurchaseRow) => openDialog({ kind: "purchase", no: row.no });
  const sum = (row: PurchaseRow) => amount(row.kind === "return" ? -row.total : row.total);
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2.5">
        <Filter label="Time" value={period} options={PERIODS} onPick={setPeriod} />
        <Filter label="State" value={state} options={STATES} onPick={setState} />
        {list !== null && list.total > 0 && (
          <p className="ml-auto text-[13px] tabular-nums text-text-secondary max-lg:ml-0 max-lg:basis-full">
            {state !== "cancelled" && `Total ${amount(list.sum)} ${currency}`}
            {list.open > 0 && `, not paid ${amount(list.open)}`}
          </p>
        )}
      </div>
      <ErrorLine>{error}</ErrorLine>
      {list === null ? (
        error === null && <Lines />
      ) : list.total === 0 ? (
        <Empty
          icon="truck"
          text={shown === "29-all" || shown === "364-all" ? "No bills in this time. Enter the first one here, or send a photo of it to dYna." : "No bill was found for this choice."}
          button="New bill"
          onClick={() => openDialog({ kind: "new-purchase", person: null })}
        />
      ) : (
        <>
          {phone ? (
            <div className={`${BOX} shrink-0`}>
              {list.rows.map((row) => (
                <Row
                  key={row.no}
                  left={<IconBox name="truck" />}
                  title={row.person}
                  sub={`${row.no}, ${dayLabel(row.day)}`}
                  right={
                    <span className="flex shrink-0 flex-col items-end gap-1 tabular-nums">
                      {sum(row)}
                      <PurchasePill bill={row} />
                    </span>
                  }
                  onClick={() => open(row)}
                />
              ))}
            </div>
          ) : (
            <PressTable
              columns={[{ label: "Number" }, { label: "Day" }, { label: "Supplier" }, { label: "Bill" }, { label: "Total", number: true }, { label: "Not paid", number: true }, { label: "State", number: true }]}
              rows={list.rows.map((row) => ({
                key: row.no,
                open: () => open(row),
                cells: [
                  row.no,
                  <span key="day" className="whitespace-nowrap">{dayLabel(row.day)}</span>,
                  row.person,
                  <span key="bill" className="text-text-secondary">{row.bill_no ?? "—"}</span>,
                  sum(row),
                  row.open > 0 ? amount(row.open) : "—",
                  <PurchasePill key="state" bill={row} />,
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

function SupplierList({ currency }: { currency: string }) {
  const phone = useIsPhone();
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  const [owing, setOwing] = useState(false);
  const { list, shown, error, more } = usePages<Supplier, Awaited<ReturnType<typeof listSuppliers>>>(
    JSON.stringify([query, owing]),
    (offset) => listSuppliers({ query, owing, offset }),
    (row) => row.id,
  );
  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);
  const open = (person: Supplier) => openDialog({ kind: "supplier", person });
  const nothingYet = list !== null && list.total === 0 && shown === JSON.stringify(["", false]);
  return (
    <>
      {!nothingYet && (
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <label className="relative min-w-[200px] flex-1 max-lg:basis-full">
            <span className="sr-only">Search suppliers</span>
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
            To pay
          </button>
          {list !== null && list.owed > 0 && (
            <p className="text-[13px] tabular-nums text-text-secondary max-lg:basis-full">
              You owe {amount(list.owed)} {currency}
            </p>
          )}
        </div>
      )}
      <ErrorLine>{error}</ErrorLine>
      {list === null ? (
        error === null && <Lines />
      ) : list.total === 0 ? (
        <Empty
          icon="truck"
          text={nothingYet ? "No suppliers yet. Add those you buy from." : owing && query === "" ? "You owe nobody." : "No supplier was found for this search."}
          button={nothingYet ? "New supplier" : null}
          onClick={() => openDialog({ kind: "supplier-form", person: null })}
        />
      ) : (
        <>
          {phone ? (
            <div className={`${BOX} shrink-0`}>
              {list.rows.map((row) => (
                <Row
                  key={row.id}
                  left={<IconBox name="truck" />}
                  title={row.name}
                  sub={row.phone ?? undefined}
                  right={<span className="shrink-0 text-right text-[13.5px] tabular-nums">{owedLabel(row.balance)}</span>}
                  onClick={() => open(row)}
                />
              ))}
            </div>
          ) : (
            <PressTable
              columns={[{ label: "Name" }, { label: "Phone" }, { label: "Balance", number: true }]}
              rows={list.rows.map((row) => ({ key: row.id, open: () => open(row), cells: [row.name, row.phone ?? "—", owedLabel(row.balance)] }))}
            />
          )}
          {list.rows.length < list.total && <More onClick={() => void more()} />}
        </>
      )}
    </>
  );
}
