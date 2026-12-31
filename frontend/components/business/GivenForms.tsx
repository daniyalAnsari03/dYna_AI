"use client";

import { t, tAt } from "@/lib/businessWords";
import { useState } from "react";
import Icon from "@/components/ui/icons";
import type { Kind } from "@/lib/business";
import { closeDialog, openDialog } from "@/lib/businessDialogs";
import { checkBack, checkGive, checkSold, givenText, givenUnits, moveText, type Given } from "@/lib/businessGiven";
import { canChoose, rateFor } from "@/lib/businessRates";
import { dayLabel, listCustomers, today, type Customer, type Method } from "@/lib/businessSales";
import { coloursOf, isStyle, listGoods, type Goods } from "@/lib/businessStyles";
import { amount, listProducts, typedNumber, unitsOf } from "@/lib/businessWork";
import { CheckedForm, useChecked } from "./CheckedCard";
import { Facts } from "./CustomerDialogs";
import { Named } from "./DataView";
import { ChoiceField, NumberField, TextField } from "./forms";
import { BOX, GHOST_BTN, IconBox, MAIN_BTN, Row } from "./parts";
import { balanceLabel, DayField, Finder, flatLines, lineOf, MethodField, personLine, saleNumber, type Line } from "./SaleForms";
import { AddMore, ColourLine, goodsRow, LineBox, RateText, SizedLine, UnitSeg } from "./StyleLines";
import { SmallBox } from "./StyleForms";
import { useLoaded } from "./useLoaded";

/** Give goods to another shop to show, and what becomes of them: sold there, or back again. */

type Busy = { busy: boolean; setBusy: (busy: boolean) => void };
const NO_PRICES: ReadonlyMap<string, number | null> = new Map();

/** The typed goods, as the server wants them, or what is wrong with them. */
export function readGiven(lines: readonly Line[]): { items: { product_id: string; qty: number; unit: string }[] } | { mistake: string } {
  if (lines.length === 0) return { mistake: t("Add at least one product.") };
  for (const line of lines) {
    if (line.style !== undefined && line.colour === null) return { mistake: t`${line.style.name}: choose the colour.` };
    if (line.style !== undefined && flatLines([line]).length === 0) return { mistake: t`${line.style.name}: write how many of each size.` };
  }
  const items = [];
  for (const { product, qty, unit } of flatLines(lines)) {
    const count = typedNumber(qty);
    if (count === null || !(count > 0)) return { mistake: t`${product.name}: write how many, as a number.` };
    items.push({ product_id: product.id, qty: count, unit });
  }
  return items.length > 50 ? { mistake: t("This is too much for one time. Make two.") } : { items };
}

export function GiveForm({ variants, busy, setBusy }: Busy & { variants: boolean }) {
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [newName, setNewName] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const checked = useChecked(setBusy, closeDialog);
  const change = (at: number, next: Partial<Line>) => setLines((now) => now.map((line, index) => (index === at ? { ...line, ...next } : line)));
  const remove = (at: number) => setLines((now) => now.filter((_, index) => index !== at));
  const shop = customer?.name ?? newName;
  const submit = () => {
    if (shop === null) return checked.setError(t("Write which shop takes the goods."));
    const read = readGiven(lines);
    if ("mistake" in read) return checked.setError(read.mistake);
    if (date === "") return checked.setError(t("Choose the day."));
    void checked.check((id) => checkGive(id, { person_id: customer?.id ?? null, new_name: customer === null ? newName : null, date, note: note.trim() || null, items: read.items }));
  };
  const drawn = (line: Line, at: number) => {
    const common = { onRemove: () => remove(at) };
    const { style } = line;
    if (style !== undefined && style.sizes.length > 0) {
      return <SizedLine key={at} {...common} style={style} cells={line.cells ?? {}} prices={NO_PRICES} currency="" noPrice onChange={(next) => change(at, next)} />;
    }
    if (style !== undefined) {
      return (
        <ColourLine
          key={at}
          {...common}
          style={style}
          colour={line.colour ?? null}
          qty={line.qty}
          unit={line.unit}
          units={unitsOf(line.product)}
          saved={null}
          currency=""
          noPrice
          onChange={({ colour, ...next }) => change(at, colour === undefined ? next : { ...next, colour, product: style.rows.find((row) => row.colour === colour) ?? line.product })}
        />
      );
    }
    const units = unitsOf(line.product);
    return (
      <LineBox key={at} {...common} name={line.product.name} colours={coloursOf(line.product)} sub={t`${amount(line.product.stock)} ${line.product.base_unit} in stock${line.product.with_others ? t`, ${amount(line.product.with_others)} with other shops` : ""}`}>
        <div className="flex flex-wrap items-center gap-2 px-4 pb-3.5">
          <SmallBox label={t("How many")} value={line.qty} after={units.length > 1 ? undefined : line.unit} className="min-w-[92px] flex-1" onChange={(qty) => change(at, { qty })} />
          <UnitSeg units={units} value={line.unit} onPick={(unit) => change(at, { unit })} />
        </div>
      </LineBox>
    );
  };
  return (
    <CheckedForm checked={checked} busy={busy} onCheck={submit}>
      {shop === null ? (
        <Finder<Customer>
          label={t("Which shop takes the goods")}
          autoFocus
          find={async (query) => (await listCustomers({ query, owing: false, offset: 0, limit: 6 })).rows}
          row={(item) => ({ key: item.id, title: item.name, sub: personLine(item), right: balanceLabel(item.balance) })}
          onPick={setCustomer}
          onNew={(name) => setNewName(name.slice(0, 80))}
          none={t("This shop is not in your customers yet.")}
        />
      ) : (
        <div className={`${BOX} shrink-0`}>
          <Row
            left={<IconBox name="shop" />}
            title={shop}
            sub={customer === null ? t("New customer") : balanceLabel(customer.balance)}
            right={
              <button
                type="button"
                aria-label={t`Remove ${shop}`}
                onClick={() => {
                  setCustomer(null);
                  setNewName(null);
                }}
                className="ui-focus rounded p-1 text-text-secondary hover:text-text"
              >
                <Icon name="close" size={17} />
              </button>
            }
          />
        </div>
      )}
      {lines.map(drawn)}
      <AddMore first={lines.length === 0}>
        {(close) => (
          <Finder<Goods>
            label={lines.length === 0 ? t("Product") : t("Another product")}
            autoFocus={lines.length > 0}
            find={async (query) => (variants ? (await listGoods({ filter: "all", query, category: null, offset: 0 })).rows : (await listProducts({ filter: "all", query, category: null, offset: 0 })).rows).slice(0, 6)}
            row={(item) => goodsRow(item, null)}
            onPick={(item) => {
              checked.setError(null);
              close();
              // one grid holds all sizes; cloth may be there twice, in two colours
              const once = (line: Line) => (isStyle(item) ? item.sizes.length > 0 && line.style?.id === item.id : line.product.id === item.id);
              setLines((now) => (now.some(once) ? now : [...now, lineOf(item)]));
            }}
            none={t("No product was found.")}
          />
        )}
      </AddMore>
      <div className="flex gap-3">
        <DayField label={t("Day")} value={date} max={today()} onChange={setDate} />
        <TextField label={t("Note")} value={note} maxLength={300} onChange={setNote} />
      </div>
      <p className="text-[12.5px] leading-[1.45] text-text-secondary">{t("No money now. The goods stay yours until the shop sells them.")}</p>
    </CheckedForm>
  );
}

