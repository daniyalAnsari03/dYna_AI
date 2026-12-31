"use client";

import { saidValue, t, tAt } from "@/lib/businessWords";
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
  { key: "book", get label() { return t("Cash book"); } },
  { key: "expenses", get label() { return t("Expenses"); } },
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
        title={t("Cash & expenses")}
        button={spending ? t("New expense") : t("Close the day")}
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
                {t("Close the day")}
              </button>
            )}
            <button type="button" onClick={() => openDialog({ kind: "add-money" })} className={TOGGLE}>
              {t("More")}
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
        value: account.balance === null ? t("Not set") : `${amount(account.balance)} ${currency}`,
        note: account.last_count !== null ? t`Counted ${dayLabel(account.last_count.day)}` : account.method === "cash" ? t("Count the cash once to start") : t("Write its money to start"),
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
  const places = [{ key: "all", label: t("All accounts") }, ...(balances?.accounts ?? []).filter((row) => row.used || row.method === "cash").map((row) => ({ key: row.id, label: PLACE[row.method] }))];
  const ends = book !== null && book.accounts.length === 1 ? book.accounts[0]! : null;
  // the newest stand on top
  const rows = book === null ? [] : [...book.rows].reverse();
  const signed = (value: number) => `${value > 0 ? "+" : ""}${amount(value)}`;
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2.5">
        <Filter label={t("Time")} value={period} options={PERIODS} onPick={setPeriod} />
        <Filter label={t("Account")} value={places.some((place) => place.key === account) ? account : "all"} options={places} onPick={setAccount} />
        {ends !== null && ends.closing !== null && (
          <p className="ml-auto text-[13px] tabular-nums text-text-secondary max-lg:ml-0 max-lg:basis-full">
            {ends.opening !== null && t`Start ${amount(ends.opening)}, `}{t("end")}{" "}{amount(ends.closing)} {currency}
          </p>
        )}
      </div>
      <ErrorLine>{error}</ErrorLine>
      {book === null ? (
        error === null && <Lines />
      ) : rows.length === 0 ? (
        <Empty icon="cash" text={t("No money came in or went out in these days.")} button={null} onClick={() => undefined} />
      ) : (
        <>
          {phone ? (
            <div className={`${BOX} shrink-0`}>
              {rows.map((row, index) => (
                <Row
                  key={index}
                  title={saidValue("What", row.what)}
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
                label={t("Cash book")}
                columns={[
                  { label: t("What"), number: false }, { label: t("Day"), number: false }, ...(account === "all" ? [{ label: t("Account"), number: false }] : []),
                  { label: t("In"), number: true }, { label: t("Out"), number: true }, { label: t("Balance"), number: true },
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
              {t("The newest")}{" "}{rows.length}{" "}{t("of")}{" "}{book.total}{" "}{t("entries")}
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
  const kinds = [{ key: "", label: t("All types") }, ...(list?.used ?? []).map((name) => ({ key: name, label: name }))];
  const nothingYet = list !== null && list.used.length === 0;
  return (
    <>
      {!nothingYet && (
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <Filter label={t("Time")} value={period} options={PERIODS} onPick={setPeriod} />
          <Filter label={t("Type")} value={kinds.some((item) => item.key === kind) ? kind : ""} options={kinds} onPick={setKind} />
          {list !== null && list.total > 0 && (
            <p className="ml-auto text-[13px] tabular-nums text-text-secondary max-lg:ml-0 max-lg:basis-full">
              {t("Total")}{" "}{amount(list.sum)} {currency}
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
          text={nothingYet ? t("No expenses yet. Write rent, light bill, tea and so on. Then your profit will be right.") : t("No expense found.")}
          button={nothingYet || shown === JSON.stringify([period, ""]) ? t("New expense") : null}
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
                      {row.cancelled && <Pill tone="bad">{t("Cancelled")}</Pill>}
                    </span>
                  }
                  onClick={() => open(row)}
                />
              ))}
            </div>
          ) : (
            <PressTable
              columns={[{ label: t("Number") }, { label: tAt("Day", "list") }, { label: t("What for") }, { label: t("Note") }, { label: t("Paid by") }, { label: t("Amount"), number: true }, { label: t("State"), number: true }]}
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
                  row.cancelled ? <Pill key="state" tone="bad">{t("Cancelled")}</Pill> : null,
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
