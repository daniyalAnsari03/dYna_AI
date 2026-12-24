"use client";

import { useState } from "react";
import { closeDialog, openDialog } from "@/lib/businessDialogs";
import {
  checkCount,
  checkExpense,
  checkExpenseCancel,
  checkMove,
  checkOwnerMoney,
  getBalances,
  listExpenses,
  PLACE,
  type Account,
  type Expense,
} from "@/lib/businessMoney";
import { dayLabel, daysAgo, METHODS, today, type Method } from "@/lib/businessSales";
import { amount, typedNumber } from "@/lib/businessWork";
import { CheckedForm, useChecked } from "./CheckedCard";
import { Facts } from "./CustomerDialogs";
import { ChoiceField, EXAMPLE, NumberField, TextField } from "./forms";
import { BOX, ErrorLine, IconBox, Pill, Row } from "./parts";
import { DayField, MethodField } from "./SaleForms";
import { useLoaded } from "./useLoaded";

/** Forms and details of cash and expenses. Each one shows its card first; only Save on the card stores it. */

type Busy = { busy: boolean; setBusy: (busy: boolean) => void };
type Props = Busy & { currency: string };

/** What is wrong with the amount and the day, or null. */
function missing(value: number | null, date: string): string | null {
  if (value === null || !(value > 0)) return "Write the amount, as a number.";
  return date === "" ? "Choose the day." : null;
}

export function ExpenseForm({ currency, busy, setBusy }: Props) {
  const [kind, setKind] = useState("");
  const [sum, setSum] = useState("");
  const [method, setMethod] = useState<Method>("cash");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const checked = useChecked(setBusy, closeDialog);
  // the kinds of the last year, so that one thing keeps one name
  const { data } = useLoaded("expense-kinds", () => listExpenses({ from: daysAgo(364), to: today(), category: null, offset: 0, limit: 1 }));
  return (
    <CheckedForm
      checked={checked}
      busy={busy}
      onCheck={() => {
        const value = typedNumber(sum);
        const problem = kind.trim() === "" ? "Write what the money was for." : missing(value, date);
        if (problem !== null) checked.setError(problem);
        else void checked.check((id) => checkExpense(id, { category: kind.trim(), amount: value!, method, date, note: note.trim() || null }));
      }}
    >
      <TextField label="What for" value={kind} maxLength={40} placeholder="Rent, electricity, tea" autoFocus suggestions={data?.used} onChange={setKind} />
      <NumberField label="Amount" value={sum} after={currency} onChange={setSum} />
      <div className="flex gap-3">
        <MethodField value={method} onPick={setMethod} />
        <DayField label="Day" value={date} max={today()} onChange={setDate} />
      </div>
      <TextField label="Note" value={note} maxLength={300} placeholder={EXAMPLE} onChange={setNote} />
    </CheckedForm>
  );
}

export function ExpenseDetails({ expense, leader, currency }: { expense: Expense; leader: boolean; currency: string }) {
  return (
    <>
      {expense.cancelled && (
        <div className="flex shrink-0">
          <Pill tone="bad">Cancelled</Pill>
        </div>
      )}
      <Facts
        rows={[
          ["Amount", amount(expense.amount)],
          ["Day", dayLabel(expense.day)],
          ["Paid by", PLACE[expense.method]],
          ...(expense.note === null ? [] : [["Note", expense.note] as [string, string]]),
          ...(expense.cancel_reason === null ? [] : [["Reason", expense.cancel_reason] as [string, string]]),
          ["By", expense.by],
        ]}
      />
      <p className="px-0.5 text-[12.5px] text-text-secondary">Amounts in {currency}</p>
      {leader && !expense.cancelled && (
        <div className={`${BOX} shrink-0`}>
          <Row left={<IconBox name="trash" />} title={<span className="text-bad">Cancel this expense</span>} sub="It stays in the record, the money goes back" onClick={() => openDialog({ kind: "expense-cancel", expense })} />
        </div>
      )}
    </>
  );
}

export function ExpenseCancelForm({ expense, busy, setBusy }: Busy & { expense: Expense }) {
  const [reason, setReason] = useState("");
  const checked = useChecked(setBusy, closeDialog);
  return (
    <CheckedForm
      checked={checked}
      busy={busy}
      saveLabel="Cancel the expense"
      onCheck={() => {
        if (reason.trim() === "") checked.setError("Write why it is cancelled.");
        else void checked.check((id) => checkExpenseCancel(id, expense.no, reason.trim()));
      }}
    >
      <p className="leading-[1.5] text-text-secondary">For a wrong amount, cancel this one and enter the right one.</p>
      <TextField label="Reason" value={reason} maxLength={200} placeholder={EXAMPLE} autoFocus onChange={setReason} />
    </CheckedForm>
  );
}

