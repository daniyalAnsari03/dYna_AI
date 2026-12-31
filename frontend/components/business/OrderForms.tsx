"use client";

import { t, tAt } from "@/lib/businessWords";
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
import { countOf, rateOf } from "@/lib/businessLines";
import { canChoose } from "@/lib/businessRates";
import { billRows, dayLabel, listCustomers, today, type Customer, type Method } from "@/lib/businessSales";
import { listSets, type SetPick } from "@/lib/businessSets";
import { baseUnit, coloursOf, isStyle, listGoods, type Goods } from "@/lib/businessStyles";
import { amount, cash, listProducts, typedNumber } from "@/lib/businessWork";
import { CheckedForm, useChecked } from "./CheckedCard";
import { Facts } from "./CustomerDialogs";
import { DataTable, Named } from "./DataView";
import { ChoiceField, NumberField, TextField, useSaver } from "./forms";
import { BOX, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Pill, Row } from "./parts";
import { PdfButton } from "./SaleDetails";
import { balanceLabel, chosenGoods, CustomerField, DayField, Finder, goodsTotal, LinesField, LiveTotal, MethodField, personLine, readGoods, saleNumber, useSpecials, type Line, type PriceKind } from "./SaleForms";
import { useLoaded } from "./useLoaded";

/** Orders, quotations, price lists and areas: the dialogs. */

type Busy = { busy: boolean; setBusy: (busy: boolean) => void };
const Waiting = ({ error }: { error: string | null }) => (error === null ? <p role="status" className="text-text-secondary">{t("Loading…")}</p> : <ErrorLine>{error}</ErrorLine>);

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
    [t("Day"), dayLabel(order.day)],
    [t("Customer"), order.person?.name ?? t("Without a name")],
    ...(order.for_day === null ? [] : [[paper === "order" ? t("Wanted on") : t("Valid until"), dayLabel(order.for_day)] as [string, string]]),
    [t("Total"), amount(order.total)],
    ...(order.note === null ? [] : [[t("Note"), order.note] as [string, string]]),
    [t("By"), order.by],
    ...(order.closed_by === null ? [] : [[order.state === "delivered" ? t("Delivered by") : t("Cancelled by"), order.closed_by] as [string, string]]),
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
          label={t("Products")}
          columns={[
            { label: t("Product"), number: false }, { label: t("Quantity"), number: true }, { label: t("Rate"), number: true },
            ...(discounted ? [{ label: t("Discount"), number: true }] : []), { label: t("Amount"), number: true },
          ]}
          rows={billRows(
            order.items,
            (item) => [item.name, countOf(item), rateOf(item, order.price_kind, currency), ...(discounted ? [item.discount > 0 ? amount(item.discount) : "—"] : []), amount(item.net)],
            (set) => [set.name, t`${amount(set.qty)} set`, t`${cash(set.price, currency)} per set`, ...(discounted ? ["—"] : []), amount(Math.round(set.qty * set.price * 100) / 100)],
            (item, name) => [name, countOf(item), "", ...(discounted ? [""] : []), ""],
          )}
        />
      </div>
      <Facts rows={facts} />
      <p className="px-0.5 text-[12.5px] text-text-secondary">{t("Amounts in")}{" "}{currency}</p>
      {open && (
        <button type="button" onClick={() => openDialog({ kind: "order-status", order, status: "delivered" })} className={`${MAIN_BTN} shrink-0`}>
          {t("Deliver")}
        </button>
      )}
      {taken && (
        <button type="button" onClick={() => openDialog({ kind: "new-order", paper: "order", person: order.person, from: order })} className={`${MAIN_BTN} shrink-0`}>
          {t("Take as an order")}
        </button>
      )}
      <PdfButton label={t("Download PDF")} run={() => downloadOrder(paper, order.no)} className={`${open || taken ? GHOST_BTN : MAIN_BTN} shrink-0`} />
      {(open || order.sale_no !== null) && (
        <div className={`${BOX} shrink-0`}>
          {order.sale_no !== null && <Row left={<IconBox name="sale" />} title={t`Open sale ${order.sale_no}`} sub={t("The bill, returns and payments")} onClick={() => openDialog({ kind: "sale", no: order.sale_no! })} />}
          {open && (
            <Row left={<IconBox name="close" />} title={<span className="text-bad">{t("Cancel the order")}</span>} sub={t("The customer does not want it")} onClick={() => openDialog({ kind: "order-status", order, status: "cancelled" })} />
          )}
        </div>
      )}
    </>
  );
}