/** What was given, what became of it, and the two ways to end it. */
export function GivenDetails({ row }: { row: Given }) {
  return (
    <>
      <Facts
        rows={[
          [t("Shop"), row.person],
          ...(row.phone === null ? [] : [[t("Phone"), row.phone] as [string, string]]),
          [t("Given"), givenText(row, row.base_qty)],
          [t("Given on"), dayLabel(row.day)],
          [t("Still with them"), row.left > 0 ? givenText(row, row.left) : t("Nothing")],
          ...(row.note === null ? [] : [[t("Note"), row.note] as [string, string]]),
          [t("Written by"), row.by],
        ]}
      />
      {row.moves.length > 0 && (
        <div className={`${BOX} shrink-0`}>
          {row.moves.map((move, index) => (
            <Row key={index} title={moveText(row, move)} sub={dayLabel(move.day)} onClick={move.sale_no === null ? undefined : () => openDialog({ kind: "sale", no: move.sale_no! })} />
          ))}
        </div>
      )}
      {row.left > 0 && (
        <div className="flex shrink-0 gap-2.5">
          <button type="button" onClick={() => openDialog({ kind: "given-back", row })} className={`${GHOST_BTN} flex-1`}>
            {t("Came back")}
          </button>
          <button type="button" onClick={() => openDialog({ kind: "given-sold", row })} className={`${MAIN_BTN} flex-1`}>
            {t("Sold")}
          </button>
        </div>
      )}
    </>
  );
}

/** All that is left in the unit on the screen, so a typed price means that unit; without a unit when it is no round number there. */
export function restIn(row: Pick<Given, "qty" | "unit" | "base_qty" | "left">, unit: string): { qty: number | null; unit: string | null } {
  const holds = unit === row.unit ? row.base_qty / row.qty : 1;
  const count = Math.round((row.left / holds) * 1000) / 1000;
  return count > 0 && Math.abs(count * holds - row.left) < 1e-9 ? { qty: count, unit } : { qty: null, unit: null };
}

/** Empty means all of it. */
function usePart(row: Given) {
  const [qty, setQty] = useState("");
  const [unit, setUnit] = useState(row.unit);
  const read = (): { given_id: string; qty: number | null; unit: string | null } | null => {
    const count = typedNumber(qty);
    if (count === null) return { given_id: row.id, ...restIn(row, unit) };
    return count > 0 ? { given_id: row.id, qty: count, unit } : null;
  };
  const units = givenUnits(row);
  const field = (
    <>
      <div className={`${BOX} shrink-0`}>
        <Row left={<IconBox name="shop" />} title={row.person} sub={<Named name={row.name}>{t`${row.name}, ${givenText(row, row.left)}, given on ${dayLabel(row.day)}`}</Named>} />
      </div>
      <div className="flex gap-3">
        <NumberField label={t("How many")} value={qty} placeholder={t("All")} after={units.length === 1 ? unit : undefined} onChange={setQty} />
        {units.length > 1 && <ChoiceField label={t("Unit")} value={unit} width={200} choices={units.map((item) => ({ label: item, on: item === unit, pick: () => setUnit(item) }))} />}
      </div>
    </>
  );
  return { read, field, unit };
}
const WRONG = "Write how many, as a number. Leave it empty for all.";

