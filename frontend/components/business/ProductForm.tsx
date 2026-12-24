"use client";

import { useState } from "react";
import Icon from "@/components/ui/icons";
import { addProduct, amount, editProduct, listProducts, typedNumber, type Opening, type Product, type ProductForm as Form } from "@/lib/businessWork";
import { useIsPhone } from "@/lib/useIsPhone";
import { EXAMPLE, NumberField, TextField, useSaver } from "./forms";
import { ErrorLine, MAIN_BTN } from "./parts";
import { LABEL } from "./SetupFields";
import { useLoaded } from "./useLoaded";

export const UNITS = ["piece", "kg", "gram", "litre", "packet", "box", "bottle", "bag", "metre", "dozen"];
const shown = (value: number | null) => (value === null ? "" : amount(value));

type Draft = {
  name: string;
  category: string;
  unit: string;
  retail: string;
  wholesale: string;
  low: string;
  qty: string;
  cost: string;
  units: { name: string; contains: string }[];
  nicknames: string;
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
});

/** What the form says, ready to send, or a sentence about the first mistake. */
export function readProductForm(draft: Draft): { form: Form; opening: Opening | null } | { mistake: string } {
  const name = draft.name.trim();
  const unit = draft.unit.trim();
  if (name === "") return { mistake: "Write the name of the product." };
  if (unit === "") return { mistake: "Write the unit, for example piece or kg." };
  const numbers = { retail: draft.retail, wholesale: draft.wholesale, low: draft.low, qty: draft.qty, cost: draft.cost };
  const label = { retail: "Retail price", wholesale: "Wholesale price", low: "Low stock at", qty: "Stock now", cost: "Buy price" };
  const read = {} as Record<keyof typeof numbers, number | null>;
  for (const key of Object.keys(numbers) as (keyof typeof numbers)[]) {
    read[key] = typedNumber(numbers[key]);
    if (Number.isNaN(read[key])) return { mistake: `${label[key]}: write only a number.` };
  }
  const units: Form["units"] = [];
  for (const row of draft.units) {
    const contains = typedNumber(row.contains);
    if (row.name.trim() === "" && contains === null) continue;
    if (row.name.trim() === "" || contains === null || Number.isNaN(contains) || contains <= 0) {
      return { mistake: "A box or pack needs a name and how many are in it." };
    }
    units.push({ name: row.name.trim(), contains });
  }
  if (read.cost !== null && (read.qty ?? 0) === 0) return { mistake: "Write how many you have, or leave buy price empty." };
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
    },
    opening: read.qty === null || read.qty === 0 ? null : { qty: read.qty, unit, cost: read.cost },
  };
}

/** A new product, or the details of one that is there. */
export default function ProductForm({
  product,
  currency,
  busy,
  setBusy,
}: {
  product: Product | null;
  currency: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const phone = useIsPhone();
  const [draft, setDraft] = useState(() => draftOf(product));
  const [more, setMore] = useState(product !== null && (product.units.length > 0 || product.nicknames.length > 0));
  const { save, error, setError } = useSaver(setBusy);
  const { data } = useLoaded("categories", () => listProducts({ filter: "all", query: "", category: null, offset: 0 }));
  const set = (part: Partial<Draft>) => {
    setError(null);
    setDraft((now) => ({ ...now, ...part }));
  };
  const setUnit = (at: number, part: Partial<Draft["units"][number]>) =>
    set({ units: draft.units.map((unit, index) => (index === at ? { ...unit, ...part } : unit)) });
  const unit = draft.unit.trim() || "unit";

  const submit = () => {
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
        if (!busy) submit();
      }}
    >
      <TextField label="Name" value={draft.name} maxLength={120} placeholder={EXAMPLE} autoFocus={!phone} onChange={(name) => set({ name })} />
      <div className="flex gap-3">
        <TextField label="Category" value={draft.category} maxLength={60} placeholder={EXAMPLE} suggestions={data?.categories ?? []} onChange={(category) => set({ category })} />
        <TextField label="Unit" value={draft.unit} maxLength={30} suggestions={UNITS} onChange={(next) => set({ unit: next })} />
      </div>
      <div className="flex gap-3">
        <NumberField label="Retail price" value={draft.retail} after={currency} onChange={(retail) => set({ retail })} />
        <NumberField label="Wholesale price" value={draft.wholesale} after={currency} onChange={(wholesale) => set({ wholesale })} />
      </div>
      {product === null && (
        <div className="flex gap-3">
          <NumberField label="Stock now" value={draft.qty} after={unit} onChange={(qty) => set({ qty })} />
          <NumberField label={`Buy price per ${unit}`} value={draft.cost} after={currency} onChange={(cost) => set({ cost })} />
        </div>
      )}
      <NumberField label="Tell me when stock is this or less" value={draft.low} after={unit} onChange={(low) => set({ low })} />

      {more ? (
        <>
          <fieldset className="flex flex-col gap-2.5">
            <legend className={LABEL}>Boxes and packs</legend>
            {draft.units.map((row, index) => (
              <div key={index} className="flex items-end gap-2">
                <TextField label="Name" value={row.name} maxLength={30} placeholder="carton" onChange={(name) => setUnit(index, { name })} />
                <NumberField label="Has" value={row.contains} after={unit} onChange={(contains) => setUnit(index, { contains })} />
                <button
                  type="button"
                  aria-label={`Remove unit ${row.name}`}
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
                <Icon name="plus" size={15} /> Add a box or pack
              </button>
            )}
          </fieldset>
          <TextField label="Other names, with commas" value={draft.nicknames} maxLength={400} placeholder={EXAMPLE} onChange={(nicknames) => set({ nicknames })} />
        </>
      ) : (
        <button
          type="button"
          onClick={() => setMore(true)}
          className="ui-focus inline-flex items-center gap-1.5 self-start rounded text-text-secondary hover:text-text max-lg:py-1.5"
        >
          <Icon name="chevronDown" size={15} /> Boxes, packs and other names
        </button>
      )}
      <ErrorLine>{error}</ErrorLine>
      <button type="submit" disabled={busy} className={`${MAIN_BTN} w-full shrink-0`}>
        {busy ? "Saving…" : product === null ? "Save product" : "Save changes"}
      </button>
    </form>
  );
}
