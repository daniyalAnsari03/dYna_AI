"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Icon, { type IconName } from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import type { MyBusiness } from "@/lib/business";
import { businessErrorMessage } from "@/lib/businessApi";
import { useStockVersion } from "@/lib/businessChats";
import { openDialog } from "@/lib/businessDialogs";
import { dayLabel, daysAgo, listCustomers, listSales, today, type Customer, type Page, type SaleRow, type SaleState } from "@/lib/businessSales";
import { amount } from "@/lib/businessWork";
import { useIsPhone } from "@/lib/useIsPhone";
import { BOX, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Row, TITLE } from "./parts";
import { StatePill } from "./SaleDetails";
import { balanceLabel, personLine } from "./SaleForms";
import { Leave, WithBusiness } from "./WithBusiness";

/** Sales and Customers: both are a list with a filter, one row opens its dialog. */

export const SalesPage = () => <WithBusiness>{(business) => <Sales business={business} />}</WithBusiness>;
export const CustomersPage = () => (
  <WithBusiness>{(business) => (business.shop.sections.includes("customers") ? <Customers business={business} /> : <Leave />)}</WithBusiness>
);

/** A list by pages; it loads again after every saved card and when the window comes to the front. */
function usePages<T, P extends Page<T>>(key: string, load: (offset: number) => Promise<P>, idOf: (row: T) => string | number) {
  const version = useStockVersion();
  const [state, setState] = useState<{ key: string; list: P } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const turn = useRef(0);
  const opened = useRef(false);
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });

  useEffect(() => {
    const read = async () => {
      turn.current += 1;
      const mine = turn.current;
      try {
        const list = await latest.current(0);
        if (mine !== turn.current) return;
        setState({ key, list });
        setError(null);
      } catch (reason) {
        if (mine === turn.current) setError(businessErrorMessage(reason));
      }
    };
    opened.current = false;
    void read();
    // a list that was opened further stays as long as it is
    const again = () => {
      if (!opened.current) void read();
    };
    window.addEventListener("focus", again);
    return () => {
      window.removeEventListener("focus", again);
      turn.current += 1;
    };
  }, [key, version]);

  const more = async () => {
    if (state === null) return;
    const mine = turn.current;
    try {
      const next = await load(state.list.rows.length);
      if (mine !== turn.current) return;
      opened.current = true;
      const have = new Set(state.list.rows.map(idOf));
      setState({ key: state.key, list: { ...next, rows: [...state.list.rows, ...next.rows.filter((row) => !have.has(idOf(row)))] } });
    } catch (reason) {
      if (mine === turn.current) setError(businessErrorMessage(reason));
    }
  };
  // while a new list loads, the one before stays on the screen
  return { list: state?.list ?? null, shown: state?.key ?? null, error, more };
}

const TOGGLE = `${GHOST_BTN} max-lg:!h-[38px] max-lg:!rounded-[19px] max-lg:!px-4 max-lg:!text-[14.5px]`;

function Head({ title, button, onClick }: { title: string; button: string | null; onClick: () => void }) {
  const phone = useIsPhone();
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2.5 max-lg:sr-only">
      <h1 className={`${TITLE} mr-auto`}>{title}</h1>
      {!phone && button !== null && (
        <button type="button" onClick={onClick} className={`${MAIN_BTN} !px-4`}>
          <Icon name="plus" size={16} strokeWidth={2} /> {button}
        </button>
      )}
    </div>
  );
}

function Filter<K extends string>({ label, value, options, onPick }: { label: string; value: K; options: readonly { key: K; label: string }[]; onPick: (key: K) => void }) {
  const text = options.find((item) => item.key === value)!.label;
  return (
    <PopMenu
      label={`${label}: ${text}`}
      width={200}
      triggerClassName={`ui-focus ${TOGGLE}`}
      items={options.map((item) => ({ label: item.label, checked: item.key === value, onSelect: () => onPick(item.key) }))}
    >
      <span className="truncate">{text}</span>
      <Icon name="chevronDown" size={14} />
    </PopMenu>
  );
}

function Empty({ icon, text, button, onClick }: { icon: IconName; text: string; button: string | null; onClick: () => void }) {
  return (
    <div className="m-auto flex max-w-[380px] flex-col items-center gap-3.5 pb-16 text-center">
      <IconBox name={icon} />
      <p className="leading-[1.5] text-text-secondary">{text}</p>
      {button !== null && (
        <button type="button" onClick={onClick} className={MAIN_BTN}>
          {button}
        </button>
      )}
    </div>
  );
}

const Lines = () => (
  <DelayedSkeleton>
    <div className="flex flex-col gap-2.5">
      <Skeleton className="h-9 w-full !rounded-[14px]" />
      <Skeleton className="h-[220px] w-full !rounded-[14px]" />
    </div>
  </DelayedSkeleton>
);

type Col = { label: string; number?: boolean };
/** Rows that open a dialog; the first cell is the button for the keyboard. */
function PressTable({ columns, rows }: { columns: readonly Col[]; rows: { key: string | number; open: () => void; cells: ReactNode[] }[] }) {
  const cell = (index: number) => `px-2.5 py-2 first:pl-[17px] last:pr-[17px] ${columns[index]!.number ? "text-right tabular-nums whitespace-nowrap" : "text-left [overflow-wrap:anywhere]"}`;
  return (
    <div className={`${BOX} shrink-0`}>
      <div className="chat-scrollbar overflow-x-auto">
        <table className="w-full border-collapse text-[14px]">
          <thead>
            <tr className="h-9 border-b border-card-line bg-card-strip text-[12.5px] text-text-secondary">
              {columns.map((column, index) => (
                <th key={column.label} scope="col" className={`font-medium ${cell(index)}`}>
                  {column.label === "State" ? <span className="sr-only">State</span> : column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.key}
                onClick={row.open}
                className="h-[43px] cursor-pointer border-t border-row-line transition-colors duration-150 first:border-t-0 focus-within:bg-card-strip hover:bg-card-strip"
              >
                {row.cells.map((value, index) => (
                  <td key={index} className={cell(index)}>
                    {index === 0 ? (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          row.open();
                        }}
                        className="text-left font-medium outline-none"
                      >
                        {value}
                      </button>
                    ) : (
                      value
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const More = ({ onClick }: { onClick: () => void }) => (
  <button type="button" onClick={onClick} className={`${GHOST_BTN} shrink-0 self-center`}>
    Show more
  </button>
);

// ---------------------------------------------------------------- sales

const PERIODS = [
  { key: "0", label: "Today" },
  { key: "6", label: "Last 7 days" },
  { key: "29", label: "Last 30 days" },
  { key: "364", label: "Last 12 months" },
] as const;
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