const savedNumber = (saved: string | null) => Number(/^(?:Order|Price offer) (\d+) is saved\.$/.exec(saved ?? "")?.[1] ?? Number.NaN);

/** A new order or quotation; from a quotation its lines and prices are there already. */
export function OrderForm({
  paper,
  person,
  from,
  shopKind,
  customers,
  variants = false,
  currency,
  busy,
  setBusy,
}: Busy & { paper: OrderKind; person: Customer | null; from: Order | null; shopKind: Kind; customers: boolean; variants?: boolean; currency: string }) {
  const single = (from?.items ?? []).filter((item) => item.set === undefined);
  // the products as they are now, for their units and stock
  const { data, error } = useLoaded(`order-from-${from?.no ?? 0}`, async () => {
    const sets = (from?.items ?? []).some((item) => item.set !== undefined) ? await listSets() : [];
    const found = await Promise.all(single.map(async (item) => (await listProducts({ filter: "all", query: item.name, category: null, offset: 0 })).rows.find((row) => row.id === item.product_id)));
    return { products: found.filter((row) => row !== undefined), sets };
  });
  if (data === null) return <Waiting error={error} />;
  const { products, sets } = data;
  // a set comes back as a set, with the price of the offer
  const parts = new Map((from?.items ?? []).flatMap((item) => (item.set === undefined ? [] : [[item.set.no, { set: item.set, product: item.product_id }] as const])));
  const picks: SetPick[] = [];
  const lost: string[] = [];
  for (const { set, product } of parts.values()) {
    const now = sets.find((row) => row.id === set.id);
    const colour = now?.can.find((row) => row.products.includes(product));
    if (now === undefined || colour === undefined) lost.push(set.name);
    else picks.push({ set: now, colour: colour.colour, qty: String(set.qty), agreed: set.price });
  }
  const lines = single.flatMap((item): Line[] => {
    const product = products.find((row) => row.id === item.product_id);
    return product === undefined ? [] : [{ product, qty: String(item.qty), unit: item.unit, agreed: { unit: item.unit, price: item.price }, discount: item.discount || null }];
  });
  const gone = [...single.filter((item) => !products.some((row) => row.id === item.product_id)).map((item) => item.name), ...lost];
  return (
    <OrderFields
      paper={paper}
      person={person}
      first={lines}
      firstSets={picks}
      gone={gone}
      offer={from}
      kind={from?.price_kind ?? (shopKind === "wholesale" ? "wholesale" : "retail")}
      shopKind={shopKind}
      customers={customers}
      variants={variants}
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
  firstSets,
  gone,
  kind: firstKind,
  shopKind,
  offer,
  customers,
  variants,
  currency,
  busy,
  setBusy,
}: Busy & { paper: OrderKind; person: Customer | null; first: Line[]; firstSets: SetPick[]; gone: string[]; kind: PriceKind; shopKind: Kind; offer: Order | null; customers: boolean; variants: boolean; currency: string }) {
  const [customer, setCustomer] = useState<Customer | null>(person);
  const [kind, setKind] = useState<PriceKind>(firstKind);
  const [lines, setLines] = useState<Line[]>(first);
  const [picks, setPicks] = useState<SetPick[]>(firstSets);
  const [forDay, setForDay] = useState("");
  const [note, setNote] = useState("");
  const special = useSpecials(customer);
  // the prices of the offer are for its customer and its rate; with another one the rates of today count
  const accepted = offer !== null && kind === offer.price_kind && (offer.person === null || offer.person.id === customer?.id);
  const shownLines = accepted ? lines : lines.map((line) => ({ ...line, agreed: undefined }));
  const shownPicks = accepted ? picks : picks.map((pick) => ({ ...pick, agreed: undefined }));
  const checked = useChecked(setBusy, (card) => {
    const no = savedNumber(card.saved);
    if (Number.isNaN(no)) closeDialog();
    else openDialog({ kind: "order", paper, no });
  });

  const submit = () => {
    if (paper === "order" && customer === null) return checked.setError(t("Choose the customer of the order."));
    const read = readGoods(shownLines, shownPicks, kind, special);
    if ("mistake" in read) return checked.setError(read.mistake);
    if (forDay !== "" && forDay < today()) return checked.setError(t("This date is in the past."));
    const form: OrderBody = { kind: paper, person_id: customer?.id ?? null, price_kind: kind, items: read.items, ...(read.sets === undefined ? {} : { sets: read.sets }), for_day: forDay || null, date: today(), note: note.trim() || null, ...(accepted ? { from_quotation: offer.no } : {}) };
    void checked.check((id) => checkOrder(id, form));
  };
  return (
    <CheckedForm checked={checked} busy={busy} onCheck={submit}>
      {gone.length > 0 && <p className="leading-[1.5] text-text-secondary">{t("These are removed from your shop, so not in this order:")}{" "}{gone.join(", ")}</p>}
      {(customers || paper === "order") && <CustomerField customer={customer} label={paper === "order" ? t("Customer") : t("Customer (you can leave empty)")} onPick={setCustomer} />}
      <LinesField lines={shownLines} setLines={setLines} kind={kind} special={special} onPick={() => checked.setError(null)} variants={variants} currency={currency} picks={shownPicks} setPicks={setPicks} />
      <div className="flex gap-3">
        {canChoose(shopKind, chosenGoods(lines, picks)) && (
          <ChoiceField
            label={tAt("Prices", "choice")}
            value={kind === "retail" ? t("Retail") : t("Wholesale")}
            choices={(["retail", "wholesale"] as const).map((item) => ({ label: item === "retail" ? t("Retail") : t("Wholesale"), on: item === kind, pick: () => setKind(item) }))}
          />
        )}
        <DayField label={paper === "order" ? t("Wanted on") : t("Valid until")} value={forDay} onChange={setForDay} />
      </div>
      <TextField label={t("Note")} value={note} maxLength={300} onChange={setNote} />
      <LiveTotal total={variants ? goodsTotal(shownLines, shownPicks, kind, special) : null} currency={currency} />
      {paper === "order" && <p className="text-[12.5px] leading-[1.45] text-text-secondary">{t("Stock and money change only when you give the goods.")}</p>}
    </CheckedForm>
  );
}

