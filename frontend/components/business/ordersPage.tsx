"use client";

import { useState, type ReactNode } from "react";
import type { IconName } from "@/components/ui/icons";
import { leads, type MyBusiness } from "@/lib/business";
import { useStockVersion } from "@/lib/businessChats";
import { openDialog, type BusinessDialogState } from "@/lib/businessDialogs";
import { goodsText, hasAreas, listAreas, listOrders, listRates, quotes, takesOrders, type OrderKind, type OrderList, type OrderRow, type OrderState } from "@/lib/businessOrders";
import { dayLabel } from "@/lib/businessSales";
import { amount } from "@/lib/businessWork";
import { useIsPhone } from "@/lib/useIsPhone";
import { Empty, Filter, Head, Lines, More, PressTable, TOGGLE, usePages } from "./listParts";
import { OrderPill } from "./OrderForms";
import { BOX, ErrorLine, IconBox, Row } from "./parts";
import { useLoaded } from "./useLoaded";
import { Leave, WithBusiness } from "./WithBusiness";

/** Goods for another day, prices in writing, special prices, and who looks after which area. */

export const OrdersPage = () => (
  <WithBusiness>{(business) => (tabsOf(business).length > 0 ? <Orders business={business} /> : <Leave />)}</WithBusiness>
);

type Tab = { key: "orders" | "quotations" | "rates" | "areas"; label: string; button: string | null; add: BusinessDialogState };

/** Only the sections that are on, and only what the role may open. */
export function tabsOf(business: MyBusiness): Tab[] {
  const leader = leads(business);
  return [
    ...(takesOrders(business) ? [{ key: "orders", label: "Orders", button: "New order", add: { kind: "new-order", paper: "order", person: null, from: null } } as const] : []),
    ...(quotes(business)
      ? ([
          { key: "quotations", label: "Quotations", button: "New quotation", add: { kind: "new-order", paper: "quotation", person: null, from: null } },
          { key: "rates", label: "Price lists", button: leader ? "New price list" : null, add: { kind: "rates-form", list: null } },
        ] as const)
      : []),
    ...(hasAreas(business) ? [{ key: "areas", label: "Areas", button: "New area", add: { kind: "area-form", area: null } } as const] : []),
  ];
}

function Orders({ business }: { business: MyBusiness }) {
  const tabs = tabsOf(business);
  const [picked, setPicked] = useState<Tab["key"]>(tabs[0]!.key);
  const tab = tabs.find((item) => item.key === picked) ?? tabs[0]!;
  const add = () => openDialog(tab.add);
  const { currency } = business.shop;
  const switcher = tabs.length > 1 && tabs.map((item) => (
    <button key={item.key} type="button" aria-pressed={item.key === tab.key} onClick={() => setPicked(item.key)} className={`${TOGGLE} ${item.key === tab.key ? "!bg-sel" : ""}`}>
      {item.label}
    </button>
  ));
  return (
    <>
      <Head title={tabs[0]!.key === "areas" ? "Areas" : "Orders & quotations"} button={tab.button} onClick={add} />
      {tab.key === "orders" && <Papers key="order" kind="order" switcher={switcher} currency={currency} onAdd={add} />}
      {tab.key === "quotations" && <Papers key="quotation" kind="quotation" switcher={switcher} currency={currency} onAdd={add} />}
      {tab.key === "rates" && <Rates switcher={switcher} leader={leads(business)} onAdd={add} />}
      {tab.key === "areas" && <Areas switcher={switcher} currency={currency} onAdd={add} />}
    </>
  );
}

const Bar = ({ children }: { children: ReactNode }) => <div className="flex shrink-0 flex-wrap items-center gap-2.5 empty:hidden">{children}</div>;

const STATES: readonly { key: OrderState | "all"; label: string }[] = [
  { key: "open", label: "Open" },
  { key: "delivered", label: "Delivered" },
  { key: "cancelled", label: "Cancelled" },
  { key: "all", label: "All orders" },
];

