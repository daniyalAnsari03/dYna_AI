"use client";

import { t } from "@/lib/businessWords";
import { useState } from "react";
import { closeDialog, openDialog } from "@/lib/businessDialogs";
import {
  addSupplier,
  checkSupplierPayment,
  editSupplier,
  getSupplierLedger,
  type Supplier,
  type SupplierLedgerKind,
} from "@/lib/businessPurchases";
import { dayLabel, today, type Method } from "@/lib/businessSales";
import { amount, typedNumber, zone } from "@/lib/businessWork";
import { CheckedForm, useChecked } from "./CheckedCard";
import { Facts } from "./CustomerDialogs";
import { DataTable } from "./DataView";
import { NumberField, PhoneField, TextField, useSaver } from "./forms";
import { BOX, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Row } from "./parts";
import { DayField, MethodField } from "./SaleForms";
import { useLoaded } from "./useLoaded";

type Busy = { busy: boolean; setBusy: (busy: boolean) => void };

/** The balance as it is stored: below zero the shop owes. */
export const owedLabel = (balance: number) => (balance < 0 ? t`${amount(-balance)} to pay` : balance === 0 ? t("Nothing to pay") : t`${amount(balance)} paid early`);

export function SupplierForm({ person, currency, busy, setBusy }: Busy & { person: Supplier | null; currency: string }) {
  const [name, setName] = useState(person?.name ?? "");
  const [phone, setPhone] = useState(person?.phone ?? "");
  const [opening, setOpening] = useState("");
  const { save, error, setError } = useSaver(setBusy);
  const submit = () => {
    const before = typedNumber(opening);
    if (name.trim() === "") return setError(t("Write the name of the supplier."));
    if (Number.isNaN(before)) return setError(t("Old money to pay: write only a number."));
    const form = { name: name.trim(), phone: phone.trim() || null };
    void save({ form, before }, (id) => (person === null ? addSupplier(id, form, before) : editSupplier(id, person, form)));
  };
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) submit();
      }}
    >
      <TextField label={t("Name")} value={name} maxLength={80} autoFocus={person === null} onChange={setName} />
      <div className="flex gap-3">
        <PhoneField value={phone} onChange={setPhone} />
        {person === null && <NumberField label={t("Old money you have to pay")} value={opening} after={currency} onChange={setOpening} />}
      </div>
      <ErrorLine>{error}</ErrorLine>
      <button type="submit" disabled={busy} className={`${MAIN_BTN} w-full shrink-0`}>
        {busy ? t("Saving…") : t("Save")}
      </button>
    </form>
  );
}

export function SupplierDetails({ person, currency }: { person: Supplier; currency: string }) {
  return (
    <>
      <Facts rows={[[t("Balance"), owedLabel(person.balance)], ...(person.phone === null ? [] : [[t("Phone"), person.phone] as [string, string]])]} />
      <p className="px-0.5 text-[12.5px] text-text-secondary">{t("Amounts in")}{" "}{currency}</p>
      <div className="flex shrink-0 gap-2.5">
        <button type="button" onClick={() => openDialog({ kind: "supplier-payment", person })} className={`${GHOST_BTN} flex-1`}>
          {t("Payment")}
        </button>
        <button type="button" onClick={() => openDialog({ kind: "new-purchase", person })} className={`${MAIN_BTN} flex-1`}>
          {t("New bill")}
        </button>
      </div>
      <div className={`${BOX} shrink-0`}>
        <Row left={<IconBox name="file" />} title={t("Money history")} sub={t("Bills, payments and returns of the last 90 days")} onClick={() => openDialog({ kind: "supplier-ledger", person })} />
        <Row left={<IconBox name="pencil" />} title={t("Change")} sub={t("Name and phone")} onClick={() => openDialog({ kind: "supplier-form", person })} />
      </div>
    </>
  );
}

const WORDS: Record<SupplierLedgerKind, string> = {
  get opening() { return t("Old balance"); },
  get purchase() { return t("Purchase"); },
  get payment() { return t("You paid"); },
  get return() { return t("Goods sent back"); },
  get refund() { return t("Money came back"); },
  get cancel() { return t("Purchase cancelled"); },
};
const plain = (owed: number) => (owed < 0 ? t`${amount(-owed)} paid early` : amount(owed));

/** Both ends of the history, also when nothing was open 90 days ago. */
export const supplierLedgerEnds = ({ opening, closing }: { opening: number; closing: number }): [string, string][] => [[t("90 days ago"), plain(opening)], [t("Today"), owedLabel(-closing)]];

export function SupplierLedgerView({ person, currency }: { person: Supplier; currency: string }) {
  const { data, error } = useLoaded(person.id, () => getSupplierLedger(person.id, zone()));
  if (data === null) return error === null ? <p role="status" className="text-text-secondary">{t("Loading…")}</p> : <ErrorLine>{error}</ErrorLine>;
  return (
    <>
      <Facts rows={supplierLedgerEnds(data)} />
      {data.rows.length === 0 ? (
        <p className="leading-[1.5]">{t("Nothing in these days.")}</p>
      ) : (
        <div className={`${BOX} shrink-0`}>
          <DataTable
            label={t`Money history of ${person.name}`}
            columns={[{ label: t("Day"), number: false }, { label: t("What"), number: false }, { label: t("Amount"), number: true }, { label: t("You have to pay"), number: true }]}
            rows={data.rows.map((row) => [
              dayLabel(row.day),
              `${row.kind === "cancel" && row.purchase_no === null ? t("Payment cancelled") : WORDS[row.kind]}${row.purchase_no === null ? "" : row.kind === "payment" ? t` with purchase ${row.purchase_no}` : ` ${row.purchase_no}`}${row.note === null ? "" : `: ${row.note}`}`,
              amount(row.amount),
              plain(row.balance),
            ])}
          />
        </div>
      )}
      <p className="text-[12.5px] text-text-secondary">
        {t("Amounts in")}{" "}{currency}
        {data.total > data.rows.length && t`. The newest ${data.rows.length} of ${data.total}`}
      </p>
    </>
  );
}

export function SupplierPaymentForm({ person, currency, busy, setBusy }: Busy & { person: Supplier; currency: string }) {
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
        if (value === null || !(value > 0)) checked.setError(t("Write how much you paid, as a number."));
        else if (date === "") checked.setError(t("Choose the day of the payment."));
        else void checked.check((id) => checkSupplierPayment(id, person.id, { amount: value, method, date, note: note.trim() || null }));
      }}
    >
      <p className="leading-[1.5] text-text-secondary">
        {t("In dYna:")}{" "}<span className="font-medium text-text">{owedLabel(person.balance)}</span>
      </p>
      <NumberField label={t("You paid")} value={sum} after={currency} autoFocus onChange={setSum} />
      <div className="flex gap-3">
        <MethodField value={method} onPick={setMethod} />
        <DayField label={t("Day")} value={date} max={today()} onChange={setDate} />
      </div>
      <TextField label={t("Note")} value={note} maxLength={300} onChange={setNote} />
    </CheckedForm>
  );
}