export function OrderStatusForm({ order, status, currency, busy, setBusy }: Busy & { order: Order; status: "delivered" | "cancelled"; currency: string }) {
  const [part, setPart] = useState<boolean | null>(null);
  const [billNo, setBillNo] = useState("");
  const [linking, setLinking] = useState(false);
  const [paid, setPaid] = useState("");
  const [method, setMethod] = useState<Method>("cash");
  const checked = useChecked(setBusy, (card) => {
    const no = saleNumber(card.saved);
    openDialog(Number.isNaN(no) ? { kind: "order", paper: "order", no: order.no } : { kind: "sale", no });
  });
  if (status === "cancelled") {
    return (
      <CheckedForm checked={checked} busy={busy} saveLabel={t("Cancel this order")} onCheck={() => void checked.check((id) => checkStatus(id, order.no, { status, paid: 0, method: null, date: today() }))}>
        <p className="leading-[1.5] text-text-secondary">{t("Stock and money do not change. The order stays in the list as cancelled.")}</p>
      </CheckedForm>
    );
  }
  if (linking) {
    const checkLink = () => {
      if (!/^[1-9]\d*$/.test(billNo)) return checked.setError(t("Enter the existing bill number."));
      void checked.check(id => checkStatus(id, order.no, { status, link_sale_no: Number(billNo), paid: 0, method: null, date: today() }));
    };
    return (
      <CheckedForm checked={checked} busy={busy} saveLabel={t("Allow link")} checkLabel={t("Check existing bill")} onCheck={checkLink}>
        <p className="text-text-secondary">{t("Link a bill to order #")}{order.no}{t(". No new sale, stock change or payment.")}</p>
        <NumberField label={t("Existing bill number")} value={billNo} onChange={setBillNo} />
        <button type="button" className={GHOST_BTN} disabled={busy} onClick={() => { checked.setError(null); setLinking(false); }}>
          {t("Back to delivery")}
        </button>
      </CheckedForm>
    );
  }
  if (order.short?.length) {
    return (
      <div className="flex flex-col gap-4">
        <p className="leading-[1.5]">{t("This order cannot be delivered yet. There is not enough stock.")}</p>
        <div className={`${BOX} shrink-0`}>
          {order.short.map((row) => (
            <div key={row.name} className="border-t border-row-line px-4 py-3.5 first:border-t-0">
              <p className="font-medium [overflow-wrap:anywhere]">
                <Named name={row.name} colours={row.colour === null ? undefined : [row.colour]} />
              </p>
              <dl className="mt-2 grid grid-cols-3 gap-3 text-[13.5px]">
                {([[t("Ordered"), row.ordered], [t("In stock"), row.there], [t("Missing"), row.missing]] as const).map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-[12.5px] text-text-secondary">{label}</dt>
                    <dd className={`mt-0.5 [overflow-wrap:anywhere] ${label === "Missing" ? "font-medium text-bad" : ""}`}>{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
        <p className="leading-[1.5] text-text-secondary">{t("Add or correct the stock first. Or cancel this order and write a new one.")}</p>
        <button type="button" className={GHOST_BTN} onClick={() => setLinking(true)}>
          {t("Link an existing bill")}
        </button>
      </div>
    );
  }
  const submit = () => {
    if (part === null) return checked.setError(t("Choose how much was paid."));
    if (part && !paid.trim()) return checked.setError(t("Enter the payment, or 0 for credit."));
    const sum = part ? typedNumber(paid) : null;
    if (Number.isNaN(sum)) return checked.setError(t("Paid now: write only a number."));
    void checked.check((id) => checkStatus(id, order.no, { status, paid: sum, method: sum === 0 ? null : method, date: today() }));
  };
  return (
    <CheckedForm checked={checked} busy={busy} saveLabel={t("Deliver")} onCheck={submit}>
      <button type="button" className={GHOST_BTN} disabled={busy} onClick={() => { checked.setError(null); setLinking(true); }}>
        {t("Link an existing bill")}
      </button>
      <p className="leading-[1.5] text-text-secondary">
        {order.person?.name}{" "}{t("gets the goods for")}{" "}<span className="font-medium text-text">{amount(order.total)} {currency}</span>{t(". The order becomes a sale.")}
      </p>
      <div className="flex gap-3">
        <ChoiceField
          label={t("Payment")}
          value={part === null ? t("Choose") : part ? t("Pay later") : t("All paid")}
          choices={[
            { label: t("All paid"), on: part === false, pick: () => setPart(false) },
            { label: t("Pay later"), hint: t("Pays later or pays some now"), on: part === true, pick: () => setPart(true) },
          ]}
        />
        <MethodField value={method} onPick={setMethod} />
      </div>
      {part && <NumberField label={t("Paid now")} value={paid} after={currency} onChange={setPaid} />}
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
        <span className="text-text-secondary">{t("For")}{" "}</span>
        {list.people.length === 0 ? t("nobody yet") : list.people.map((person) => person.name).join(", ")}
      </p>
      <div className={`${BOX} shrink-0`}>
        <DataTable
          label={t`Prices of ${list.name}`}
          columns={[{ label: t("Product"), number: false }, { label: t("Special"), number: true }, { label: t("Retail"), number: true }, { label: t("Wholesale"), number: true }]}
          rows={list.items.map((item) => [`${item.name} (${item.base_unit})`, amount(item.price), amount(item.retail), amount(item.wholesale)])}
        />
      </div>
      <p className="px-0.5 text-[12.5px] text-text-secondary">{t("Amounts in")}{" "}{currency}</p>
      {leader && (
        <>
          <button type="button" onClick={() => openDialog({ kind: "rates-form", list })} className={`${MAIN_BTN} shrink-0`}>
            {t("Change")}
          </button>
          <div className={`${BOX} shrink-0`}>
            <Row left={<IconBox name="trash" />} title={<span className="text-bad">{t("Remove this list")}</span>} sub={t("Its customers get normal prices again")} onClick={() => openDialog({ kind: "rates-remove", list })} />
          </div>
        </>
      )}
    </>
  );
}

type Priced = Pick<RateItem, "product_id" | "name" | "base_unit" | "retail" | "wholesale"> & {
  /** as the product list knows them; without them they are read from the name */
  colours?: readonly string[];
  typed: string;
  /** all sizes and colours of one product: they get one price */
  rows?: string[];
};
/** A saved list as the form shows it: a product whose sizes all have one price is one line. */
export function pricedItems(items: readonly RateItem[]): Priced[] {
  const styles = new Map<string, RateItem[]>();
  for (const item of items) if (item.style_id !== undefined) styles.set(item.style_id, [...(styles.get(item.style_id) ?? []), item]);
  const whole = (item: RateItem) => {
    const rows = item.style_id === undefined ? [] : styles.get(item.style_id)!;
    return rows.length > 1 && rows.every((row) => row.price === item.price) ? rows : null;
  };
  return items.flatMap((item) => {
    const rows = whole(item);
    if (rows === null) return [{ ...item, typed: String(item.price) }];
    if (rows[0] !== item) return [];
    return [{ ...item, product_id: item.style_id!, name: item.style ?? item.name, typed: String(item.price), rows: rows.map((row) => row.product_id) }];
  });
}

/** What was typed, as the server wants it, or what is wrong with it. */
export function readRates(name: string, items: readonly Priced[]): { items: { product_id: string; price: number }[] } | { mistake: string } {
  if (name.trim() === "") return { mistake: t("Write the name of the price list.") };
  if (items.length === 0) return { mistake: t("Add at least one product.") };
  const prices: { product_id: string; price: number }[] = [];
  for (const item of items) {
    const price = typedNumber(item.typed);
    if (price === null || Number.isNaN(price)) return { mistake: t`${item.name}: write the special price as a number.` };
    for (const product_id of item.rows ?? [item.product_id]) prices.push({ product_id, price });
  }
  if (prices.length > 500) return { mistake: t("This is too much for one price list. Make two.") };
  return { items: prices };
}

const CROSS = "ui-focus shrink-0 rounded p-1 text-text-secondary hover:text-text";

export function RatesForm({ list, variants = false, currency, busy, setBusy }: Busy & { list: RateList | null; variants?: boolean; currency: string }) {
  const [name, setName] = useState(list?.name ?? "");
  const [people, setPeople] = useState<{ id: string; name: string }[]>(list?.people ?? []);
  const [items, setItems] = useState<Priced[]>(() => pricedItems(list?.items ?? []));
  const checked = useChecked(setBusy, closeDialog);
  const submit = () => {
    const read = readRates(name, items);
    if ("mistake" in read) return checked.setError(read.mistake);
    void checked.check((id) => checkRates(id, list, { name: name.trim(), person_ids: people.map((person) => person.id), items: read.items }));
  };
  return (
    <CheckedForm checked={checked} busy={busy} onCheck={submit}>
      <TextField label={t("Name")} value={name} maxLength={60} autoFocus={list === null} onChange={setName} />
      {people.length > 0 && (
        <div className={`${BOX} shrink-0`}>
          {people.map((person) => (
            <Row
              key={person.id}
              left={<IconBox name="users" />}
              title={person.name}
              right={
                <button type="button" aria-label={t`Remove ${person.name}`} onClick={() => setPeople((now) => now.filter((row) => row.id !== person.id))} className={CROSS}>
                  <Icon name="close" size={17} />
                </button>
              }
            />
          ))}
        </div>
      )}
      <Finder<Customer>
        label={people.length === 0 ? t("For which customer") : t("Another customer")}
        find={async (query) => (await listCustomers({ query, owing: false, offset: 0, limit: 6 })).rows}
        row={(item) => ({ key: item.id, title: item.name, sub: personLine(item), right: item.rate_list?.name ?? "" })}
        onPick={({ id, name: who }) => setPeople((now) => (now.some((person) => person.id === id) ? now : [...now, { id, name: who }]))}
        none={t("No customer was found. Add the customer first.")}
      />
      {items.length > 0 && (
        <div className={`${BOX} shrink-0`}>
          {items.map((item) => (
            <div key={item.product_id} className="flex items-end gap-3 border-t border-row-line px-4 py-3.5 first:border-t-0">
              <p className="min-w-0 flex-1 self-center font-medium [overflow-wrap:anywhere]">
                <Named name={item.name} colours={item.colours} />
                <span className="mt-0.5 block text-[12.5px] font-normal text-text-secondary">
                  {t("Retail")}{" "}{amount(item.retail)}{t(", wholesale")}{" "}{amount(item.wholesale)}
                </span>
              </p>
              <div className="w-[150px] max-lg:w-[128px]">
                <NumberField
                  label={t`Per ${item.base_unit}`}
                  value={item.typed}
                  after={currency}
                  autoFocus={item.typed === ""}
                  onChange={(typed) => setItems((now) => now.map((row) => (row.product_id === item.product_id ? { ...row, typed } : row)))}
                />
              </div>
              <button type="button" aria-label={t`Remove ${item.name}`} onClick={() => setItems((now) => now.filter((row) => row.product_id !== item.product_id))} className={`${CROSS} mb-2.5`}>
                <Icon name="close" size={17} />
              </button>
            </div>
          ))}
        </div>
      )}
      <Finder<Goods>
        label={items.length === 0 ? t("Product") : t("Another product")}
        find={async (query) => (await (variants ? listGoods : listProducts)({ filter: "all", query, category: null, offset: 0 })).rows.slice(0, 6)}
        row={(item) => ({ key: item.id, title: item.name, colours: coloursOf(item), sub: t`Wholesale ${amount(item.wholesale)}`, right: amount(item.retail) })}
        onPick={(item) => {
          checked.setError(null);
          const { id, name: what, retail, wholesale } = item;
          const rows = isStyle(item) ? item.rows.map((row) => row.id) : undefined;
          const added: Priced = { product_id: id, name: what, colours: coloursOf(item), base_unit: isStyle(item) ? baseUnit(item) : item.base_unit, retail, wholesale, typed: "", rows };
          // the price for the whole product takes the place of prices for single sizes
          setItems((now) => (now.some((row) => row.product_id === id) ? now : [...now.filter((row) => !rows?.includes(row.product_id)), added]));
        }}
        none={t("No product was found.")}
      />
    </CheckedForm>
  );
}

export function RatesRemoveForm({ list, busy, setBusy }: Busy & { list: RateList }) {
  const checked = useChecked(setBusy, closeDialog);
  return (
    <CheckedForm checked={checked} busy={busy} saveLabel={t("Remove it")} onCheck={() => void checked.check((id) => checkRates(id, list, { name: list.name, person_ids: [], items: [], remove: true }))}>
      <p className="leading-[1.5] text-text-secondary">{t("New sales, orders and price offers use normal prices. Old sales do not change.")}</p>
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
        if (body.name === "") setError(t("Write the name of the area."));
        else void save(body, (id) => saveArea(id, body));
      }}
    >
      <TextField label={t("Name")} value={name} maxLength={60} autoFocus={area === null} onChange={setName} />
      <ChoiceField
        label={t("Who takes care of it")}
        value={members.find((member) => member.user_id === seller)?.name ?? (seller === null ? t("Nobody yet") : area?.seller)}
        choices={[{ user_id: null, name: t("Nobody yet") }, ...members].map((member) => ({ label: member.name, on: member.user_id === seller, pick: () => setSeller(member.user_id) }))}
      />
      <p className="text-[12.5px] leading-[1.45] text-text-secondary">
        {area === null ? t("Write this same name in Area on a customer.") : area.customers > 0 ? t`Its customers get the new name too (${amount(area.customers)}). ${balanceLabel(area.owed)}.` : t("No customer has this area yet.")}
      </p>
      <ErrorLine>{error ?? unread}</ErrorLine>
      <button type="submit" disabled={busy} className={`${MAIN_BTN} w-full shrink-0`}>
        {busy ? t("Saving…") : t("Save")}
      </button>
    </form>
  );
}
