"use client";

import { t, tAt } from "@/lib/businessWords";
import { useRef, useState } from "react";
import Icon from "@/components/ui/icons";
import { businessErrorMessage } from "@/lib/businessApi";
import { closeDialog, openDialog } from "@/lib/businessDialogs";
import {
  checkPurchase,
  checkPurchaseCancel,
  checkPurchaseReturn,
  findProducts,
  listSuppliers,
  type Purchase,
  type PurchaseForm as Body,
  type Supplier,
} from "@/lib/businessPurchases";
import { returnable, today, type Method } from "@/lib/businessSales";
import { across, cellKey, COLOURS, coloursOf, costText, isStyle, joined, MAX_COLOURS, MAX_SIZES, partText, same, SIZE_SETS, type Goods, type Style } from "@/lib/businessStyles";
import { amount, PHOTO_TYPES, typedNumber, unitsOf, uploadPhoto, type Product, type SentFile } from "@/lib/businessWork";
import { CheckedForm, useChecked } from "./CheckedCard";
import { Named } from "./DataView";
import { ChoiceField, NumberField, TextField } from "./forms";
import { BOX, ErrorLine, IconBox, Row } from "./parts";
import { UNITS } from "./ProductForm";
import { DayField, Finder, MethodField, pricesOf } from "./SaleForms";
import { AddMore, BackRows, CameGrid, goodsRow } from "./StyleLines";
import { owedLabel } from "./SupplierDialogs";
import { Chip, WordChips } from "./variantParts";

type Busy = { busy: boolean; setBusy: (busy: boolean) => void };

/** product null: something new, with its own selling rate */
export type PurchaseLine = {
  key: number; product: Product | null; name: string; qty: string; unit: string; cost: string; discount: string; retail: string; expiry: string;
  /** a product in sizes or colours that is there; product is one of its rows */
  style?: Style;
  /** with sizes or colours: how many came of each, by cellKey */
  sizes?: string[]; colours?: string[]; cells?: Record<string, string>;
};
const parted = (line: PurchaseLine) => (line.sizes ?? []).length + (line.colours ?? []).length > 0;
export type PurchaseDraft = {
  supplier: Pick<Supplier, "id"> | null;
  billNo: string;
  lines: readonly PurchaseLine[];
  extra: string;
  tax: string;
  part: boolean;
  paid: string;
  method: Method;
  date: string;
  photo: SentFile | null;
};

