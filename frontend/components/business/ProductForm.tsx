"use client";

import { t } from "@/lib/businessWords";
import { useState, type ReactNode } from "react";
import Icon from "@/components/ui/icons";
import { addProduct, amount, editProduct, listProducts, typedNumber, type Opening, type Product, type ProductForm as Form } from "@/lib/businessWork";
import { addStyle, COLOURS, draftOf as styleDraft, joined, MAX_COLOURS, readStyleForm, type StyleForm, type StyleOpening, type Words } from "@/lib/businessStyles";
import { useIsPhone } from "@/lib/useIsPhone";
import { NumberField, TextField, useSaver } from "./forms";
import { ErrorLine, MAIN_BTN } from "./parts";
import { LABEL } from "./SetupFields";
import { useLoaded } from "./useLoaded";
import { halfWritten, PickField, VariantGrid, WordChips } from "./variantParts";

export const UNITS = ["piece", "kg", "gram", "litre", "packet", "box", "bottle", "bag", "metre", "dozen"];
const shown = (value: number | null) => (value === null ? "" : amount(value));

/** What stays when the person changes how the product is sold. */
export type Shared = { name: string; category: string; retail: string; wholesale: string; cost: string; about: string };
type Draft = Shared & {
  unit: string;
  low: string;
  qty: string;
  units: { name: string; contains: string }[];
  nicknames: string;
  about: string;
};

const draftOf = (product: Product | null): Draft => ({
  name: product?.name ?? "",
  category: product?.category ?? "",
  unit: product?.base_unit ?? "piece",
  retail: shown(product?.retail ?? null),
  wholesale: shown(product?.wholesale ?? null),
  low: shown(product?.low_stock_at ?? null),
  qty: "",
  cost: "",
  units: (product?.units ?? []).map((unit) => ({ name: unit.name, contains: amount(unit.contains) })),
  nicknames: (product?.nicknames ?? []).join(", "),
  about: product?.description ?? "",
});

/** What the form says, ready to send, or a sentence about the first mistake. */
export function readProductForm(draft: Draft): { form: Form; opening: Opening | null } | { mistake: string } {
  const name = draft.name.trim();
  const unit = draft.unit.trim();
  if (name === "") return { mistake: t("Write the name of the product.") };
  if (unit === "") return { mistake: t("Write the unit, for example piece or kg.") };
  const numbers = { retail: draft.retail, wholesale: draft.wholesale, low: draft.low, qty: draft.qty, cost: draft.cost };
  const label = { retail: t("Retail rate"), wholesale: t("Wholesale rate"), low: t("Low stock at"), qty: t("Stock now"), cost: t("Purchase rate") };
  const read = {} as Record<keyof typeof numbers, number | null>;
  for (const key of Object.keys(numbers) as (keyof typeof numbers)[]) {
    read[key] = typedNumber(numbers[key]);
    if (Number.isNaN(read[key])) return { mistake: t`${label[key]}: write only a number.` };
  }
  const units: Form["units"] = [];
  for (const row of draft.units) {
    const contains = typedNumber(row.contains);
    if (row.name.trim() === "" && contains === null) continue;
    if (row.name.trim() === "" || contains === null || Number.isNaN(contains) || contains <= 0) {
      return { mistake: t("A box or pack needs a name and how many are in it.") };
    }
    units.push({ name: row.name.trim(), contains });
  }
  if (read.cost !== null && (read.qty ?? 0) === 0) return { mistake: t("Write how many you have, or leave purchase rate empty.") };
  return {
    form: {
      name,
      category: draft.category.trim() || null,
      base_unit: unit,
      units,
      nicknames: draft.nicknames.split(",").map((item) => item.trim()).filter(Boolean).slice(0, 20),
      low_stock_at: read.low,
      retail: read.retail,
      wholesale: read.wholesale,
      description: draft.about.trim() || null,
    },
    opening: read.qty === null || read.qty === 0 ? null : { qty: read.qty, unit, cost: read.cost },
  };
}

/** The form of a product that only has colours: one row for each colour. */
function readColours(draft: Draft, colours: string[], cells: Record<string, string>): { form: StyleForm; opening: StyleOpening | null } | { mistake: string } {
  const plain = readProductForm({ ...draft, qty: "", cost: "" });
  if ("mistake" in plain) return plain;
  const { name, category, retail, wholesale, cost, about } = draft;
  const read = readStyleForm({ ...styleDraft(null), kind: "none", name, category, retail, wholesale, cost, about, colours, cells }, plain.form.base_unit);
  return "mistake" in read ? read : { ...read, form: { ...read.form, units: plain.form.units, low_stock_at: plain.form.low_stock_at } };
}

