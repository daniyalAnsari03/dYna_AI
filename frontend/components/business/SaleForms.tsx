"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import Icon from "@/components/ui/icons";
import type { Kind } from "@/lib/business";
import { businessErrorMessage } from "@/lib/businessApi";
import { closeDialog, openDialog } from "@/lib/businessDialogs";
import { getRates } from "@/lib/businessOrders";
import {
  checkCancel,
  checkPayment,
  checkReturn,
  checkSale,
  listCustomers,
  METHODS,
  returnable,
  today,
  type Customer,
  type Method,
  type Sale,
  type SaleForm as SaleBody,
} from "@/lib/businessSales";
import { baseUnit, cellKey, coloursOf, inOrder, isStyle, listGoods, type Goods, type Style } from "@/lib/businessStyles";
import { pickOf, readSets, setsTotal, type SetPick } from "@/lib/businessSets";
import { amount, cash, listProducts, typedNumber, unitsOf, type Product } from "@/lib/businessWork";
import { CheckedForm, useChecked } from "./CheckedCard";
import { Named } from "./DataView";
import { ChoiceField, NumberField, TextField } from "./forms";
import { BOX, GHOST_BTN, ErrorLine, IconBox, Row } from "./parts";
import { FIELD, LABEL } from "./SetupFields";
import { AddSet, SetLines, useSets } from "./SetForms";
import { AddMore, BackRows, ColourLine, goodsRow, SizedLine } from "./StyleLines";

type Busy = { busy: boolean; setBusy: (busy: boolean) => void };

/** "Rs 500 to pay", "Rs 200 in advance" without the currency, which stands once below a list */
export const balanceLabel = (balance: number) => (balance < 0 ? `${amount(-balance)} paid early` : balance === 0 ? "Nothing to pay" : `${amount(balance)} to get`);
export const personLine = ({ phone, area }: Pick<Customer, "phone" | "area">) => [area, phone].filter((part) => part !== null).join(", ");

