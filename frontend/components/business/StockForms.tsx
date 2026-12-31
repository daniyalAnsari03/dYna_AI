"use client";

import { t } from "@/lib/businessWords";
import { useState } from "react";
import { amount, changeStock, countStock, REASONS, typedNumber, type Product, type Reason } from "@/lib/businessWork";
import { useIsPhone } from "@/lib/useIsPhone";
import { ChoiceField, NumberField, TextField, useSaver } from "./forms";
import { ErrorLine, MAIN_BTN } from "./parts";
import { ThaanPicker } from "./ThaanPicker";

type Props = { product: Product; currency: string; busy: boolean; setBusy: (busy: boolean) => void };

const unitsOf = (product: Product) => [{ name: product.base_unit, contains: 1 }, ...product.units];

/** Base and bigger units; one unit needs no choice. */
function UnitField({ product, unit, onPick }: { product: Product; unit: string; onPick: (unit: string) => void }) {
  return (
    <ChoiceField
      label={t("Unit")}
      value={unit}
      width={220}
      choices={unitsOf(product).map(({ name, contains }) => ({
        label: name,
        hint: name === product.base_unit ? undefined : `${amount(contains)} ${product.base_unit}`,
        on: name === unit,
        pick: () => onPick(name),
      }))}
    />
  );
}

/** "35 piece now, 47 piece after saving". The server works it out again. */
function Outlook({ product, after }: { product: Product; after: number | null }) {
  return (
    <p className="leading-[1.5] text-text-secondary">
      {t("In dYna:")}{" "}<span className="font-medium text-text">{amount(product.stock)} {product.base_unit}</span>
      {after !== null && (
        <>
          {" "}→ <span className="font-medium text-text">{amount(Math.round(after * 1000) / 1000)} {product.base_unit}</span>
        </>
      )}
    </p>
  );
}

const factor = (product: Product, unit: string) => unitsOf(product).find((item) => item.name === unit)?.contains ?? 1;

/** Goods that came in or went out without a sale. */
export function StockForm({ product, currency, busy, setBusy }: Props) {
  const phone = useIsPhone();
  const [reason, setReason] = useState<Reason>("received");
  const [unit, setUnit] = useState(product.base_unit);
  const [qty, setQty] = useState("");
  const [cost, setCost] = useState("");
  const [note, setNote] = useState("");
  const { save, error, setError, asking } = useSaver(setBusy);
  const about = REASONS.find((item) => item.reason === reason)!;
  const count = typedNumber(qty);
  const good = count !== null && count > 0;

  const submit = () => {
    const price = typedNumber(cost);
    if (!good) return setError(t("Write how many, as a number."));
    if (Number.isNaN(price)) return setError(t("Purchase rate: write only a number."));
    const body = { change: count, unit, reason, cost: reason === "received" ? price : null, note: note.trim() || null };
    void save(body, (id) => changeStock(id, product.id, body));
  };

  if (asking.question !== null) return <ThaanPicker asking={asking} busy={busy} />;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) submit();
      }}
    >
      <ChoiceField
        label={t("What happened")}
        value={about.label}
        width={300}
        choices={REASONS.map((item) => ({ label: item.label, hint: item.text, on: item.reason === reason, pick: () => setReason(item.reason) }))}
      />
      <div className="flex gap-3">
        <NumberField label={t("How many")} value={qty} autoFocus={!phone} after={product.units.length === 0 ? product.base_unit : undefined} onChange={setQty} />
        {product.units.length > 0 && <UnitField product={product} unit={unit} onPick={setUnit} />}
      </div>
      {reason === "received" && <NumberField label={t`Purchase rate per ${unit}`} value={cost} after={currency} onChange={setCost} />}
      <TextField label={t("Note")} value={note} maxLength={300} onChange={setNote} />
      <Outlook product={product} after={good ? product.stock + count * factor(product, unit) * (about.comes ? 1 : -1) : null} />
      <ErrorLine>{error}</ErrorLine>
      <button type="submit" disabled={busy} className={`${MAIN_BTN} w-full shrink-0`}>
        {busy ? t("Saving…") : t("Save")}
      </button>
    </form>
  );
}

/** What was really counted on the shelf. */
export function CountForm({ product, busy, setBusy }: Props) {
  const phone = useIsPhone();
  const [unit, setUnit] = useState(product.base_unit);
  const [qty, setQty] = useState("");
  const { save, error, setError, asking } = useSaver(setBusy);
  const count = typedNumber(qty);
  const good = count !== null && !Number.isNaN(count);
  if (asking.question !== null) return <ThaanPicker asking={asking} busy={busy} />;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        if (!good) setError(t("Write how many you counted, as a number."));
        else void save({ count, unit }, (id) => countStock(id, product.id, count, unit));
      }}
    >
      <div className="flex gap-3">
        <NumberField label={t("Counted")} value={qty} autoFocus={!phone} after={product.units.length === 0 ? product.base_unit : undefined} onChange={setQty} />
        {product.units.length > 0 && <UnitField product={product} unit={unit} onPick={setUnit} />}
      </div>
      {product.with_others !== undefined && <p className="leading-[1.5] text-text-secondary">{t("With other shops:")}{" "}{amount(product.with_others)} {product.base_unit}{t(". Count them too.")}</p>}
      <Outlook product={product} after={good ? count * factor(product, unit) : null} />
      <ErrorLine>{error}</ErrorLine>
      <button type="submit" disabled={busy} className={`${MAIN_BTN} w-full shrink-0`}>
        {busy ? t("Saving…") : t("Save count")}
      </button>
    </form>
  );
}
