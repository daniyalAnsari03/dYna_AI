"use client";

import { useState } from "react";
import Icon from "@/components/ui/icons";
import type { Kind } from "@/lib/business";
import { useStockVersion } from "@/lib/businessChats";
import { closeDialog, openDialog } from "@/lib/businessDialogs";
import {
  checkOrder,
  checkRates,
  checkStatus,
  downloadOrder,
  getOrder,
  getRates,
  listAreas,
  orderPill,
  saveArea,
  type Area,
  type Order,
  type OrderForm as OrderBody,
  type OrderKind,
  type RateItem,
  type RateList,
} from "@/lib/businessOrders";
import { dayLabel, listCustomers, today, type Customer, type Method } from "@/lib/businessSales";
import { amount, listProducts, typedNumber, type Product } from "@/lib/businessWork";
import { CheckedForm, useChecked } from "./CheckedCard";
import { Facts } from "./CustomerDialogs";
import { DataTable } from "./DataView";
import { ChoiceField, EXAMPLE, NumberField, TextField, useSaver } from "./forms";
import { BOX, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Pill, Row } from "./parts";
import { PdfButton } from "./SaleDetails";
import { balanceLabel, CustomerField, DayField, Finder, LinesField, MethodField, personLine, readLines, saleNumber, useSpecials, type Line, type PriceKind } from "./SaleForms";
import { useLoaded } from "./useLoaded";

/** Orders, quotations, price lists and areas: the dialogs. */

type Busy = { busy: boolean; setBusy: (busy: boolean) => void };
const Waiting = ({ error }: { error: string | null }) => (error === null ? <p role="status" className="text-text-secondary">Loading…</p> : <ErrorLine>{error}</ErrorLine>);

export function OrderPill({ order }: { order: Parameters<typeof orderPill>[0] }) {
  const pill = orderPill(order, today());
  return pill === null ? null : <Pill tone={pill.bad ? "bad" : "plain"}>{pill.text}</Pill>;
}

// ---------------------------------------------------------------- one order

export function OrderDetails({ paper, no, leader, orders, currency }: { paper: OrderKind; no: number; leader: boolean; orders: boolean; currency: string }) {
  const { data: order, error } = useLoaded(`${paper}-${no}-${useStockVersion()}`, () => getOrder(paper, no));
  if (order === null) return <Waiting error={error} />;
  const discounted = order.items.some((item) => item.discount > 0);
  const facts: [string, string][] = [
    ["Day", dayLabel(order.day)],
    ["Customer", order.person?.name ?? "Without a name"],
    ...(order.for_day === null ? [] : [[paper === "order" ? "Wanted on" : "Valid until", dayLabel(order.for_day)] as [string, string]]),
    ["Total", amount(order.total)],
    ...(order.note === null ? [] : [["Note", order.note] as [string, string]]),
    ["By", order.by],
    ...(order.closed_by === null ? [] : [[order.state === "delivered" ? "Delivered by" : "Cancelled by", order.closed_by] as [string, string]]),
  ];
  const open = paper === "order" && order.state === "open" && leader;
  const taken = paper === "quotation" && orders;
  return (
    <>
      <div className="flex shrink-0 empty:hidden">
        <OrderPill order={order} />
      </div>
      <div className={`${BOX} shrink-0`}>
        <DataTable
          label="Products"
          columns={[
            { label: "Product", number: false }, { label: "Quantity", number: true }, { label: "Price", number: true },
            ...(discounted ? [{ label: "Discount", number: true }] : []), { label: "Amount", number: true },
          ]}
          rows={order.items.map((item) => [
            item.name, `${amount(item.qty)} ${item.unit}`, amount(item.price), ...(discounted ? [item.discount > 0 ? amount(item.discount) : "—"] : []), amount(item.net),
          ])}
        />
      </div>
      <Facts rows={facts} />
      <p className="px-0.5 text-[12.5px] text-text-secondary">Amounts in {currency}</p>
      {open && (
        <button type="button" onClick={() => openDialog({ kind: "order-status", order, status: "delivered" })} className={`${MAIN_BTN} shrink-0`}>
          Deliver
        </button>
      )}
      {taken && (
        <button type="button" onClick={() => openDialog({ kind: "new-order", paper: "order", person: order.person, from: order })} className={`${MAIN_BTN} shrink-0`}>
          Take as an order
        </button>
      )}
      <PdfButton label="Download PDF" run={() => downloadOrder(paper, order.no)} className={`${open || taken ? GHOST_BTN : MAIN_BTN} shrink-0`} />
      {(open || order.sale_no !== null) && (
        <div className={`${BOX} shrink-0`}>
          {order.sale_no !== null && <Row left={<IconBox name="sale" />} title={`Open sale ${order.sale_no}`} sub="The bill, returns and payments" onClick={() => openDialog({ kind: "sale", no: order.sale_no! })} />}
          {open && (
            <Row left={<IconBox name="close" />} title={<span className="text-bad">Cancel the order</span>} sub="The customer does not want it" onClick={() => openDialog({ kind: "order-status", order, status: "cancelled" })} />
          )}
        </div>
      )}
    </>
  );
}

