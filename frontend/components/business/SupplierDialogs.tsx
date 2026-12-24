"use client";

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
import { EXAMPLE, NumberField, TextField, useSaver } from "./forms";
import { BOX, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Row } from "./parts";
import { DayField, MethodField } from "./SaleForms";
import { useLoaded } from "./useLoaded";

type Busy = { busy: boolean; setBusy: (busy: boolean) => void };

/** The balance as it is stored: below zero the shop owes. */
export const owedLabel = (balance: number) => (balance < 0 ? `${amount(-balance)} to pay` : balance === 0 ? "Nothing open" : `${amount(balance)} in advance`);

export function SupplierForm({ person, currency, busy, setBusy }: Busy & { person: Supplier | null; currency: string }) {
  const [name, setName] = useState(person?.name ?? "");
  const [phone, setPhone] = useState(person?.phone ?? "");
  const [opening, setOpening] = useState("");
  const { save, error, setError } = useSaver(setBusy);
  const submit = () => {
    const before = typedNumber(opening);
    if (name.trim() === "") return setError("Write the name of the supplier.");
    if (Number.isNaN(before)) return setError("You owe from before: write only a number.");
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
      <TextField label="Name" value={name} maxLength={80} placeholder={EXAMPLE} autoFocus={person === null} onChange={setName} />
      <div className="flex gap-3">
        <TextField label="Phone" value={phone} maxLength={30} placeholder={EXAMPLE} onChange={setPhone} />
        {person === null && <NumberField label="You owe from before" value={opening} after={currency} onChange={setOpening} />}
      </div>
      <ErrorLine>{error}</ErrorLine>
      <button type="submit" disabled={busy} className={`${MAIN_BTN} w-full shrink-0`}>
        {busy ? "Saving…" : "Save"}
      </button>
    </form>
  );
}

export function SupplierDetails({ person, currency }: { person: Supplier; currency: string }) {
  return (
    <>
      <Facts rows={[["Balance", owedLabel(person.balance)], ...(person.phone === null ? [] : [["Phone", person.phone] as [string, string]])]} />
      <p className="px-0.5 text-[12.5px] text-text-secondary">Amounts in {currency}</p>
      <div className="flex shrink-0 gap-2.5">
        <button type="button" onClick={() => openDialog({ kind: "supplier-payment", person })} className={`${GHOST_BTN} flex-1`}>
          Payment
        </button>
        <button type="button" onClick={() => openDialog({ kind: "new-purchase", person })} className={`${MAIN_BTN} flex-1`}>
          New bill
        </button>
      </div>
      <div className={`${BOX} shrink-0`}>
        <Row left={<IconBox name="file" />} title="Ledger" sub="Bills, payments and returns of the last 90 days" onClick={() => openDialog({ kind: "supplier-ledger", person })} />
        <Row left={<IconBox name="pencil" />} title="Edit" sub="Name and phone" onClick={() => openDialog({ kind: "supplier-form", person })} />
      </div>
    </>
  );
}

const WORDS: Record<SupplierLedgerKind, string> = {
  opening: "Owed from before",
  purchase: "Purchase",
  payment: "You paid",
  return: "Goods sent back",
  refund: "Money came back",
  cancel: "Purchase cancelled",
};
const plain = (owed: number) => (owed < 0 ? `${amount(-owed)} in advance` : amount(owed));

export function SupplierLedgerView({ person, currency }: { person: Supplier; currency: string }) {
  const { data, error } = useLoaded(person.id, () => getSupplierLedger(person.id, zone()));
  if (data === null) return error === null ? <p role="status" className="text-text-secondary">Loading…</p> : <ErrorLine>{error}</ErrorLine>;
  return (
    <>
      <Facts rows={[["90 days ago", plain(data.opening)], ["Today", owedLabel(-data.closing)]]} />
      {data.rows.length === 0 ? (
        <p className="leading-[1.5]">Nothing happened in this time.</p>
      ) : (
        <div className={`${BOX} shrink-0`}>
          <DataTable
            label={`Ledger of ${person.name}`}
            columns={[{ label: "Day", number: false }, { label: "What", number: false }, { label: "Amount", number: true }, { label: "You owe", number: true }]}
            rows={data.rows.map((row) => [
              dayLabel(row.day),
              `${WORDS[row.kind]}${row.purchase_no === null ? "" : row.kind === "payment" ? ` with purchase ${row.purchase_no}` : ` ${row.purchase_no}`}${row.note === null ? "" : `: ${row.note}`}`,
              amount(row.amount),
              plain(row.balance),
            ])}
          />
        </div>
      )}
      <p className="text-[12.5px] text-text-secondary">
        Amounts in {currency}
        {data.total > data.rows.length && `. The newest ${data.rows.length} of ${data.total} entries`}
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
        if (value === null || !(value > 0)) checked.setError("Write how much you paid, as a number.");
        else if (date === "") checked.setError("Choose the day of the payment.");
        else void checked.check((id) => checkSupplierPayment(id, person.id, { amount: value, method, date, note: note.trim() || null }));
      }}
    >
      <p className="leading-[1.5] text-text-secondary">
        In the record: <span className="font-medium text-text">{owedLabel(person.balance)}</span>
      </p>
      <NumberField label="You paid" value={sum} after={currency} autoFocus onChange={setSum} />
      <div className="flex gap-3">
        <MethodField value={method} onPick={setMethod} />
        <DayField label="Day" value={date} max={today()} onChange={setDate} />
      </div>
      <TextField label="Note" value={note} maxLength={300} placeholder={EXAMPLE} onChange={setNote} />
    </CheckedForm>
  );
}