function PlaceField({ label, accounts, value, onPick }: { label: string; accounts: readonly Account[]; value: Account; onPick: (account: Account) => void }) {
  return (
    <ChoiceField
      label={label}
      value={PLACE[value.method]}
      width={220}
      choices={accounts.map((account) => ({
        label: PLACE[account.method], hint: account.balance === null ? undefined : amount(account.balance), on: account.id === value.id, pick: () => onPick(account),
      }))}
    />
  );
}

export function MoveForm(props: Props) {
  const { data, error } = useLoaded("balances", getBalances);
  if (data === null) return error === null ? <p role="status" className="text-text-secondary">Loading…</p> : <ErrorLine>{error}</ErrorLine>;
  return <Move {...props} accounts={data.accounts} />;
}

function Move({ accounts, currency, busy, setBusy }: Props & { accounts: Account[] }) {
  const [from, setFrom] = useState(accounts[0]!);
  const [to, setTo] = useState(accounts[1]!);
  const [sum, setSum] = useState("");
  const [date, setDate] = useState(today);
  const checked = useChecked(setBusy, closeDialog);
  return (
    <CheckedForm
      checked={checked}
      busy={busy}
      onCheck={() => {
        const value = typedNumber(sum);
        const problem = from.id === to.id ? "Choose two different places." : missing(value, date);
        if (problem !== null) checked.setError(problem);
        else void checked.check((id) => checkMove(id, { from_id: from.id, to_id: to.id, amount: value!, date, note: null }));
      }}
    >
      <div className="flex gap-3">
        <PlaceField label="From" accounts={accounts} value={from} onPick={setFrom} />
        <PlaceField label="To" accounts={accounts} value={to} onPick={setTo} />
      </div>
      <NumberField label="Amount" value={sum} after={currency} autoFocus onChange={setSum} />
      <div className="flex">
        <DayField label="Day" value={date} max={today()} onChange={setDate} />
      </div>
    </CheckedForm>
  );
}

export function OwnerMoneyForm({ currency, busy, setBusy }: Props) {
  const [kind, setKind] = useState<"in" | "out">("out");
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
        const problem = missing(value, date);
        if (problem !== null) checked.setError(problem);
        else void checked.check((id) => checkOwnerMoney(id, { kind, amount: value!, method, date, note: note.trim() || null }));
      }}
    >
      <p className="leading-[1.5] text-text-secondary">Private money of the owner. It is no expense and does not change the profit.</p>
      <ChoiceField
        label="What happened"
        value={kind === "out" ? "The owner took money out" : "The owner put money in"}
        width={300}
        choices={[
          { label: "The owner took money out", on: kind === "out", pick: () => setKind("out") },
          { label: "The owner put money in", on: kind === "in", pick: () => setKind("in") },
        ]}
      />
      <NumberField label="Amount" value={sum} after={currency} autoFocus onChange={setSum} />
      <div className="flex gap-3">
        <MethodField label={kind === "out" ? "Taken from" : "Put into"} value={method} onPick={setMethod} />
        <DayField label="Day" value={date} max={today()} onChange={setDate} />
      </div>
      <TextField label="Note" value={note} maxLength={300} placeholder={EXAMPLE} onChange={setNote} />
    </CheckedForm>
  );
}

/** Cash is counted; for the others the balance is read from the bank or the app on the phone. */
export function CountMoneyForm({ closing, currency, busy, setBusy }: Props & { closing: boolean }) {
  const others = METHODS.filter((item) => item.method !== "cash");
  const [method, setMethod] = useState<Method>(closing ? "cash" : "bank");
  const [sum, setSum] = useState("");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const checked = useChecked(setBusy, closeDialog);
  return (
    <CheckedForm
      checked={checked}
      busy={busy}
      onCheck={() => {
        const value = typedNumber(sum);
        if (value === null || Number.isNaN(value)) checked.setError(closing ? "Count the cash and write the amount." : "Write the balance, as a number.");
        else if (date === "") checked.setError("Choose the day.");
        else void checked.check((id) => checkCount(id, { method, date, counted: value, note: note.trim() || null }));
      }}
    >
      <p className="leading-[1.5] text-text-secondary">
        {closing ? "Count the cash first, then write what you counted. dYna compares it with the record." : "Write the balance as the bank or the wallet shows it now."}
      </p>
      {!closing && (
        <ChoiceField
          label="Account"
          value={PLACE[method]}
          width={220}
          choices={others.map((item) => ({ label: PLACE[item.method], on: item.method === method, pick: () => setMethod(item.method) }))}
        />
      )}
      <div className="flex gap-3">
        <NumberField label={closing ? "Counted cash" : "Balance"} value={sum} after={currency} autoFocus onChange={setSum} />
        <DayField label="Day" value={date} max={today()} onChange={setDate} />
      </div>
      <TextField label="Note" value={note} maxLength={300} placeholder={EXAMPLE} onChange={setNote} />
    </CheckedForm>
  );
}