const savedNumber = (saved: string | null) => Number(/^Saved\. This is (?:order|quotation) (\d+)\.$/.exec(saved ?? "")?.[1] ?? Number.NaN);

/** A new order or quotation; from a quotation its lines and prices are there already. */
export function OrderForm({
  paper,
  person,
  from,
  shopKind,
  customers,
  currency,
  busy,
  setBusy,
}: Busy & { paper: OrderKind; person: Customer | null; from: Order | null; shopKind: Kind; customers: boolean; currency: string }) {
  // the products as they are now, for their units and stock
  const { data: products, error } = useLoaded(`order-from-${from?.no ?? 0}`, async () => {
    const found = await Promise.all((from?.items ?? []).map(async (item) => (await listProducts({ filter: "all", query: item.name, category: null, offset: 0 })).rows.find((row) => row.id === item.product_id)));
    return found.filter((row) => row !== undefined);
  });
  if (products === null) return <Waiting error={error} />;
  const lines = (from?.items ?? []).flatMap((item): Line[] => {
    const product = products.find((row) => row.id === item.product_id);
    return product === undefined ? [] : [{ product, qty: String(item.qty), unit: item.unit, price: String(item.price), discount: item.discount || null }];
  });
  const gone = (from?.items ?? []).filter((item) => !products.some((row) => row.id === item.product_id)).map((item) => item.name);
  return (
    <OrderFields
      paper={paper}
      person={person}
      first={lines}
      gone={gone}
      kind={from?.price_kind ?? (shopKind === "wholesale" ? "wholesale" : "retail")}
      both={shopKind === "both"}
      customers={customers}
      currency={currency}
      busy={busy}
      setBusy={setBusy}
    />
  );
}