export function GivenBackForm({ row, busy, setBusy }: Busy & { row: Given }) {
  const part = usePart(row);
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const checked = useChecked(setBusy, closeDialog);
  return (
    <CheckedForm
      checked={checked}
      busy={busy}
      onCheck={() => {
        const item = part.read();
        if (item === null) checked.setError(WRONG);
        else if (date === "") checked.setError(t("Choose the day."));
        else void checked.check((id) => checkBack(id, { date, note: note.trim() || null, items: [item] }));
      }}
    >
      {part.field}
      <div className="flex gap-3">
        <DayField label={t("Day")} value={date} max={today()} onChange={setDate} />
        <TextField label={t("Note")} value={note} maxLength={300} onChange={setNote} />
      </div>
    </CheckedForm>
  );
}

export function GivenSoldForm({ row, shopKind, currency, busy, setBusy }: Busy & { row: Given; shopKind: Kind; currency: string }) {
  const part = usePart(row);
  const [kind, setKind] = useState<"retail" | "wholesale">(shopKind === "retail" ? "retail" : "wholesale");
  const [discount, setDiscount] = useState("");
  // its rates as they are now; an old product name that is not found leaves the line without a rate, the server says the rest
  const { data: goods } = useLoaded(`given-rates-${row.product_id}`, async () => ({ product: (await listProducts({ filter: "all", query: row.name, category: null, offset: 0 })).rows.find((item) => item.id === row.product_id) ?? null }));
  const product = goods?.product ?? null;
  const saved = product === null ? null : rateFor(product, kind);
  const holds = product === null ? 1 : (unitsOf(product).find((item) => item.name === part.unit)?.contains ?? 1);
  const [later, setLater] = useState(false);
  const [paid, setPaid] = useState("");
  const [method, setMethod] = useState<Method>("cash");
  const [due, setDue] = useState("");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  // the bill of the sale is wanted next
  const checked = useChecked(setBusy, (card) => {
    const no = saleNumber(card.saved);
    if (Number.isNaN(no)) closeDialog();
    else openDialog({ kind: "sale", no });
  });
  const submit = () => {
    const item = part.read();
    const off = typedNumber(discount);
    const now = later ? (typedNumber(paid) ?? 0) : null;
    if (item === null) checked.setError(WRONG);
    else if (Number.isNaN(off)) checked.setError(t("Discount: write only a number."));
    else if (Number.isNaN(now)) checked.setError(t("Paid now: write only a number."));
    else if (date === "") checked.setError(t("Choose the day of the sale."));
    else {
      void checked.check((id) =>
        checkSold(id, {
          date, note: note.trim() || null, items: [{ ...item, price: null }], price_kind: kind, bill_discount: off,
          paid: now, method: now === 0 ? null : method, due_on: later && due !== "" ? due : null,
        }),
      );
    }
  };
  return (
    <CheckedForm checked={checked} busy={busy} onCheck={submit}>
      {part.field}
      {product !== null && <RateText rate={saved === null ? null : Math.round(saved.rate * holds * 100) / 100} unit={part.unit} currency={currency} className="!min-h-0 px-0.5" />}
      <div className="flex gap-3">
        <NumberField label={t("Discount on the bill")} value={discount} after={currency} onChange={setDiscount} />
        {canChoose(shopKind, product === null ? [] : [product]) && (
          <ChoiceField
            label={tAt("Prices", "choice")}
            value={kind === "retail" ? t("Retail") : t("Wholesale")}
            choices={(["retail", "wholesale"] as const).map((item) => ({ label: item === "retail" ? t("Retail") : t("Wholesale"), on: item === kind, pick: () => setKind(item) }))}
          />
        )}
      </div>
      <div className="flex gap-3">
        <ChoiceField
          label={t("Payment")}
          value={later ? t("Pay later") : t("All paid")}
          choices={[
            { label: t("All paid"), on: !later, pick: () => setLater(false) },
            { label: t("Pay later"), hint: t("Pays later or pays some now"), on: later, pick: () => setLater(true) },
          ]}
        />
        <MethodField value={method} onPick={setMethod} />
      </div>
      {later && (
        <div className="flex gap-3">
          <NumberField label={t("Paid now")} value={paid} after={currency} onChange={setPaid} />
          <DayField label={t("Pays the rest on")} value={due} onChange={setDue} />
        </div>
      )}
      <div className="flex gap-3">
        <DayField label={t("Day")} value={date} max={today()} onChange={setDate} />
        <TextField label={t("Note on the bill")} value={note} maxLength={300} onChange={setNote} />
      </div>
    </CheckedForm>
  );
}
