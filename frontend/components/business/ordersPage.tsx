"use client";

import { t, tAt } from "@/lib/businessWords";
import { useState, type ReactNode } from "react";
import { leads, type MyBusiness } from "@/lib/business";
import { useStockVersion } from "@/lib/businessChats";
import { openDialog, type BusinessDialogState } from "@/lib/businessDialogs";
import { goodsColours, goodsText, hasAreas, listAreas, listOrders, listRates, quotes, takesOrders, type OrderKind, type OrderList, type OrderRow, type OrderState } from "@/lib/businessOrders";
import { dayLabel } from "@/lib/businessSales";
import { amount } from "@/lib/businessWork";
import { useIsPhone } from "@/lib/useIsPhone";
import { Named } from "./DataView";
import { Bar, Empty, Filter, Head, Lines, More, PressTable, Short, TOGGLE, usePages } from "./listParts";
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
    ...(takesOrders(business) ? [{ key: "orders", label: t("Orders"), button: t("New order"), add: { kind: "new-order", paper: "order", person: null, from: null } } as const] : []),
    ...(quotes(business)
      ? ([
          { key: "quotations", label: t("Price offers"), button: t("New price offer"), add: { kind: "new-order", paper: "quotation", person: null, from: null } },
          { key: "rates", label: t("Price lists"), button: leader ? t("New price list") : null, add: { kind: "rates-form", list: null } },
        ] as const)
      : []),
    ...(hasAreas(business) ? [{ key: "areas", label: t("Areas"), button: t("New area"), add: { kind: "area-form", area: null } } as const] : []),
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
      <Head title={tabs[0]!.key === "areas" ? t("Areas") : t("Orders & price offers")} button={tab.button} onClick={add} />
      {tab.key === "orders" && <Papers key="order" kind="order" switcher={switcher} currency={currency} onAdd={add} />}
      {tab.key === "quotations" && <Papers key="quotation" kind="quotation" switcher={switcher} currency={currency} onAdd={add} />}
      {tab.key === "rates" && <Rates switcher={switcher} leader={leads(business)} onAdd={add} />}
      {tab.key === "areas" && <Areas switcher={switcher} currency={currency} onAdd={add} />}
    </>
  );
}

const STATES: readonly { key: OrderState | "all"; label: string }[] = [
  { key: "open", get label() { return t("Open"); } },
  { key: "delivered", get label() { return t("Delivered"); } },
  { key: "cancelled", get label() { return t("Cancelled"); } },
  { key: "all", get label() { return t("All orders"); } },
];

type Common = { switcher: ReactNode; onAdd: () => void };
function Papers({ kind, switcher, currency, onAdd }: Common & { kind: OrderKind; currency: string }) {
  const phone = useIsPhone();
  const isOrder = kind === "order";
  const [state, setState] = useState<OrderState | "all">(isOrder ? "open" : "all");
  const { list, shown, error, more } = usePages<OrderRow, OrderList>(`${kind}-${state}`, (offset) => listOrders({ kind, state, offset }), (row) => row.no);
  const open = (row: OrderRow) => openDialog({ kind: "order", paper: kind, no: row.no });
  const nameOf = (row: OrderRow) => row.person ?? t("Without a name");
  const first = isOrder ? shown === "order-open" || shown === "order-all" : true;
  return (
    <>
      <Bar>
        {switcher}
        {isOrder && <Filter label={t("State")} value={state} options={STATES} onPick={setState} />}
        {list !== null && list.total > 0 && isOrder && (
          <p className="ml-auto text-[13px] tabular-nums text-text-secondary max-lg:ml-0 max-lg:basis-full">
            {t("Total")}{" "}{amount(list.sum)} {currency}
            {state === "open" && list.due > 0 && t`, ${list.due} due today or late`}
          </p>
        )}
      </Bar>
      <ErrorLine>{error}</ErrorLine>
      {list === null ? (
        error === null && <Lines />
      ) : list.total === 0 ? (
        <Empty
          icon={isOrder ? "truck" : "file"}
          text={!first ? t("No order found.") : isOrder ? t("No orders to give. Write one when a customer wants goods on another day.") : t("No price offers yet. Make one when a customer wants your prices on paper.")}
          button={first ? (isOrder ? t("New order") : t("New price offer")) : null}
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
                  sub={<Named name={goodsText(row, 1)} colours={goodsColours(row)}>{`${row.no}, ${goodsText(row, 1)}${row.for_day === null ? "" : isOrder ? t`, for ${dayLabel(row.for_day)}` : t`, until ${dayLabel(row.for_day)}`}`}</Named>}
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
                { label: t("Number") }, { label: tAt("Day", "list") }, { label: t("Customer") }, { label: t("Goods") }, { label: isOrder ? t("Wanted on") : t("Valid until") },
                { label: t("Total"), number: true }, { label: t("State"), number: true },
              ]}
              rows={list.rows.map((row) => ({
                key: row.no,
                open: () => open(row),
                cells: [
                  row.no,
                  <span key="day" className="whitespace-nowrap">{dayLabel(row.day)}</span>,
                  nameOf(row),
                  <span key="goods" className="text-text-secondary"><Named name={goodsText(row)} colours={goodsColours(row)} /></span>,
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

const customers = (count: number) => (count === 1 ? t("1 customer") : t`${count} customers`);
const prices = (count: number) => (count === 1 ? t("1 price") : t`${count} prices`);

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
          text={leader ? t("No price lists yet. Make one for a customer who gets special prices.") : t("No price lists yet. The owner or a manager makes them.")}
          button={leader ? t("New price list") : null}
          onClick={onAdd}
        />
      ) : (
        <Short
          rows={data.rows}
          icon="file"
          columns={[{ label: t("Name") }, { label: t("Prices"), number: true }, { label: t("Customers"), number: true }]}
          cells={(row) => [row.name, row.prices, row.customers]}
          title={(row) => row.name}
          sub={(row) => customers(row.customers)}
          right={(row) => prices(row.prices)}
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
        <Empty icon="users" text={t("No areas yet. Make one, or write an area on a customer.")} button={t("New area")} onClick={onAdd} />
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
        columns={[{ label: t("Area") }, { label: t("Who takes care of it") }, { label: t("Customers"), number: true }, { label: t("Money to get"), number: true }]}
        cells={(row) => [row.name, row.seller ?? "—", row.customers, amount(row.owed)]}
        title={(row) => row.name}
        sub={(row) => [row.seller, customers(row.customers)].filter(Boolean).join(", ")}
        right={(row) => amount(row.owed)}
        idOf={(row) => row.name}
        open={(area) => openDialog({ kind: "area-form", area })}
      />
      <p className="text-[12.5px] text-text-secondary">
        {t("Amounts in")}{" "}{currency}
        {areas.without > 0 && t`. ${customers(areas.without)} without an area`}
      </p>
    </>
  );
}