function OrderFields({
  paper,
  person,
  first,
  gone,
  kind: firstKind,
  both,
  customers,
  busy,
  setBusy,
}: Busy & { paper: OrderKind; person: Customer | null; first: Line[]; gone: string[]; kind: PriceKind; both: boolean; customers: boolean; currency: string }) {
  const [customer, setCustomer] = useState<Customer | null>(person);
  const [kind, setKind] = useState<PriceKind>(firstKind);
  const [lines, setLines] = useState<Line[]>(first);
  const [forDay, setForDay] = useState("");
  const [note, setNote] = useState("");
  const special = useSpecials(customer);
  const checked = useChecked(setBusy, (card) => {
    const no = savedNumber(card.saved);
    if (Number.isNaN(no)) closeDialog();
    else openDialog({ kind: "order", paper, no });
  });

  const submit = () => {
    if (paper === "order" && customer === null) return checked.setError("Choose the customer of the order.");
    const read = readLines(lines, kind, special);
    if ("mistake" in read) return checked.setError(read.mistake);
    if (forDay !== "" && forDay < today()) return checked.setError("This day is already over.");
    const form: OrderBody = { kind: paper, person_id: customer?.id ?? null, price_kind: kind, items: read.items, for_day: forDay || null, date: today(), note: note.trim() || null };
    void checked.check((id) => checkOrder(id, form));
  };
  return (
    <CheckedForm checked={checked} busy={busy} onCheck={submit}>
      {gone.length > 0 && <p className="leading-[1.5] text-text-secondary">No longer in the shop, so not in this order: {gone.join(", ")}</p>}
      {(customers || paper === "order") && <CustomerField customer={customer} label={paper === "order" ? "Customer" : "Customer (may stay empty)"} onPick={setCustomer} />}
      <LinesField lines={lines} setLines={setLines} kind={kind} special={special} onPick={() => checked.setError(null)} />
      <div className="flex gap-3">
        {both && (
          <ChoiceField
            label="Prices"
            value={kind === "retail" ? "Retail" : "Wholesale"}
            choices={(["retail", "wholesale"] as const).map((item) => ({ label: item === "retail" ? "Retail" : "Wholesale", on: item === kind, pick: () => setKind(item) }))}
          />
        )}
        <DayField label={paper === "order" ? "Wanted on" : "Valid until"} value={forDay} onChange={setForDay} />
      </div>
      <TextField label="Note" value={note} maxLength={300} placeholder={EXAMPLE} onChange={setNote} />
      {paper === "order" && <p className="text-[12.5px] leading-[1.45] text-text-secondary">Stock and balance change only when the order is delivered.</p>}
    </CheckedForm>
  );
}

export function OrderStatusForm({ order, status, currency, busy, setBusy }: Busy & { order: Order; status: "delivered" | "cancelled"; currency: string }) {
  const [part, setPart] = useState(false);
  const [paid, setPaid] = useState("");
  const [method, setMethod] = useState<Method>("cash");
  const checked = useChecked(setBusy, (card) => {
    const no = saleNumber(card.saved);
    openDialog(Number.isNaN(no) ? { kind: "order", paper: "order", no: order.no } : { kind: "sale", no });
  });
  if (status === "cancelled") {
    return (
      <CheckedForm checked={checked} busy={busy} saveLabel="Cancel this order" onCheck={() => void checked.check((id) => checkStatus(id, order.no, { status, paid: 0, method: null, date: today() }))}>
        <p className="leading-[1.5] text-text-secondary">Stock and balance stay as they are. The order stays in the list as cancelled.</p>
      </CheckedForm>
    );
  }
  const submit = () => {
    const sum = part ? (typedNumber(paid) ?? 0) : null;
    if (Number.isNaN(sum)) return checked.setError("Paid now: write only a number.");
    void checked.check((id) => checkStatus(id, order.no, { status, paid: sum, method: sum === 0 ? null : method, date: today() }));
  };
  return (
    <CheckedForm checked={checked} busy={busy} saveLabel="Deliver" onCheck={submit}>
      <p className="leading-[1.5] text-text-secondary">
        {order.person?.name} gets the goods for <span className="font-medium text-text">{amount(order.total)} {currency}</span>. The order becomes a sale.
      </p>
      <div className="flex gap-3">
        <ChoiceField
          label="Payment"
          value={part ? "On credit" : "Paid in full"}
          choices={[
            { label: "Paid in full", on: !part, pick: () => setPart(false) },
            { label: "On credit", hint: "Pays nothing or a part now", on: part, pick: () => setPart(true) },
          ]}
        />
        <MethodField value={method} onPick={setMethod} />
      </div>
      {part && <NumberField label="Paid now" value={paid} after={currency} onChange={setPaid} />}
    </CheckedForm>
  );
}

// ---------------------------------------------------------------- price lists

