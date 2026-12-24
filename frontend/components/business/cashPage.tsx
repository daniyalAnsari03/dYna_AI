"use client";

import { useState } from "react";
import type { MyBusiness } from "@/lib/business";
import { useStockVersion } from "@/lib/businessChats";
import { openDialog } from "@/lib/businessDialogs";
import { getBalances, getCashBook, hasCash, hasExpenses, listExpenses, PLACE, type Balances, type Expense } from "@/lib/businessMoney";
import { dayLabel, daysAgo, today } from "@/lib/businessSales";
import { amount } from "@/lib/businessWork";
import { useIsPhone } from "@/lib/useIsPhone";
import { DataTable, Tiles } from "./DataView";
import { Empty, Filter, Head, Lines, More, PERIODS, PressTable, TOGGLE, usePages } from "./listParts";
import { BOX, ErrorLine, IconBox, Pill, Row } from "./parts";
import { useLoaded } from "./useLoaded";
import { Leave, WithBusiness } from "./WithBusiness";

/** Where the money is, what came and went, and what was spent. */

export const CashPage = () => (
  <WithBusiness>{(business) => (hasCash(business) || hasExpenses(business) ? <Cash business={business} /> : <Leave />)}</WithBusiness>
);

const LISTS = [
  { key: "book", label: "Cash book" },
  { key: "expenses", label: "Expenses" },
] as const;
type Period = (typeof PERIODS)[number]["key"];

function Cash({ business }: { business: MyBusiness }) {
  const [cash, spending] = [hasCash(business), hasExpenses(business)];
  const [list, setList] = useState<(typeof LISTS)[number]["key"]>(cash ? "book" : "expenses");
  const version = useStockVersion();
  const { data: balances, error } = useLoaded(`balances-${cash}-${version}`, async () => (cash ? getBalances() : null));
  const { currency } = business.shop;
  return (
    <>
      <Head
        title="Cash & expenses"
        button={spending ? "New expense" : "Close the day"}
        onClick={() => openDialog(spending ? { kind: "expense-form" } : { kind: "count-money", closing: true })}
      />
      <ErrorLine>{error}</ErrorLine>
      {balances !== null && <Places balances={balances} currency={currency} />}
      <div className="flex shrink-0 flex-wrap items-center gap-2.5">
        {cash && spending && LISTS.map((item) => (
          <button key={item.key} type="button" aria-pressed={item.key === list} onClick={() => setList(item.key)} className={`${TOGGLE} ${item.key === list ? "!bg-sel" : ""}`}>
            {item.label}
          </button>
        ))}
        {cash && (
          <span className="ml-auto flex gap-2.5 max-lg:hidden">
            {spending && (
              <button type="button" onClick={() => openDialog({ kind: "count-money", closing: true })} className={TOGGLE}>
                Close the day
              </button>
            )}
            <button type="button" onClick={() => openDialog({ kind: "add-money" })} className={TOGGLE}>
              More
            </button>
          </span>
        )}
      </div>
      {list === "book" ? <Book currency={currency} balances={balances} /> : <Expenses currency={currency} />}
    </>
  );
}

/** Cash always, the others as soon as money went through them. */
function Places({ balances, currency }: { balances: Balances; currency: string }) {
  const shown = balances.accounts.filter((account) => account.method === "cash" || account.used || account.last_count !== null);
  return (
    <Tiles
      tiles={shown.map((account) => ({
        label: PLACE[account.method],
        value: account.balance === null ? "Not known" : `${amount(account.balance)} ${currency}`,
        note: account.last_count !== null ? `Counted ${dayLabel(account.last_count.day)}` : account.method === "cash" ? "Close the day once to start" : "Set its balance to start",
      }))}
    />
  );
}