type Common = { switcher: ReactNode; onAdd: () => void };
function Papers({ kind, switcher, currency, onAdd }: Common & { kind: OrderKind; currency: string }) {
  const phone = useIsPhone();
  const isOrder = kind === "order";
  const [state, setState] = useState<OrderState | "all">(isOrder ? "open" : "all");
  const { list, shown, error, more } = usePages<OrderRow, OrderList>(`${kind}-${state}`, (offset) => listOrders({ kind, state, offset }), (row) => row.no);
  const open = (row: OrderRow) => openDialog({ kind: "order", paper: kind, no: row.no });
  const nameOf = (row: OrderRow) => row.person ?? "Without a name";
  const first = isOrder ? shown === "order-open" || shown === "order-all" : true;
  return (
    <>
      <Bar>
        {switcher}
        {isOrder && <Filter label="State" value={state} options={STATES} onPick={setState} />}
        {list !== null && list.total > 0 && isOrder && (
          <p className="ml-auto text-[13px] tabular-nums text-text-secondary max-lg:ml-0 max-lg:basis-full">
            Total {amount(list.sum)} {currency}
            {state === "open" && list.due > 0 && `, ${list.due} due today or late`}
          </p>
        )}
      </Bar>
      <ErrorLine>{error}</ErrorLine>
      {list === null ? (
        error === null && <Lines />
      ) : list.total === 0 ? (
        <Empty
          icon={isOrder ? "truck" : "file"}
          text={!first ? "No order was found for this choice." : isOrder ? "No open orders. Write one here when a customer wants goods for another day." : "No quotations yet. Write one when a customer asks for your prices on paper."}
          button={first ? (isOrder ? "New order" : "New quotation") : null}
          onClick={onAdd}
        />
      ) : (
        <>
          {phone ? (
            <div className={`${BOX} shrink-0`}>
              {list.rows.map((row) => (
                <Row
                  key={row.no}
                  left={<IconBox name={isOrder ? "truck" : "file"} />}
                  title={nameOf(row)}
                  sub={`${row.no}, ${goodsText(row, 1)}${row.for_day === null ? "" : `, ${isOrder ? "for" : "until"} ${dayLabel(row.for_day)}`}`}
                  right={
                    <span className="flex shrink-0 flex-col items-end gap-1 tabular-nums">
                      {amount(row.total)}
                      <OrderPill order={row} />
                    </span>
                  }
                  onClick={() => open(row)}
                />
              ))}
            </div>
          ) : (
            <PressTable
              columns={[
                { label: "Number" }, { label: "Day" }, { label: "Customer" }, { label: "Goods" }, { label: isOrder ? "Wanted on" : "Valid until" },
                { label: "Total", number: true }, { label: "State", number: true },
              ]}
              rows={list.rows.map((row) => ({
                key: row.no,
                open: () => open(row),
                cells: [
                  row.no,
                  <span key="day" className="whitespace-nowrap">{dayLabel(row.day)}</span>,
                  nameOf(row),
                  <span key="goods" className="text-text-secondary">{goodsText(row)}</span>,
                  <span key="for" className="whitespace-nowrap">{row.for_day === null ? "—" : dayLabel(row.for_day)}</span>,
                  amount(row.total),
                  <OrderPill key="state" order={row} />,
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

/** A short list without pages: rows on a phone, a table on a computer. */
function Short<T>({ rows, icon, columns, cells, title, sub, right, idOf, open }: {
  rows: readonly T[];
  icon: IconName;
  columns: { label: string; number?: boolean }[];
  cells: (row: T) => ReactNode[];
  title: (row: T) => string;
  sub: (row: T) => string;
  right: (row: T) => string;
  idOf: (row: T) => string;
  open: (row: T) => void;
}) {
  const phone = useIsPhone();
  if (!phone) return <PressTable columns={columns} rows={rows.map((row) => ({ key: idOf(row), open: () => open(row), cells: cells(row) }))} />;
  return (
    <div className={`${BOX} shrink-0`}>
      {rows.map((row) => (
        <Row key={idOf(row)} left={<IconBox name={icon} />} title={title(row)} sub={sub(row)} right={<span className="shrink-0 text-right text-[13.5px] tabular-nums">{right(row)}</span>} onClick={() => open(row)} />
      ))}
    </div>
  );
}

const many = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function Rates({ switcher, leader, onAdd }: Common & { leader: boolean }) {
  const { data, error } = useLoaded(`rates-${useStockVersion()}`, listRates);
  return (
    <>
      <Bar>{switcher}</Bar>
      <ErrorLine>{error}</ErrorLine>
      {data === null ? (
        error === null && <Lines />
      ) : data.rows.length === 0 ? (
        <Empty
          icon="file"
          text={leader ? "No price lists yet. Make one for a customer who always gets special prices; new sales then use them." : "No price lists yet. The owner or a manager makes them."}
          button={leader ? "New price list" : null}
          onClick={onAdd}
        />
      ) : (
        <Short
          rows={data.rows}
          icon="file"
          columns={[{ label: "Name" }, { label: "Prices", number: true }, { label: "Customers", number: true }]}
          cells={(row) => [row.name, row.prices, row.customers]}
          title={(row) => row.name}
          sub={(row) => many(row.customers, "customer")}
          right={(row) => many(row.prices, "price")}
          idOf={(row) => row.id}
          open={(row) => openDialog({ kind: "rates", id: row.id, name: row.name })}
        />
      )}
    </>
  );
}

function Areas({ switcher, currency, onAdd }: Common & { currency: string }) {
  const { data: areas, error } = useLoaded(`areas-${useStockVersion()}`, listAreas);
  return (
    <>
      <Bar>{switcher}</Bar>
      <ErrorLine>{error}</ErrorLine>
      {areas === null ? (
        error === null && <Lines />
      ) : areas.rows.length === 0 ? (
        <Empty icon="users" text="No areas yet. Make one and choose who looks after it, or write an area at a customer." button="New area" onClick={onAdd} />
      ) : (
        <AreaRows areas={areas} currency={currency} />
      )}
    </>
  );
}

function AreaRows({ areas, currency }: { areas: Awaited<ReturnType<typeof listAreas>>; currency: string }) {
  return (
    <>
      <Short
        rows={areas.rows}
        icon="users"
        columns={[{ label: "Area" }, { label: "Looked after by" }, { label: "Customers", number: true }, { label: "To collect", number: true }]}
        cells={(row) => [row.name, row.seller ?? "—", row.customers, amount(row.owed)]}
        title={(row) => row.name}
        sub={(row) => [row.seller, many(row.customers, "customer")].filter(Boolean).join(", ")}
        right={(row) => amount(row.owed)}
        idOf={(row) => row.name}
        open={(area) => openDialog({ kind: "area-form", area })}
      />
      <p className="text-[12.5px] text-text-secondary">
        Amounts in {currency}
        {areas.without > 0 && `. ${many(areas.without, "customer")} without an area`}
      </p>
    </>
  );
}