export function RatesDetails({ id, leader, currency }: { id: string; leader: boolean; currency: string }) {
  const { data: list, error } = useLoaded(`${id}-${useStockVersion()}`, () => getRates(id));
  if (list === null) return <Waiting error={error} />;
  return (
    <>
      <p className="leading-[1.5]">
        <span className="text-text-secondary">For </span>
        {list.people.length === 0 ? "nobody yet" : list.people.map((person) => person.name).join(", ")}
      </p>
      <div className={`${BOX} shrink-0`}>
        <DataTable
          label={`Prices of ${list.name}`}
          columns={[{ label: "Product", number: false }, { label: "Special", number: true }, { label: "Retail", number: true }, { label: "Wholesale", number: true }]}
          rows={list.items.map((item) => [`${item.name} (${item.base_unit})`, amount(item.price), amount(item.retail), amount(item.wholesale)])}
        />
      </div>
      <p className="px-0.5 text-[12.5px] text-text-secondary">Amounts in {currency}</p>
      {leader && (
        <>
          <button type="button" onClick={() => openDialog({ kind: "rates-form", list })} className={`${MAIN_BTN} shrink-0`}>
            Edit
          </button>
          <div className={`${BOX} shrink-0`}>
            <Row left={<IconBox name="trash" />} title={<span className="text-bad">Take the list away</span>} sub="Its customers get the normal prices again" onClick={() => openDialog({ kind: "rates-remove", list })} />
          </div>
        </>
      )}
    </>
  );
}

type Priced = Pick<RateItem, "product_id" | "name" | "base_unit" | "retail" | "wholesale"> & { typed: string };

/** What was typed, as the server wants it, or what is wrong with it. */
export function readRates(name: string, items: readonly Priced[]): { items: { product_id: string; price: number }[] } | { mistake: string } {
  if (name.trim() === "") return { mistake: "Write the name of the price list." };
  if (items.length === 0) return { mistake: "Add at least one product." };
  const prices = [];
  for (const item of items) {
    const price = typedNumber(item.typed);
    if (price === null || Number.isNaN(price)) return { mistake: `${item.name}: write the special price as a number.` };
    prices.push({ product_id: item.product_id, price });
  }
  return { items: prices };
}

const CROSS = "ui-focus shrink-0 rounded p-1 text-text-secondary hover:text-text";

export function RatesForm({ list, currency, busy, setBusy }: Busy & { list: RateList | null; currency: string }) {
  const [name, setName] = useState(list?.name ?? "");
  const [people, setPeople] = useState<{ id: string; name: string }[]>(list?.people ?? []);
  const [items, setItems] = useState<Priced[]>(() => (list?.items ?? []).map((item) => ({ ...item, typed: String(item.price) })));
  const checked = useChecked(setBusy, closeDialog);
  const submit = () => {
    const read = readRates(name, items);
    if ("mistake" in read) return checked.setError(read.mistake);
    void checked.check((id) => checkRates(id, list, { name: name.trim(), person_ids: people.map((person) => person.id), items: read.items }));
  };
  return (
    <CheckedForm checked={checked} busy={busy} onCheck={submit}>
      <TextField label="Name" value={name} maxLength={60} placeholder={EXAMPLE} autoFocus={list === null} onChange={setName} />
      {people.length > 0 && (
        <div className={`${BOX} shrink-0`}>
          {people.map((person) => (
            <Row
              key={person.id}
              left={<IconBox name="users" />}
              title={person.name}
              right={
                <button type="button" aria-label={`Remove ${person.name}`} onClick={() => setPeople((now) => now.filter((row) => row.id !== person.id))} className={CROSS}>
                  <Icon name="close" size={17} />
                </button>
              }
            />
          ))}
        </div>
      )}
      <Finder<Customer>
        label={people.length === 0 ? "For which customer" : "Another customer"}
        find={async (query) => (await listCustomers({ query, owing: false, offset: 0, limit: 6 })).rows}
        row={(item) => ({ key: item.id, title: item.name, sub: personLine(item), right: item.rate_list?.name ?? "" })}
        onPick={({ id, name: who }) => setPeople((now) => (now.some((person) => person.id === id) ? now : [...now, { id, name: who }]))}
        none="No customer was found. Add the customer first."
      />
      {items.length > 0 && (
        <div className={`${BOX} shrink-0`}>
          {items.map((item) => (
            <div key={item.product_id} className="flex items-end gap-3 border-t border-row-line px-4 py-3.5 first:border-t-0">
              <p className="min-w-0 flex-1 self-center font-medium [overflow-wrap:anywhere]">
                {item.name}
                <span className="mt-0.5 block text-[12.5px] font-normal text-text-secondary">
                  Retail {amount(item.retail)}, wholesale {amount(item.wholesale)}
                </span>
              </p>
              <div className="w-[150px] max-lg:w-[128px]">
                <NumberField
                  label={`Per ${item.base_unit}`}
                  value={item.typed}
                  after={currency}
                  autoFocus={item.typed === ""}
                  onChange={(typed) => setItems((now) => now.map((row) => (row.product_id === item.product_id ? { ...row, typed } : row)))}
                />
              </div>
              <button type="button" aria-label={`Remove ${item.name}`} onClick={() => setItems((now) => now.filter((row) => row.product_id !== item.product_id))} className={`${CROSS} mb-2.5`}>
                <Icon name="close" size={17} />
              </button>
            </div>
          ))}
        </div>
      )}
      <Finder<Product>
        label={items.length === 0 ? "Product" : "Another product"}
        find={async (query) => (await listProducts({ filter: "all", query, category: null, offset: 0 })).rows.slice(0, 6)}
        row={(item) => ({ key: item.id, title: item.name, sub: `Wholesale ${amount(item.wholesale)}`, right: amount(item.retail) })}
        onPick={({ id, name: what, base_unit, retail, wholesale }) => {
          checked.setError(null);
          setItems((now) => (now.some((item) => item.product_id === id) ? now : [...now, { product_id: id, name: what, base_unit, retail, wholesale, typed: "" }]));
        }}
        none="No product was found."
      />
    </CheckedForm>
  );
}

