"use client";

import { t } from "@/lib/businessWords";
import { useState } from "react";
import { closeDialog, openDialog } from "@/lib/businessDialogs";
import { checkTransfer, listPlaces, productPlaces, savePlace, type Place } from "@/lib/businessPlaces";
import { coloursOf } from "@/lib/businessStyles";
import { amount, listProducts, typedNumber, unitsOf, type Product } from "@/lib/businessWork";
import { CheckedForm, useChecked } from "./CheckedCard";
import { Facts } from "./CustomerDialogs";
import { Named } from "./DataView";
import { ChoiceField, NumberField, TextField, useSaver } from "./forms";
import { BOX, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Row } from "./parts";
import { Finder } from "./SaleForms";
import { useLoaded } from "./useLoaded";

/** Forms and details of the places of goods. */

type Busy = { busy: boolean; setBusy: (busy: boolean) => void };
export type Goods = Pick<Product, "id" | "name" | "base_unit"> & { units?: Product["units"] };

export function PlaceForm({ place, busy, setBusy }: Busy & { place: Place | null }) {
  const [name, setName] = useState(place?.name ?? "");
  const { save, error, setError } = useSaver(setBusy);
  const send = (remove: boolean) => {
    const body = { warehouse_id: place?.id ?? null, name: remove ? place!.name : name.trim(), remove };
    if (body.name === "") setError(t("Write the name of the place."));
    else void save(body, (id) => savePlace(id, body));
  };
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) send(false);
      }}
    >
      <TextField label={t("Name")} value={name} maxLength={60} autoFocus={place === null} onChange={setName} />
      <p className="text-[12.5px] leading-[1.45] text-text-secondary">
        {place === null
          ? t("A godown or another shop. It is empty at first. Send goods to it with Move goods.")
          : place.main
            ? t("This is your main shop. You buy, sell and count goods here.")
            : place.products > 0
              ? t("There are goods here. You can remove it when it is empty.")
              : t("Nothing is here.")}
      </p>
      <ErrorLine>{error}</ErrorLine>
      <button type="submit" disabled={busy} className={`${MAIN_BTN} w-full shrink-0`}>
        {busy ? t("Saving…") : t("Save")}
      </button>
      {place !== null && !place.main && place.products === 0 && (
        <button type="button" disabled={busy} onClick={() => send(true)} className={`${GHOST_BTN} w-full shrink-0 !text-bad`}>
          {t("Remove this place")}
        </button>
      )}
    </form>
  );
}

const quantities = (rows: readonly { name: string; qty: number }[], unit: string) => rows.map((row): [string, string] => [t`In ${row.name}`, `${amount(row.qty)} ${unit}`]);

/** One product in all places. */
export function GoodsDetails({ product, leader }: { product: Goods; leader: boolean }) {
  const { data, error } = useLoaded(`goods-${product.id}`, () => productPlaces(product.id));
  if (data === null) return error === null ? <p role="status" className="text-text-secondary">{t("Loading…")}</p> : <ErrorLine>{error}</ErrorLine>;
  return (
    <>
      <Facts rows={quantities(data.rows, product.base_unit)} />
      {data.rows.some((row) => row.main && row.qty < 0) && (
        <p className="leading-[1.5] text-text-secondary">{t("The shop sold more than it had. Move those goods here from the other place.")}</p>
      )}
      {leader && (
        <div className={`${BOX} shrink-0`}>
          <Row left={<IconBox name="arrowRight" />} title={t("Move goods")} sub={t("To another place")} onClick={() => openDialog({ kind: "move-goods", product, from: null })} />
        </div>
      )}
    </>
  );
}

/** Lines for the details of a product; nothing while all of it lies in the shop. */
export function LiesIn({ product }: { product: Goods }) {
  const { data } = useLoaded(`goods-${product.id}`, () => productPlaces(product.id));
  return data === null || data.rows.length < 2 ? null : <Facts rows={quantities(data.rows, product.base_unit)} />;
}