/** What was typed, as the server wants it, or what is wrong with it. */
export function readPurchase(draft: PurchaseDraft): { form: Body } | { mistake: string } {
  if (draft.supplier === null) return { mistake: t("Choose the supplier.") };
  if (draft.lines.length === 0) return { mistake: t("Add at least one product.") };
  const items: Body["items"] = [];
  for (const line of draft.lines) {
    const [qty, cost, discount, retail] = [line.qty, line.cost, line.discount, line.retail].map(typedNumber) as (number | null)[];
    if (!parted(line) && (qty === null || !(qty! > 0))) return { mistake: t`${line.name}: write how many came, as a number.` };
    if (line.unit.trim() === "") return { mistake: t`${line.name}: write the unit, for example piece or kg.` };
    // an empty price is not free: 0 has to be written
    if (cost === null || Number.isNaN(cost)) return { mistake: t`${line.name}: write the purchase rate as a number. For free goods write 0.` };
    if (Number.isNaN(discount)) return { mistake: t`${line.name}: write the discount as a number.` };
    if (Number.isNaN(retail)) return { mistake: t`${line.name}: write the retail rate as a number.` };
    if (parted(line)) {
      const { sizes = [], colours = [] } = line;
      if (sizes.length > MAX_SIZES) return { mistake: t`${line.name}: at most ${MAX_SIZES} sizes.` };
      if (colours.length > MAX_COLOURS) return { mistake: t`${line.name}: at most ${MAX_COLOURS} colours.` };
      const before = items.length;
      for (const colour of across(colours)) {
        for (const size of across(sizes)) {
          const came = typedNumber(line.cells?.[cellKey(colour, size)] ?? "");
          if (Number.isNaN(came)) return { mistake: t`${line.name}, ${partText({ colour, size })}: write only a number.` };
          if (came === null || came === 0) continue;
          const row = line.style?.rows.find((item) => same(item.colour, colour) && same(item.size, size));
          items.push({
            product_id: row?.id ?? null,
            new_product: row === undefined ? { name: line.name, category: null, retail: line.style === undefined ? retail! : null, wholesale: null, size, colour } : null,
            qty: came, unit: line.unit.trim(), cost: cost!, discount: null, expiry: line.expiry || null,
          });
        }
      }
      if (items.length === before) return { mistake: t`${line.name}: write how many came.` };
      continue;
    }
    items.push({
      product_id: line.product?.id ?? null, new_product: line.product === null ? { name: line.name, category: null, retail: retail!, wholesale: null } : null,
      qty: qty!, unit: line.unit.trim(), cost: cost!, discount: discount!, expiry: line.expiry || null,
    });
  }
  if (items.length > 200) return { mistake: t("This is too much for one bill. Make two.") };
  const [extra, tax] = [typedNumber(draft.extra), typedNumber(draft.tax)];
  if (Number.isNaN(extra)) return { mistake: t("Delivery: write only a number.") };
  if (Number.isNaN(tax)) return { mistake: t("Tax: write only a number.") };
  const paid = draft.part ? (typedNumber(draft.paid) ?? 0) : null;
  if (Number.isNaN(paid)) return { mistake: tAt("Paid now: write only a number.", "to others") };
  if (draft.date === "") return { mistake: t("Choose the day of the bill.") };
  return {
    form: {
      person_id: draft.supplier.id, bill_no: draft.billNo.trim() || null, date: draft.date, items, extra_cost: extra, tax, paid,
      method: paid === 0 ? null : draft.method, file_id: draft.photo?.id ?? null,
    },
  };
}

const purchaseNumber = (saved: string | null) => Number(/^Purchase (\d+) is saved\.$/.exec(saved ?? "")?.[1] ?? Number.NaN);