export function DayField({ label, value, onChange, max }: { label: string; value: string; onChange: (value: string) => void; max?: string }) {
  return (
    <label className="block min-w-0 flex-1">
      <span className={LABEL}>{label}</span>
      <input type="date" className={`${FIELD} [color-scheme:light_dark]`} value={value} max={max} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

export function MethodField({ value, onPick, label = "Paid by" }: { value: Method; onPick: (method: Method) => void; label?: string }) {
  return (
    <ChoiceField
      label={label}
      value={METHODS.find((item) => item.method === value)!.label}
      width={220}
      choices={METHODS.map((item) => ({ label: item.label, on: item.method === value, pick: () => onPick(item.method) }))}
    />
  );
}

/** Type a name, pick one of the rows below. */
export function Finder<T>({
  label,
  find,
  row,
  onPick,
  none,
  onNew,
  autoFocus,
}: {
  label: string;
  find: (query: string) => Promise<T[]>;
  row: (item: T) => { key: string; title: string; sub: string; right: string; colours?: readonly string[] };
  onPick: (item: T) => void;
  none: string;
  /** offers what was typed as something new */
  onNew?: (name: string) => void;
  autoFocus?: boolean;
}) {
  const [typed, setTyped] = useState("");
  const [found, setFound] = useState<{ query: string; rows: T[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(find);
  useEffect(() => {
    latest.current = find;
  });
  const query = typed.trim();
  useEffect(() => {
    if (query === "") return;
    let open = true;
    const timer = setTimeout(async () => {
      try {
        const rows = await latest.current(query);
        if (!open) return;
        setFound({ query, rows });
        setError(null);
      } catch (reason) {
        if (open) setError(businessErrorMessage(reason));
      }
    }, 250);
    return () => {
      open = false;
      clearTimeout(timer);
    };
  }, [query]);
  const rows = query === "" ? null : (found?.rows ?? null);
  return (
    <div>
      <label className="block">
        <span className={LABEL}>{label}</span>
        <input
          type="search"
          className={`${FIELD} [&::-webkit-search-cancel-button]:hidden`}
          value={typed}
          maxLength={100}
          autoComplete="off"
          autoFocus={autoFocus}
          placeholder="Search by name"
          onChange={(event) => setTyped(event.target.value)}
          // Enter picks the first row and does not send the form
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            const first = found?.query === query ? found.rows[0] : undefined;
            if (query === "" || first === undefined) return;
            onPick(first);
            setTyped("");
          }}
        />
      </label>
      <ErrorLine>{error}</ErrorLine>
      {rows !== null && (
        <div className={`${BOX} mt-2`}>
          {rows.length === 0 && <p className="border-b border-row-line px-4 py-3 text-text-secondary last:border-b-0">{none}</p>}
          {rows.map((item) => {
            const { key, title, sub, right, colours = [] } = row(item);
            return (
              <Row
                key={key}
                title={<Named name={title} colours={colours} />}
                sub={sub}
                right={<span className="shrink-0 text-[13px] tabular-nums text-text-secondary">{right}</span>}
                onClick={() => {
                  onPick(item);
                  setTyped("");
                }}
              />
            );
          })}
          {onNew !== undefined && found?.query === query && (
            <Row
              left={<IconBox name="plus" />}
              title={`Add "${query}"`}
              sub="Add as new"
              onClick={() => {
                onNew(query);
                setTyped("");
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}

/** discount: only on a line that was opened from a quotation */
export type Line = {
  product: Product; qty: string; unit: string; price: string; discount?: number | null;
  /** a product in sizes or colours. With sizes: how many of each, by cellKey. Without: product is the row of the chosen colour. */
  style?: Style; cells?: Record<string, string>; colour?: string | null;
};
export type PriceKind = SaleBody["price_kind"];
/** The special prices of a customer: product id to the price of one base unit. */
export type Special = ReadonlyMap<string, number>;
const NO_SPECIAL: Special = new Map();
/** What the server takes when no price is typed: the special price of the customer, then the saved one. */
const savedPrice = (line: Line, kind: PriceKind, special: Special) => {
  const price = special.get(line.product.id) ?? line.product[kind];
  const size = unitsOf(line.product).find((item) => item.name === line.unit)?.contains ?? 1;
  return price === null ? null : Math.round(price * size * 100) / 100;
};

export type SaleDraft = {
  customer: Pick<Customer, "id"> | null;
  kind: PriceKind;
  lines: readonly Line[];
  sets?: readonly SetPick[];
  discount: string;
  part: boolean;
  paid: string;
  method: Method;
  due: string;
  date: string;
  note: string;
  special?: Special;
};

const sized = (line: Line): line is Line & { style: Style } => line.style !== undefined && line.style.sizes.length > 0;
/** A new line of a product; one colour is taken by itself, of more the person picks one. */
export function lineOf(item: Goods): Line {
  if (!isStyle(item)) return { product: item, qty: "", unit: item.base_unit, price: "" };
  const start = { product: item.rows[0]!, style: item, qty: "", unit: baseUnit(item), price: "" };
  if (item.sizes.length > 0) return { ...start, cells: {} };
  return { ...start, colour: item.rows.length === 1 ? item.rows[0]!.colour : null };
}
/** Every size and colour with an amount, as a line of its own. */
export function flatLines(lines: readonly Line[]): Line[] {
  return lines.flatMap((line) =>
    sized(line)
      ? inOrder(line.style).flatMap((row): Line[] => {
          const qty = line.cells?.[cellKey(row.colour, row.size)] ?? "";
          return qty.trim() === "" || typedNumber(qty) === 0 ? [] : [{ product: row, qty, unit: line.unit, price: line.price }];
        })
      : [line],
  );
}
/** What the lines come to, or null while a price or an amount is missing. */
export function linesTotal(lines: readonly Line[], kind: PriceKind, special: Special): number | null {
  let sum = 0;
  for (const line of flatLines(lines)) {
    const qty = typedNumber(line.qty);
    const price = typedNumber(line.price) ?? savedPrice(line, kind, special);
    if (line.colour === null || price === null || !(qty !== null && qty > 0) || Number.isNaN(price)) return null;
    sum += Math.round(qty * price * 100) / 100 - (line.discount ?? 0);
  }
  return Math.round(sum * 100) / 100;
}

/** The typed lines, as the server wants them, or what is wrong with them. */
export function readGoods(lines: readonly Line[], picks: readonly SetPick[], kind: PriceKind, special?: Special): { items: SaleBody["items"]; sets?: SaleBody["sets"] } | { mistake: string } {
  if (picks.length === 0) return readLines(lines, kind, special);
  const goods = lines.length === 0 ? { items: [] } : readLines(lines, kind, special);
  const sets = readSets(picks, kind);
  return "mistake" in goods ? goods : "mistake" in sets ? sets : { ...goods, ...sets };
}
export function goodsTotal(lines: readonly Line[], picks: readonly SetPick[], kind: PriceKind, special: Special): number | null {
  const [one, two] = [linesTotal(lines, kind, special), setsTotal(picks, kind)];
  return one === null || two === null || lines.length + picks.length === 0 ? null : Math.round((one + two) * 100) / 100;
}

export function readLines(lines: readonly Line[], kind: PriceKind, special: Special = NO_SPECIAL): { items: SaleBody["items"] } | { mistake: string } {
  if (lines.length === 0) return { mistake: "Add at least one product." };
  const items: SaleBody["items"] = [];
  for (const line of lines) {
    if (line.style !== undefined && line.colour === null) return { mistake: `${line.style.name}: choose the colour.` };
    if (sized(line) && flatLines([line]).length === 0) return { mistake: `${line.style.name}: write how many of each size.` };
  }
  for (const line of flatLines(lines)) {
    const qty = typedNumber(line.qty);
    const price = typedNumber(line.price);
    if (qty === null || !(qty > 0)) return { mistake: `${line.product.name}: write how many, as a number.` };
    if (Number.isNaN(price)) return { mistake: `${line.product.name}: write the price as a number.` };
    if (price === null && savedPrice(line, kind, special) === null) return { mistake: `${line.product.name} has no ${kind} rate. Write one.` };
    items.push({ product_id: line.product.id, qty, unit: line.unit, price, discount: line.discount ?? null });
  }
  if (items.length > 200) return { mistake: "This is too much for one bill. Make two." };
  return { items };
}

/** What was typed, as the server wants it, or what is wrong with it. */
export function readSale(draft: SaleDraft): { form: SaleBody } | { mistake: string } {
  const read = readGoods(draft.lines, draft.sets ?? [], draft.kind, draft.special);
  if ("mistake" in read) return read;
  const discount = typedNumber(draft.discount);
  if (Number.isNaN(discount)) return { mistake: "Discount: write only a number." };
  const paid = draft.part ? (typedNumber(draft.paid) ?? 0) : null;
  if (Number.isNaN(paid)) return { mistake: "Paid now: write only a number." };
  if (draft.part && draft.customer === null) return { mistake: "Choose the customer who will pay the rest." };
  if (draft.date === "") return { mistake: "Choose the day of the sale." };
  return {
    form: {
      person_id: draft.customer?.id ?? null, price_kind: draft.kind, items: read.items, ...(read.sets === undefined ? {} : { sets: read.sets }), bill_discount: discount, paid,
      method: paid === 0 ? null : draft.method, due_on: draft.part && draft.due !== "" ? draft.due : null, date: draft.date, note: draft.note.trim() || null,
    },
  };
}

/** After saving, the sale opens, because its bill is wanted next. */
export const saleNumber = (saved: string | null) => Number(/\bsale (\d+)(?: is saved)?\.$/i.exec(saved ?? "")?.[1] ?? Number.NaN);

/** Search a customer, or the chosen one with a cross. */
export function CustomerField({ customer, label, onPick }: { customer: Customer | null; label: string; onPick: (customer: Customer | null) => void }) {
  if (customer === null) {
    return (
      <Finder<Customer>
        label={label}
        find={async (query) => (await listCustomers({ query, owing: false, offset: 0, limit: 6 })).rows}
        row={(item) => ({ key: item.id, title: item.name, sub: personLine(item), right: balanceLabel(item.balance) })}
        onPick={onPick}
        none="No customer was found. Add the customer first."
      />
    );
  }
  return (
    <div className={`${BOX} shrink-0`}>
      <Row
        left={<IconBox name="users" />}
        title={customer.name}
        sub={[balanceLabel(customer.balance), customer.rate_list ? `special prices ${customer.rate_list.name}` : ""].filter(Boolean).join(", ")}
        right={
          <button type="button" aria-label={`Remove ${customer.name}`} onClick={() => onPick(null)} className="ui-focus rounded p-1 text-text-secondary hover:text-text">
            <Icon name="close" size={17} />
          </button>
        }
      />
    </div>
  );
}

/** The special prices of the chosen customer; empty while they load, the server uses them anyway. */
export function useSpecials(customer: Pick<Customer, "rate_list"> | null): Special {
  const id = customer?.rate_list?.id ?? null;
  const [found, setFound] = useState<{ id: string; prices: Special } | null>(null);
  useEffect(() => {
    if (id === null) return;
    let open = true;
    getRates(id).then(
      ({ items }) => open && setFound({ id, prices: new Map(items.map((item) => [item.product_id, item.price])) }),
      () => undefined,
    );
    return () => {
      open = false;
    };
  }, [id]);
  return id !== null && found?.id === id ? found.prices : NO_SPECIAL;
}

/** The products of a sale, an order or a quotation, and the search for the next one. */
export function LinesField({
  lines,
  setLines,
  kind,
  special,
  onPick,
  variants = false,
  currency = "",
  picks = [],
  setPicks,
}: {
  /** the sets on the bill, in a shop with sizes and colours */
  picks?: readonly SetPick[];
  setPicks?: Dispatch<SetStateAction<SetPick[]>>;
  lines: readonly Line[];
  setLines: Dispatch<SetStateAction<Line[]>>;
  kind: PriceKind;
  special: Special;
  onPick: () => void;
  /** the shop has products in sizes and colours */
  variants?: boolean;
  currency?: string;
}) {
  const { data: sets } = useSets(variants && setPicks !== undefined);
  const nothing = lines.length + picks.length === 0;
  const addSet = sets === null || setPicks === undefined ? null : (
    <AddSet
      sets={sets}
      kind={kind}
      currency={currency}
      onPick={(set) => {
        onPick();
        setPicks((now) => [...now, pickOf(set)]);
      }}
    />
  );
  const change = (at: number, next: Partial<Line>) => setLines((now) => now.map((line, index) => (index === at ? { ...line, ...next } : line)));
  const remove = (at: number) => setLines((now) => now.filter((_, index) => index !== at));
  const styled = (line: Line, at: number) => {
    const { style } = line;
    if (style === undefined) return null;
    if (sized(line)) {
      const prices = new Map(style.rows.map((row) => [row.id, savedPrice({ ...line, product: row }, kind, special)]));
      return <SizedLine key={`${style.id}-${at}`} style={style} cells={line.cells ?? {}} price={line.price} prices={prices} currency={currency} onChange={(next) => change(at, next)} onRemove={() => remove(at)} />;
    }
    return (
      <ColourLine
        key={`${style.id}-${at}`}
        style={style}
        colour={line.colour ?? null}
        qty={line.qty}
        unit={line.unit}
        units={unitsOf(line.product)}
        price={line.price}
        saved={savedPrice(line, kind, special)}
        currency={currency}
        onChange={({ colour, ...next }) => change(at, colour === undefined ? next : { ...next, colour, product: style.rows.find((row) => row.colour === colour) ?? line.product })}
        onRemove={() => remove(at)}
      />
    );
  };
  return (
    <>
      {lines.map(styled)}
      {lines.some((line) => line.style === undefined) && (
        <div className={`${BOX} shrink-0`}>
          {lines.map((line, at) => {
            if (line.style !== undefined) return null;
            const units = unitsOf(line.product);
            const saved = savedPrice(line, kind, special);
            return (
              <fieldset key={`${line.product.id}-${at}`} className="flex flex-col gap-3 border-t border-row-line px-4 py-3.5 first:border-t-0">
                <legend className="sr-only">{line.product.name}</legend>
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 font-medium [overflow-wrap:anywhere]">
                    <Named name={line.product.name} colours={coloursOf(line.product)} />
                    <span className="mt-0.5 block text-[12.5px] font-normal text-text-secondary">
                      {amount(line.product.stock)} {line.product.base_unit} in stock
                      {line.discount ? `, discount ${amount(line.discount)}` : ""}
                    </span>
                  </p>
                  <button
                    type="button"
                    aria-label={`Remove ${line.product.name}`}
                    onClick={() => remove(at)}
                    className="ui-focus shrink-0 rounded p-1 text-text-secondary hover:text-text"
                  >
                    <Icon name="close" size={17} />
                  </button>
                </div>
                <div className={`grid gap-3 max-lg:grid-cols-2 ${units.length > 1 ? "grid-cols-3" : "grid-cols-2"}`}>
                  <NumberField label="How many" value={line.qty} autoFocus after={units.length === 1 ? line.unit : undefined} onChange={(qty) => change(at, { qty })} />
                  {units.length > 1 && (
                    <ChoiceField
                      label="Unit"
                      value={line.unit}
                      width={220}
                      choices={units.map(({ name, contains }) => ({
                        label: name,
                        hint: contains === 1 ? undefined : `${amount(contains)} ${line.product.base_unit}`,
                        on: name === line.unit,
                        pick: () => change(at, { unit: name }),
                      }))}
                    />
                  )}
                  <div className={units.length > 1 ? "max-lg:col-span-2" : ""}>
                    <NumberField label={`Price per ${line.unit}`} value={line.price} placeholder={saved === null ? "0" : amount(saved)} onChange={(price) => change(at, { price })} />
                  </div>
                </div>
              </fieldset>
            );
          })}
        </div>
      )}
      {setPicks !== undefined && picks.length > 0 && <SetLines picks={picks} setPicks={setPicks} kind={kind} currency={currency} />}
      {variants ? (
        <AddMore first={nothing} beside={addSet}>
          {(close) => (
            <Finder<Goods>
              label={nothing ? "Product" : "Another product"}
              autoFocus={!nothing}
              find={async (query) => (await listGoods({ filter: "all", query, category: null, offset: 0 })).rows.slice(0, 6)}
              row={(item) => goodsRow(item, isStyle(item) ? item[kind] : (special.get(item.id) ?? item[kind]))}
              onPick={(item) => {
                onPick();
                close();
                // one grid holds all sizes; cloth may be there twice, in two colours
                const once = (line: Line) => (isStyle(item) ? item.sizes.length > 0 && line.style?.id === item.id : line.product.id === item.id);
                setLines((now) => (now.some(once) ? now : [...now, lineOf(item)]));
              }}
              none="No product was found."
            />
          )}
        </AddMore>
      ) : (
      <Finder<Product>
        label={lines.length === 0 ? "Product" : "Another product"}
        find={async (query) => (await listProducts({ filter: "all", query, category: null, offset: 0 })).rows.slice(0, 6)}
        row={(item) => ({ key: item.id, title: item.name, colours: coloursOf(item), sub: `${amount(item.stock)} ${item.base_unit} in stock`, right: amount(special.get(item.id) ?? item[kind]) })}
        onPick={(product) => {
          onPick();
          // the same product twice would be two lines of one thing
          setLines((now) => (now.some((line) => line.product.id === product.id) ? now : [...now, { product, qty: "", unit: product.base_unit, price: "" }]));
        }}
        none="No product was found."
      />
      )}
      {variants && nothing && addSet !== null && <div className="flex shrink-0 empty:hidden">{addSet}</div>}
    </>
  );
}

/** "Total  Rs 25,840", worked out while typing; the card has the final figure. */
export function LiveTotal({ total, currency }: { total: number | null; currency: string }) {
  if (total === null || total < 0) return null;
  return (
    <p aria-live="polite" className="flex shrink-0 justify-between gap-5 px-0.5 text-[16px] font-semibold">
      <span>Total</span>
      <span className="tabular-nums">{cash(total, currency)}</span>
    </p>
  );
}

export function SaleForm({ person, shopKind, customers, variants = false, currency, busy, setBusy }: Busy & { person: Customer | null; shopKind: Kind; customers: boolean; variants?: boolean; currency: string }) {
  const [customer, setCustomer] = useState<Customer | null>(person);
  const [kind, setKind] = useState<PriceKind>(shopKind === "wholesale" ? "wholesale" : "retail");
  const [lines, setLines] = useState<Line[]>([]);
  const [picks, setPicks] = useState<SetPick[]>([]);
  const [discount, setDiscount] = useState("");
  const [part, setPart] = useState(false);
  const [paid, setPaid] = useState("");
  const [method, setMethod] = useState<Method>("cash");
  const [due, setDue] = useState("");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const special = useSpecials(customer);
  const checked = useChecked(setBusy, (card) => {
    const no = saleNumber(card.saved);
    if (Number.isNaN(no)) closeDialog();
    else openDialog({ kind: "sale", no });
  });

  const sum = variants ? goodsTotal(lines, picks, kind, special) : null;
  const off = typedNumber(discount) ?? 0;
  const submit = (separate = false) => {
    const read = readSale({ customer, kind, lines, sets: picks, discount, part, paid, method, due, date, note, special });
    if ("mistake" in read) checked.setError(read.mistake);
    else void checked.check((id) => checkSale(id, { ...read.form, separate }));
  };

  return (
    <CheckedForm checked={checked} busy={busy} checkLabel={variants ? "Check the sale" : undefined} onCheck={() => submit()}>
      {customers && <CustomerField customer={customer} label="Customer (empty if no name)" onPick={setCustomer} />}
      <LinesField lines={lines} setLines={setLines} kind={kind} special={special} onPick={() => checked.setError(null)} variants={variants} currency={currency} picks={picks} setPicks={setPicks} />
      {shopKind === "both" && (
        <ChoiceField
          label="Prices"
          value={kind === "retail" ? "Retail" : "Wholesale"}
          choices={(["retail", "wholesale"] as const).map((item) => ({ label: item === "retail" ? "Retail" : "Wholesale", on: item === kind, pick: () => setKind(item) }))}
        />
      )}
      <div className="flex gap-3">
        <NumberField label="Discount on the bill" value={discount} after={currency} onChange={setDiscount} />
        <DayField label="Day" value={date} max={today()} onChange={setDate} />
      </div>
      <div className="flex gap-3">
        {customers && (
          <ChoiceField
            label="Payment"
            value={part ? "Pay later" : "All paid"}
            choices={[
              { label: "All paid", on: !part, pick: () => setPart(false) },
              { label: "Pay later", hint: "Pays later or pays some now", on: part, pick: () => setPart(true) },
            ]}
          />
        )}
        <MethodField value={method} onPick={setMethod} />
      </div>
      {part && (
        <div className="flex gap-3">
          <NumberField label="Paid now" value={paid} after={currency} onChange={setPaid} />
          <DayField label="Pays the rest on" value={due} onChange={setDue} />
        </div>
      )}
      <TextField label="Note on the bill" value={note} maxLength={300} onChange={setNote} />
      <LiveTotal total={sum === null || Number.isNaN(off) ? null : sum - off} currency={currency} />
      {checked.conflict === "check_order" && (
        <button type="button" disabled={busy} className={GHOST_BTN} onClick={() => submit(true)}>
          Check as a separate sale
        </button>
      )}
    </CheckedForm>
  );
}

const REFUNDS = [
  { refund: "credit", label: "Take off the balance", hint: "The customer has to pay less" },
  { refund: "cash", label: "Cash back", hint: undefined },
  { refund: "bank", label: "Money back by bank", hint: undefined },
] as const;

/** The price of one, when every line of this product has the same. */
export function pricesOf(items: readonly { product_id: string; price: number }[]): ReadonlyMap<string, number | null> {
  const prices = new Map<string, number | null>();
  for (const { product_id, price } of items) prices.set(product_id, prices.has(product_id) && prices.get(product_id) !== price ? null : price);
  return prices;
}

export function ReturnForm({ sale, variants = false, currency = "", busy, setBusy }: Busy & { sale: Sale; variants?: boolean; currency?: string }) {
  const items = returnable(sale);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [refund, setRefund] = useState<(typeof REFUNDS)[number]["refund"]>(sale.person !== null && sale.open > 0 ? "credit" : "cash");
  const [note, setNote] = useState("");
  const checked = useChecked(setBusy, () => openDialog({ kind: "sale", no: sale.no }));

  const submit = () => {
    const back: { product_id: string; qty: number; unit: string }[] = [];
    for (const { product_id, name, unit } of items) {
      const qty = typedNumber(typed[product_id] ?? "");
      if (qty === null || qty === 0) continue;
      if (Number.isNaN(qty)) return checked.setError(`${name}: write how many, as a number.`);
      back.push({ product_id, qty, unit });
    }
    if (back.length === 0) return checked.setError("Write how many came back.");
    void checked.check((id) => checkReturn(id, sale.no, { items: back, refund, note: note.trim() || null, date: today() }));
  };
  const choices = REFUNDS.filter((item) => item.refund !== "credit" || sale.person !== null);
  const prices = pricesOf(sale.items);
  return (
    <CheckedForm checked={checked} busy={busy} onCheck={submit}>
      {variants && (
        <BackRows items={items.map((item) => ({ ...item, price: prices.get(item.product_id) ?? null }))} typed={typed} currency={currency} onType={(id, value) => setTyped((now) => ({ ...now, [id]: value }))} />
      )}
      {!variants && items.map(({ product_id, name, unit, left }) => (
        <NumberField
          key={product_id}
          label={`${name} (up to ${amount(left)})`}
          value={typed[product_id] ?? ""}
          after={unit}
          onChange={(value) => setTyped((now) => ({ ...now, [product_id]: value }))}
        />
      ))}
      <ChoiceField
        label="The customer gets"
        value={choices.find((item) => item.refund === refund)!.label}
        width={300}
        choices={choices.map((item) => ({ label: item.label, hint: item.hint, on: item.refund === refund, pick: () => setRefund(item.refund) }))}
      />
      <TextField label="Note" value={note} maxLength={300} onChange={setNote} />
    </CheckedForm>
  );
}

export function CancelForm({ sale, busy, setBusy }: Busy & { sale: Sale }) {
  const [reason, setReason] = useState("");
  const checked = useChecked(setBusy, () => openDialog({ kind: "sale", no: sale.no }));
  return (
    <CheckedForm
      checked={checked}
      busy={busy}
      saveLabel="Cancel this sale"
      onCheck={() => {
        if (reason.trim() === "") checked.setError("Write why you cancel the sale.");
        else void checked.check((id) => checkCancel(id, sale.no, { reason: reason.trim(), date: today() }));
      }}
    >
      <p className="leading-[1.5] text-text-secondary">The goods come back into stock. The sale stays in the list as cancelled.</p>
      <TextField label="Why" value={reason} maxLength={200} onChange={setReason} />
    </CheckedForm>
  );
}

export function PaymentForm({ person, currency, busy, setBusy }: Busy & { person: Customer; currency: string }) {
  const [sum, setSum] = useState("");
  const [method, setMethod] = useState<Method>("cash");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const checked = useChecked(setBusy, closeDialog);
  return (
    <CheckedForm
      checked={checked}
      busy={busy}
      onCheck={() => {
        const value = typedNumber(sum);
        if (value === null || !(value > 0)) checked.setError("Write how much was received, as a number.");
        else if (date === "") checked.setError("Choose the day of the payment.");
        else void checked.check((id) => checkPayment(id, person.id, { amount: value, method, date, note: note.trim() || null }));
      }}
    >
      <p className="leading-[1.5] text-text-secondary">
        In dYna: <span className="font-medium text-text">{balanceLabel(person.balance)}</span>
      </p>
      <NumberField label="Received" value={sum} after={currency} autoFocus onChange={setSum} />
      <div className="flex gap-3">
        <MethodField value={method} onPick={setMethod} />
        <DayField label="Day" value={date} max={today()} onChange={setDate} />
      </div>
      <TextField label="Note" value={note} maxLength={300} onChange={setNote} />
    </CheckedForm>
  );
}