export function MoveGoodsForm({ product, from, busy, setBusy }: Busy & { product: Goods | null; from: string | null }) {
  const { data, error } = useLoaded("places", listPlaces);
  if (data === null) return error === null ? <p role="status" className="text-text-secondary">{t("Loading…")}</p> : <ErrorLine>{error}</ErrorLine>;
  if (data.rows.length < 2) {
    return (
      <>
        <p className="leading-[1.5] text-text-secondary">{t("You have only one place. Add a godown or branch first.")}</p>
        <button type="button" onClick={() => openDialog({ kind: "place-form", place: null })} className={`${MAIN_BTN} w-full shrink-0`}>
          {t("New place")}
        </button>
      </>
    );
  }
  return <Move places={data.rows} first={product} from={from} busy={busy} setBusy={setBusy} />;
}

function PlaceField({ label, places, value, onPick }: { label: string; places: readonly Place[]; value: Place; onPick: (place: Place) => void }) {
  return <ChoiceField label={label} value={value.name} width={220} choices={places.map((place) => ({ label: place.name, on: place.id === value.id, pick: () => onPick(place) }))} />;
}

function Move({ places, first, from: start, busy, setBusy }: Busy & { places: Place[]; first: Goods | null; from: string | null }) {
  const [product, setProduct] = useState<Goods | null>(first);
  const [unit, setUnit] = useState(first?.base_unit ?? "");
  const [qty, setQty] = useState("");
  const [from, setFrom] = useState(places.find((place) => place.id === start) ?? places[0]!);
  const [to, setTo] = useState(places.find((place) => place.id !== from.id)!);
  const checked = useChecked(setBusy, closeDialog);
  // opened from a place, only the base unit is known; the bigger ones are read here
  const { data: known } = useLoaded(`units-${product?.id}`, async () => (product === null || product.units !== undefined ? null : ((await listProducts({ filter: "all", query: product.name, category: null, offset: 0 })).rows.find((row) => row.id === product.id) ?? null)));
  const units = product === null ? [] : unitsOf({ base_unit: product.base_unit, units: product.units ?? (known?.id === product.id ? known.units : []) });
  const swap = (next: Place, side: "from" | "to") => {
    const [other, setOther] = side === "from" ? [to, setTo] : [from, setFrom];
    if (other.id === next.id) setOther(side === "from" ? from : to);
    (side === "from" ? setFrom : setTo)(next);
  };
  return (
    <CheckedForm
      checked={checked}
      busy={busy}
      onCheck={() => {
        const count = typedNumber(qty);
        if (product === null) checked.setError(t("Choose the product."));
        else if (count === null || !(count > 0)) checked.setError(t("Write how many, as a number."));
        else void checked.check((id) => checkTransfer(id, { product_id: product.id, qty: count, unit, from_id: from.id, to_id: to.id }));
      }}
    >
      {product === null ? (
        <Finder
          label={t("Product")}
          autoFocus
          find={async (query) => (await listProducts({ filter: "all", query, category: null, offset: 0 })).rows.slice(0, 6)}
          row={(item) => ({ key: item.id, title: item.name, colours: coloursOf(item), sub: item.category ?? "", right: `${amount(item.stock)} ${item.base_unit}` })}
          onPick={(item) => {
            setProduct(item);
            setUnit(item.base_unit);
          }}
          none={t("No product has this name.")}
        />
      ) : (
        <div className={`${BOX} shrink-0`}>
          <Row
            left={<IconBox name="box" />}
            title={<Named name={product.name} />}
            right={
              <button type="button" onClick={() => setProduct(null)} className="ui-focus shrink-0 rounded text-[13px] text-text-secondary hover:text-text">
                {t("Change")}
              </button>
            }
          />
        </div>
      )}
      <div className="flex gap-3">
        <PlaceField label={t("From")} places={places} value={from} onPick={(place) => swap(place, "from")} />
        <PlaceField label={t("To")} places={places} value={to} onPick={(place) => swap(place, "to")} />
      </div>
      {product !== null && (
        <div className="flex gap-3">
          <NumberField label={t("How many")} value={qty} autoFocus after={units.length === 1 ? product.base_unit : undefined} onChange={setQty} />
          {units.length > 1 && (
            <ChoiceField
              label={t("Unit")}
              value={unit}
              width={220}
              choices={units.map((item) => ({ label: item.name, hint: item.contains === 1 ? undefined : `${amount(item.contains)} ${product.base_unit}`, on: item.name === unit, pick: () => setUnit(item.name) }))}
            />
          )}
        </div>
      )}
    </CheckedForm>
  );
}