export function PurchaseForm({ person, expiry, variants = false, currency, busy, setBusy }: Busy & { person: Supplier | null; expiry: boolean; variants?: boolean; currency: string }) {
  const [supplier, setSupplier] = useState<Supplier | null>(person);
  const [billNo, setBillNo] = useState("");
  const [lines, setLines] = useState<PurchaseLine[]>([]);
  const [extra, setExtra] = useState("");
  const [tax, setTax] = useState("");
  const [part, setPart] = useState(false);
  const [paid, setPaid] = useState("");
  const [method, setMethod] = useState<Method>("cash");
  const [date, setDate] = useState(today);
  const [photo, setPhoto] = useState<SentFile | null>(null);
  const next = useRef(0);
  const checked = useChecked(setBusy, (card) => {
    const no = purchaseNumber(card.saved);
    if (Number.isNaN(no)) closeDialog();
    else openDialog({ kind: "purchase", no });
  });
  const change = (key: number, more: Partial<PurchaseLine>) => setLines((now) => now.map((line) => (line.key === key ? { ...line, ...more } : line)));
  const add = (item: Goods | null, name: string) => {
    checked.setError(null);
    if (item !== null && lines.some((line) => (line.style ?? line.product)?.id === item.id && isStyle(item))) return;
    const style = item !== null && isStyle(item) ? item : undefined;
    const product = style?.rows[0] ?? (item as Product | null);
    next.current += 1;
    const key = next.current;
    setLines((now) => [...now, { key, product, name, qty: "", unit: product?.base_unit ?? "piece", cost: "", discount: "", retail: "", expiry: "", ...(style && { style, sizes: style.sizes, colours: style.colours, cells: {} }) }]);
  };
  const submit = () => {
    const read = readPurchase({ supplier, billNo, lines, extra, tax, part, paid, method, date, photo });
    if ("mistake" in read) checked.setError(read.mistake);
    else void checked.check((id) => checkPurchase(id, read.form));
  };

  return (
    <CheckedForm checked={checked} busy={busy} onCheck={submit}>
      {supplier === null ? (
        <Finder<Supplier>
          label={t("Supplier")}
          autoFocus
          find={async (query) => (await listSuppliers({ query, owing: false, offset: 0, limit: 6 })).rows}
          row={(item) => ({ key: item.id, title: item.name, sub: item.phone ?? "", right: owedLabel(item.balance) })}
          onPick={setSupplier}
          none={t("No supplier was found. Add the supplier first.")}
        />
      ) : (
        <div className={`${BOX} shrink-0`}>
          <Row
            left={<IconBox name="truck" />}
            title={supplier.name}
            sub={owedLabel(supplier.balance)}
            right={<RemoveButton name={supplier.name} onClick={() => setSupplier(null)} />}
          />
        </div>
      )}
      <div className="flex gap-3">
        <TextField label={t("Bill number")} value={billNo} maxLength={40} onChange={setBillNo} />
        <DayField label={t("Day")} value={date} max={today()} onChange={setDate} />
      </div>

      {lines.length > 0 && (
        <div className={`${BOX} shrink-0`}>
          {lines.map((line) => (
            <LineFields key={line.key} line={line} expiry={expiry} variants={variants} onChange={(more) => change(line.key, more)} onRemove={() => setLines((now) => now.filter((item) => item.key !== line.key))} />
          ))}
        </div>
      )}
      <AddMore first={!variants || lines.length === 0}>
        {(close) => (
          <Finder<Goods>
            label={lines.length === 0 ? t("Product") : t("Another product")}
            autoFocus={variants && lines.length > 0}
            find={findProducts}
            row={(item) => ({ ...goodsRow(item, null), right: item.cost === undefined || item.cost === null ? "" : t`last ${isStyle(item) ? costText(item) : amount(item.cost)}` })}
            onPick={(item) => {
              add(item, item.name);
              close();
            }}
            onNew={(name) => {
              add(null, name);
              close();
            }}
            none={t("No product was found.")}
          />
        )}
      </AddMore>

      <div className="flex gap-3">
        <NumberField label={t("Delivery cost")} value={extra} after={currency} onChange={setExtra} />
        <NumberField label={t("Tax on the bill")} value={tax} after={currency} onChange={setTax} />
      </div>
      <div className="flex gap-3">
        <ChoiceField
          label={t("Payment")}
          value={part ? tAt("Pay later", "to others") : tAt("All paid", "to others")}
          choices={[
            { label: tAt("All paid", "to others"), on: !part, pick: () => setPart(false) },
            { label: tAt("Pay later", "to others"), hint: t("You pay later or pay some now"), on: part, pick: () => setPart(true) },
          ]}
        />
        <MethodField value={method} onPick={setMethod} />
      </div>
      {part && <NumberField label={tAt("Paid now", "to others")} value={paid} after={currency} onChange={setPaid} />}
      <PhotoField photo={photo} onChange={setPhoto} />
    </CheckedForm>
  );
}

function RemoveButton({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={t`Remove ${name}`} onClick={onClick} className="ui-focus shrink-0 rounded p-1 text-text-secondary hover:text-text">
      <Icon name="close" size={17} />
    </button>
  );
}