/** A new product, or the details of one that is there. */
export default function ProductForm({
  product,
  currency,
  busy,
  setBusy,
  head,
  start,
  onShared,
  words,
}: {
  product: Product | null;
  /** only in a shop with sizes and colours: the question above the fields, what was written before, and the colours */
  head?: ReactNode;
  start?: Shared;
  onShared?: (shared: Shared) => void;
  words?: Words;
  currency: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const phone = useIsPhone();
  const [draft, setDraft] = useState(() => ({ ...draftOf(product), ...start }));
  const [colours, setColours] = useState<string[]>([]);
  const [cells, setCells] = useState<Record<string, string>>({});
  const [more, setMore] = useState(product !== null && (product.units.length > 0 || product.nicknames.length > 0));
  const { save, error, setError } = useSaver(setBusy);
  const { data } = useLoaded("categories", () => listProducts({ filter: "all", query: "", category: null, offset: 0 }));
  const set = (part: Partial<Draft>) => {
    setError(null);
    const next = { ...draft, ...part };
    setDraft(next);
    onShared?.({ name: next.name, category: next.category, retail: next.retail, wholesale: next.wholesale, cost: next.cost, about: next.about });
  };
  const setUnit = (at: number, part: Partial<Draft["units"][number]>) =>
    set({ units: draft.units.map((unit, index) => (index === at ? { ...unit, ...part } : unit)) });
  const unit = draft.unit.trim() || "unit";

  const submit = () => {
    if (colours.length > 0) {
      const styled = readColours(draft, colours, cells);
      if ("mistake" in styled) return setError(styled.mistake);
      return void save(styled, (id) => addStyle(id, styled.form, styled.opening));
    }
    const read = readProductForm(draft);
    if ("mistake" in read) return setError(read.mistake);
    const { form, opening } = read;
    void save(read, (id) => (product === null ? addProduct(id, form, opening) : editProduct(id, product, form)));
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        const half = halfWritten(event.currentTarget);
        if (half === null) submit();
        else setError(half);
      }}
    >
      {head}
      <TextField label={t("Name")} value={draft.name} maxLength={120} autoFocus={!phone} onChange={(name) => set({ name })} />
      <div className="flex gap-3">
        {words === undefined ? (
          <TextField label={t("Category")} value={draft.category} maxLength={60} suggestions={data?.categories ?? []} onChange={(category) => set({ category })} />
        ) : (
          <PickField label={t("Category")} value={draft.category} maxLength={60} words={joined(words.categories, data?.categories ?? [])} onChange={(category) => set({ category })} />
        )}
        <TextField label={t("Unit")} value={draft.unit} maxLength={30} suggestions={UNITS} onChange={(next) => set({ unit: next })} />
      </div>
      <div className="flex gap-3">
        <NumberField label={t("Retail rate")} value={draft.retail} after={currency} onChange={(retail) => set({ retail })} />
        <NumberField label={t("Wholesale rate")} value={draft.wholesale} after={currency} onChange={(wholesale) => set({ wholesale })} />
      </div>
      {words !== undefined && (
        <WordChips
          title={t("Colours, if it has any")}
          own={t("Write a colour")}
          maxLength={24}
          dots
          words={joined(words.colours, COLOURS)}
          chosen={colours}
          onChange={(next) => {
            setError(next.length > MAX_COLOURS ? t`One product can have ${MAX_COLOURS} colours.` : null);
            setColours(next.slice(0, MAX_COLOURS));
          }}
        />
      )}
      {colours.length > 0 && (
        <>
          <div>
            <p className={LABEL}>{t("Stock now")}</p>
            <VariantGrid
              mode="edit"
              sizes={[]}
              colours={colours}
              cells={cells}
              numbers={(text) => typedNumber(text) || 0}
              onChange={(key, text) => {
                setError(null);
                setCells((now) => ({ ...now, [key]: text }));
              }}
            />
          </div>
          <NumberField label={t`Purchase rate per ${unit}`} value={draft.cost} after={currency} onChange={(cost) => set({ cost })} />
        </>
      )}
      {product === null && colours.length === 0 && (
        <div className="flex gap-3">
          <NumberField label={t("Stock now")} value={draft.qty} after={unit} onChange={(qty) => set({ qty })} />
          <NumberField label={t`Purchase rate per ${unit}`} value={draft.cost} after={currency} onChange={(cost) => set({ cost })} />
        </div>
      )}
      <TextField label={t("About it, if you want")} value={draft.about} maxLength={500} onChange={(about) => set({ about })} />
      <NumberField label={t("Tell me when stock is this or less")} value={draft.low} after={unit} onChange={(low) => set({ low })} />

      {more ? (
        <>
          <fieldset className="flex flex-col gap-2.5">
            <legend className={LABEL}>{t("Boxes and packs")}</legend>
            {draft.units.map((row, index) => (
              <div key={index} className="flex items-end gap-2">
                <TextField label={t("Name")} value={row.name} maxLength={30} onChange={(name) => setUnit(index, { name })} />
                <NumberField label={t("Has")} value={row.contains} after={unit} onChange={(contains) => setUnit(index, { contains })} />
                <button
                  type="button"
                  aria-label={t`Remove unit ${row.name}`}
                  onClick={() => set({ units: draft.units.filter((_, at) => at !== index) })}
                  className="ui-focus grid h-11 w-9 shrink-0 place-items-center rounded-lg text-text-secondary hover:text-text max-lg:h-[50px]"
                >
                  <Icon name="close" size={17} />
                </button>
              </div>
            ))}
            {draft.units.length < 10 && (
              <button
                type="button"
                onClick={() => set({ units: [...draft.units, { name: "", contains: "" }] })}
                className="ui-focus inline-flex items-center gap-1.5 self-start rounded text-text-secondary hover:text-text max-lg:py-1.5"
              >
                <Icon name="plus" size={15} />{" "}{t("Add a box or pack")}
              </button>
            )}
          </fieldset>
          {colours.length === 0 && <TextField label={t("Other names, with commas")} value={draft.nicknames} maxLength={400} onChange={(nicknames) => set({ nicknames })} />}
        </>
      ) : (
        <button
          type="button"
          onClick={() => setMore(true)}
          className="ui-focus inline-flex items-center gap-1.5 self-start rounded text-text-secondary hover:text-text max-lg:py-1.5"
        >
          <Icon name="chevronDown" size={15} /> {colours.length === 0 ? t("Boxes, packs and other names") : t("Boxes and packs")}
        </button>
      )}
      <ErrorLine>{error}</ErrorLine>
      <button type="submit" disabled={busy} className={`${MAIN_BTN} w-full shrink-0`}>
        {busy ? t("Saving…") : product === null ? t("Save product") : t("Save changes")}
      </button>
    </form>
  );
}