function Book({ currency, balances }: { currency: string; balances: Balances | null }) {
  const phone = useIsPhone();
  const version = useStockVersion();
  const [period, setPeriod] = useState<Period>("6");
  const [account, setAccount] = useState("all");
  const { data: book, error } = useLoaded(`book-${period}-${account}-${version}`, () => getCashBook(daysAgo(Number(period)), today(), account === "all" ? null : account));
  const places = [{ key: "all", label: "All accounts" }, ...(balances?.accounts ?? []).filter((row) => row.used || row.method === "cash").map((row) => ({ key: row.id, label: PLACE[row.method] }))];
  const ends = book !== null && book.accounts.length === 1 ? book.accounts[0]! : null;
  // the newest stand on top
  const rows = book === null ? [] : [...book.rows].reverse();
  const signed = (value: number) => `${value > 0 ? "+" : ""}${amount(value)}`;
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2.5">
        <Filter label="Time" value={period} options={PERIODS} onPick={setPeriod} />
        <Filter label="Account" value={places.some((place) => place.key === account) ? account : "all"} options={places} onPick={setAccount} />
        {ends !== null && ends.closing !== null && (
          <p className="ml-auto text-[13px] tabular-nums text-text-secondary max-lg:ml-0 max-lg:basis-full">
            {ends.opening !== null && `At the start ${amount(ends.opening)}, `}at the end {amount(ends.closing)} {currency}
          </p>
        )}
      </div>
      <ErrorLine>{error}</ErrorLine>
      {book === null ? (
        error === null && <Lines />
      ) : rows.length === 0 ? (
        <Empty icon="cash" text="No money came or went in this time." button={null} onClick={() => undefined} />
      ) : (
        <>
          {phone ? (
            <div className={`${BOX} shrink-0`}>
              {rows.map((row, index) => (
                <Row
                  key={index}
                  title={row.what}
                  sub={`${dayLabel(row.day)}, ${PLACE[row.method]}`}
                  right={
                    <span className="flex shrink-0 flex-col items-end gap-0.5 tabular-nums">
                      {row.amount !== 0 && signed(row.amount)}
                      {row.balance !== null && <span className="text-[12.5px] text-text-secondary">{amount(row.balance)}</span>}
                    </span>
                  }
                />
              ))}
            </div>
          ) : (
            <div className={`${BOX} shrink-0`}>
              <DataTable
                label="Cash book"
                columns={[
                  { label: "What", number: false }, { label: "Day", number: false }, ...(account === "all" ? [{ label: "Account", number: false }] : []),
                  { label: "In", number: true }, { label: "Out", number: true }, { label: "Balance", number: true },
                ]}
                rows={rows.map((row) => [
                  row.what, dayLabel(row.day), ...(account === "all" ? [PLACE[row.method]] : []),
                  row.amount > 0 ? amount(row.amount) : "—", row.amount < 0 ? amount(-row.amount) : "—", amount(row.balance),
                ])}
              />
            </div>
          )}
          {book.total > rows.length && (
            <p className="text-[12.5px] text-text-secondary">
              The newest {rows.length} of {book.total} entries
            </p>
          )}
        </>
      )}
    </>
  );
}

function Expenses({ currency }: { currency: string }) {
  const phone = useIsPhone();
  const [period, setPeriod] = useState<Period>("29");
  const [kind, setKind] = useState("");
  const { list, shown, error, more } = usePages<Expense, Awaited<ReturnType<typeof listExpenses>>>(
    JSON.stringify([period, kind]),
    (offset) => listExpenses({ from: daysAgo(Number(period)), to: today(), category: kind || null, offset }),
    (row) => row.no,
  );
  const open = (expense: Expense) => openDialog({ kind: "expense", expense });
  const kinds = [{ key: "", label: "All kinds" }, ...(list?.used ?? []).map((name) => ({ key: name, label: name }))];
  const nothingYet = list !== null && list.used.length === 0;
  return (
    <>
      {!nothingYet && (
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <Filter label="Time" value={period} options={PERIODS} onPick={setPeriod} />
          <Filter label="Kind" value={kinds.some((item) => item.key === kind) ? kind : ""} options={kinds} onPick={setKind} />
          {list !== null && list.total > 0 && (
            <p className="ml-auto text-[13px] tabular-nums text-text-secondary max-lg:ml-0 max-lg:basis-full">
              Total {amount(list.sum)} {currency}
            </p>
          )}
        </div>
      )}
      <ErrorLine>{error}</ErrorLine>
      {list === null ? (
        error === null && <Lines />
      ) : list.total === 0 ? (
        <Empty
          icon="cash"
          text={nothingYet ? "No expenses yet. Enter rent, electricity, tea and the like, so that your profit is right." : "No expense was found for this choice."}
          button={nothingYet || shown === JSON.stringify([period, ""]) ? "New expense" : null}
          onClick={() => openDialog({ kind: "expense-form" })}
        />
      ) : (
        <>
          {phone ? (
            <div className={`${BOX} shrink-0`}>
              {list.rows.map((row) => (
                <Row
                  key={row.no}
                  left={<IconBox name="cash" />}
                  title={row.category}
                  sub={`${row.no}, ${dayLabel(row.day)}${row.note === null ? "" : `, ${row.note}`}`}
                  right={
                    <span className="flex shrink-0 flex-col items-end gap-1 tabular-nums">
                      {amount(row.amount)}
                      {row.cancelled && <Pill tone="bad">Cancelled</Pill>}
                    </span>
                  }
                  onClick={() => open(row)}
                />
              ))}
            </div>
          ) : (
            <PressTable
              columns={[{ label: "Number" }, { label: "Day" }, { label: "What for" }, { label: "Note" }, { label: "Paid by" }, { label: "Amount", number: true }, { label: "State", number: true }]}
              rows={list.rows.map((row) => ({
                key: row.no,
                open: () => open(row),
                cells: [
                  row.no,
                  <span key="day" className="whitespace-nowrap">{dayLabel(row.day)}</span>,
                  row.category,
                  <span key="note" className="text-text-secondary">{row.note ?? "—"}</span>,
                  PLACE[row.method],
                  amount(row.amount),
                  row.cancelled ? <Pill key="state" tone="bad">Cancelled</Pill> : null,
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