function LineFields({
  line,
  expiry,
  variants,
  onChange,
  onRemove,
}: {
  line: PurchaseLine;
  expiry: boolean;
  variants: boolean;
  onChange: (more: Partial<PurchaseLine>) => void;
  onRemove: () => void;
}) {
  const { product } = line;
  const units = product === null ? [] : unitsOf(product);
  const size = units.find((unit) => unit.name === line.unit)?.contains ?? 1;
  const last = (line.style ?? product)?.cost ?? null;
  const lastText = line.style === undefined ? amount(last === null ? null : Math.round(last * size * 100) / 100) : costText(line.style, size);
  const parts = parted(line);
  return (
    <fieldset className="flex min-w-0 flex-col gap-3 border-t border-row-line px-4 py-3.5 first:border-t-0">
      <legend className="sr-only">{line.name}</legend>
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 font-medium [overflow-wrap:anywhere]">
          <Named name={line.name} colours={line.style?.colours ?? (product === null ? line.colours : coloursOf(product))} />
          <span className="mt-0.5 block text-[12.5px] font-normal text-text-secondary">
            {product === null ? t("New product") : line.style !== undefined ? goodsRow(line.style, null).sub : t`${amount(product.stock)} ${product.base_unit} in stock`}
          </span>
        </p>
        <RemoveButton name={line.name} onClick={onRemove} />
      </div>
      {product === null && variants && <NewParts line={line} onChange={onChange} />}
      {parts && <CameGrid own={line.style !== undefined} sizes={line.sizes ?? []} colours={line.colours ?? []} cells={line.cells ?? {}} onChange={onChange} />}
      <div className="grid grid-cols-2 gap-3">
        {!parts && <NumberField label={t("How many")} value={line.qty} autoFocus after={units.length === 1 ? line.unit : undefined} onChange={(qty) => onChange({ qty })} />}
        {product === null ? (
          <TextField label={t("Unit")} value={line.unit} maxLength={30} suggestions={UNITS} onChange={(unit) => onChange({ unit })} />
        ) : (
          units.length > 1 && (
            <ChoiceField
              label={t("Unit")}
              value={line.unit}
              width={220}
              choices={units.map(({ name, contains }) => ({
                label: name,
                hint: contains === 1 ? undefined : `${amount(contains)} ${product.base_unit}`,
                on: name === line.unit,
                pick: () => onChange({ unit: name }),
              }))}
            />
          )
        )}
        <NumberField
          label={t`Purchase rate per ${line.unit.trim() || "unit"}`}
          value={line.cost}
          placeholder={last === null ? "0" : t`last ${lastText}`}
          onChange={(cost) => onChange({ cost })}
        />
        {!parts && <NumberField label={t("Discount")} value={line.discount} onChange={(discount) => onChange({ discount })} />}
        {product === null && <NumberField label={t`Retail rate per ${line.unit.trim() || "unit"}`} value={line.retail} onChange={(retail) => onChange({ retail })} />}
        {expiry && <DayField label={t("Expires")} value={line.expiry} onChange={(day) => onChange({ expiry: day })} />}
      </div>
    </fieldset>
  );
}

/** A new product on the bill may come in sizes and colours too. */
function NewParts({ line, onChange }: { line: PurchaseLine; onChange: (more: Partial<PurchaseLine>) => void }) {
  const [open, setOpen] = useState(parted(line));
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="ui-focus self-start rounded text-text-secondary hover:text-text">
        <Icon name="plus" size={15} className="mr-1 inline-block align-[-2px]" />
        {t("It has sizes or colours")}
      </button>
    );
  }
  const { sizes = [], colours = [] } = line;
  return (
    <>
      <WordChips title={t("Colours")} dots words={COLOURS} chosen={colours} own={t("Write a colour")} maxLength={24} onChange={(next) => onChange({ colours: next })} />
      <div>
        <div className="mb-2 flex flex-wrap gap-2">
          {SIZE_SETS.map((set) => (
            <Chip key={set.name} on={false} onClick={() => onChange({ sizes: joined(sizes, set.sizes) })}>
              {set.name}
            </Chip>
          ))}
        </div>
        <WordChips title={t("Sizes")} words={[]} chosen={sizes} own={t("Write a size")} maxLength={12} onChange={(next) => onChange({ sizes: next })} />
      </div>
    </>
  );
}