export function RatesRemoveForm({ list, busy, setBusy }: Busy & { list: RateList }) {
  const checked = useChecked(setBusy, closeDialog);
  return (
    <CheckedForm checked={checked} busy={busy} saveLabel="Take it away" onCheck={() => void checked.check((id) => checkRates(id, list, { name: list.name, person_ids: [], items: [], remove: true }))}>
      <p className="leading-[1.5] text-text-secondary">New sales, orders and quotations use the normal prices again. What was sold stays as it is.</p>
    </CheckedForm>
  );
}

// ---------------------------------------------------------------- areas

export function AreaForm({ area, busy, setBusy }: Busy & { area: Area | null }) {
  const { data, error: unread } = useLoaded("area-members", listAreas);
  const members = data?.members ?? [];
  const [name, setName] = useState(area?.name ?? "");
  const [seller, setSeller] = useState(area?.seller_id ?? null);
  const { save, error, setError } = useSaver(setBusy);
  const body = { from: area?.name ?? null, name: name.trim(), seller_id: seller };
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        if (body.name === "") setError("Write the name of the area.");
        else void save(body, (id) => saveArea(id, body));
      }}
    >
      <TextField label="Name" value={name} maxLength={60} placeholder={EXAMPLE} autoFocus={area === null} onChange={setName} />
      <ChoiceField
        label="Looked after by"
        value={members.find((member) => member.user_id === seller)?.name ?? (seller === null ? "Nobody yet" : area?.seller)}
        choices={[{ user_id: null, name: "Nobody yet" }, ...members].map((member) => ({ label: member.name, on: member.user_id === seller, pick: () => setSeller(member.user_id) }))}
      />
      <p className="text-[12.5px] leading-[1.45] text-text-secondary">
        {area === null ? "Write the same name in the field Area of a customer." : area.customers > 0 ? `A new name is written to its customers too (${amount(area.customers)}). ${balanceLabel(area.owed)}.` : "No customer has this area yet."}
      </p>
      <ErrorLine>{error ?? unread}</ErrorLine>
      <button type="submit" disabled={busy} className={`${MAIN_BTN} w-full shrink-0`}>
        {busy ? "Saving…" : "Save"}
      </button>
    </form>
  );
}