/** The photo is kept with the bill; it is not read here. */
function PhotoField({ photo, onChange }: { photo: SentFile | null; onChange: (photo: SentFile | null) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const read = async (chosen: File) => {
    setReading(true);
    setError(null);
    try {
      onChange(await uploadPhoto(chosen));
    } catch (reason) {
      setError(businessErrorMessage(reason));
    } finally {
      setReading(false);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <input
        ref={picker}
        type="file"
        accept={PHOTO_TYPES}
        hidden
        aria-label={t("Photo of the bill")}
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          if (chosen !== undefined) void read(chosen);
          event.target.value = "";
        }}
      />
      <div className={`${BOX} shrink-0`}>
        {photo === null ? (
          <Row left={<IconBox name="camera" />} title={reading ? t("Reading…") : t("Photo of the bill")} sub={t("Kept with the bill, if you want")} onClick={() => !reading && picker.current?.click()} />
        ) : (
          <Row left={<IconBox name="image" />} title={photo.name} sub={t("Kept with the bill")} right={<RemoveButton name="the photo" onClick={() => onChange(null)} />} />
        )}
      </div>
      <ErrorLine>{error}</ErrorLine>
    </div>
  );
}

export function PurchaseReturnForm({ bill, variants = false, currency = "", busy, setBusy }: Busy & { bill: Purchase; variants?: boolean; currency?: string }) {
  const items = returnable(bill);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const prices = pricesOf(bill.items);
  const checked = useChecked(setBusy, () => openDialog({ kind: "purchase", no: bill.no }));
  const submit = () => {
    const back: { product_id: string; qty: number; unit: string }[] = [];
    for (const { product_id, name, unit } of items) {
      const qty = typedNumber(typed[product_id] ?? "");
      if (qty === null || qty === 0) continue;
      if (Number.isNaN(qty)) return checked.setError(t`${name}: write how many, as a number.`);
      back.push({ product_id, qty, unit });
    }
    if (back.length === 0) return checked.setError(t("Write how many go back."));
    void checked.check((id) => checkPurchaseReturn(id, bill.no, { items: back, note: note.trim() || null, date: today() }));
  };
  return (
    <CheckedForm checked={checked} busy={busy} onCheck={submit}>
      {variants && (
        <BackRows sold="bought" items={items.map((item) => ({ ...item, price: prices.get(item.product_id) ?? null }))} typed={typed} currency={currency} onType={(id, value) => setTyped((now) => ({ ...now, [id]: value }))} />
      )}
      {!variants && items.map(({ product_id, name, unit, left }) => (
        <NumberField
          key={product_id}
          label={t`${name} (up to ${amount(left)})`}
          value={typed[product_id] ?? ""}
          after={unit}
          onChange={(value) => setTyped((now) => ({ ...now, [product_id]: value }))}
        />
      ))}
      <p className="leading-[1.5] text-text-secondary">{t("You have to pay the supplier less for these goods.")}</p>
      <TextField label={t("Note")} value={note} maxLength={300} onChange={setNote} />
    </CheckedForm>
  );
}

export function PurchaseCancelForm({ bill, busy, setBusy }: Busy & { bill: Purchase }) {
  const [reason, setReason] = useState("");
  const checked = useChecked(setBusy, () => openDialog({ kind: "purchase", no: bill.no }));
  return (
    <CheckedForm
      checked={checked}
      busy={busy}
      saveLabel={t("Cancel this bill")}
      onCheck={() => {
        if (reason.trim() === "") checked.setError(t("Write why you cancel the bill."));
        else void checked.check((id) => checkPurchaseCancel(id, bill.no, { reason: reason.trim(), date: today() }));
      }}
    >
      <p className="leading-[1.5] text-text-secondary">{t("The goods are removed from stock. The bill stays in the list as cancelled.")}</p>
      <TextField label={t("Why")} value={reason} maxLength={200} onChange={setReason} />
    </CheckedForm>
  );
}
