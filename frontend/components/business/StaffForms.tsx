"use client";

import { t, tAt } from "@/lib/businessWords";
import { useState, type ReactNode } from "react";
import { closeDialog, openDialog } from "@/lib/businessDialogs";
import { PLACE } from "@/lib/businessMoney";
import { dayLabel, today, type Method } from "@/lib/businessSales";
import {
  checkAdvance,
  checkSalary,
  checkSalaryCancel,
  lastMonths,
  monthLabel,
  savePerson,
  saveTax,
  toPay,
  type Cut,
  type Person,
  type Salary,
  type TaxReport,
} from "@/lib/businessStaff";
import { amount, typedNumber } from "@/lib/businessWork";
import { CheckedForm, useChecked } from "./CheckedCard";
import { Facts } from "./CustomerDialogs";
import { ChoiceField, NumberField, PhoneField, TextField, useSaver } from "./forms";
import { BOX, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Pill, Row } from "./parts";
import { DayField, MethodField } from "./SaleForms";

/** Forms and details of the staff, their salaries and the GST rate. */

type Busy = { busy: boolean; setBusy: (busy: boolean) => void };
type Money = Busy & { currency: string };

export function PersonForm({ person, currency, busy, setBusy }: Money & { person: Person | null }) {
  const [name, setName] = useState(person?.name ?? "");
  const [job, setJob] = useState(person?.job ?? "");
  const [phone, setPhone] = useState(person?.phone ?? "");
  const [salary, setSalary] = useState(person?.salary.toString() ?? "");
  const [start, setStart] = useState(person?.started_on ?? today());
  const [left, setLeft] = useState(person?.left_on ?? "");
  const { save, error, setError } = useSaver(setBusy);
  const submit = () => {
    const pay = typedNumber(salary);
    if (name.trim() === "") return setError(t("Write the name."));
    if (pay === null || !(pay > 0)) return setError(t("Write the salary for one month, as a number."));
    if (start === "") return setError(t("Choose the first day of work."));
    if (left !== "" && left < start) return setError(t("The last day is before the first day."));
    const form = { name: name.trim(), job: job.trim() || null, phone: phone.trim() || null, salary: pay, started_on: start, left_on: left || null };
    void save(form, (id) => savePerson(id, person, form));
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
        <TextField label={t("Work")} value={job} maxLength={60} onChange={setJob} />
        <PhoneField value={phone} onChange={setPhone} />
      </div>
      <NumberField label={t("Salary for one month")} value={salary} after={currency} onChange={setSalary} />
      <div className="flex gap-3">
        <DayField label={t("First day of work")} value={start} onChange={setStart} />
        {person !== null && <DayField label={t("Last day of work")} value={left} onChange={setLeft} />}
      </div>
      <p className="text-[12.5px] leading-[1.45] text-text-secondary">
        {person === null ? t("This list is only for work and salary. To let a person use dYna, add them on the Team page.") : t("Leave the last day empty while the person works here. A new salary is used for all unpaid months.")}
      </p>
      <ErrorLine>{error}</ErrorLine>
      <button type="submit" disabled={busy} className={`${MAIN_BTN} w-full shrink-0`}>
        {busy ? t("Saving…") : t("Save")}
      </button>
    </form>
  );
}

/** One person: this month, the money, and what can be done. */
export function PersonDetails({ person, leader, currency }: { person: Person; leader: boolean; currency: string }) {
  const rows: [string, string][] = [
    [t("Salary for one month"), amount(person.salary)],
    [t("Advance not cut yet"), amount(person.advance_open)],
    ...(person.job === null ? [] : [[t("Work"), person.job] as [string, string]]),
    ...(person.phone === null ? [] : [[t("Phone"), person.phone] as [string, string]]),
    [t("First day"), dayLabel(person.started_on)],
    ...(person.left_on === null ? [] : [[t("Last day"), dayLabel(person.left_on)] as [string, string]]),
    [t("This month"), [t`${person.present} present`, person.absent > 0 ? t`${person.absent} absent` : "", person.half > 0 ? t`${person.half} half` : "", person.leave > 0 ? t`${person.leave} leave` : "", person.missing.length > 0 ? t`${person.missing.length} not marked` : ""].filter(Boolean).join(", ")],
  ];
  return (
    <>
      <Facts rows={rows} />
      <p className="px-0.5 text-[12.5px] text-text-secondary">{t("Amounts in")}{" "}{currency}</p>
      <div className="flex shrink-0 gap-2.5">
        <button type="button" onClick={() => openDialog({ kind: "advance", person })} className={`${GHOST_BTN} flex-1`}>
          {t("Advance")}
        </button>
        <button type="button" onClick={() => openDialog({ kind: "pay-salary", person })} className={`${MAIN_BTN} flex-1`}>
          {t("Pay salary")}
        </button>
      </div>
      {leader && (
        <div className={`${BOX} shrink-0`}>
          <Row left={<IconBox name="pencil" />} title={t("Change")} sub={t("Name, salary, first and last day")} onClick={() => openDialog({ kind: "person-form", person })} />
        </div>
      )}
    </>
  );
}

export function AdvanceForm({ person, currency, busy, setBusy }: Money & { person: Person }) {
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
        if (value === null || !(value > 0)) checked.setError(t("Write the amount, as a number."));
        else if (date === "") checked.setError(t("Choose the day."));
        else void checked.check((id) => checkAdvance(id, person.id, { amount: value, method, date, note: note.trim() || null }));
      }}
    >
      <p className="leading-[1.5] text-text-secondary">{t("Money given before salary. It is cut from the next salary.")}</p>
      <NumberField label={t("Amount")} value={sum} after={currency} autoFocus onChange={setSum} />
      <div className="flex gap-3">
        <MethodField value={method} onPick={setMethod} />
        <DayField label={t("Day")} value={date} max={today()} onChange={setDate} />
      </div>
      <TextField label={t("Note")} value={note} maxLength={200} onChange={setNote} />
    </CheckedForm>
  );
}

const CUTS: readonly { how: Cut["how"]; label: string; hint: string }[] = [
  { how: "days", get label() { return t("For the days not worked"); }, get hint() { return t("One day of salary for each absent day"); } },
  { how: "none", get label() { return t("Nothing, full salary"); }, get hint() { return t("The absent days are paid"); } },
  { how: "own", get label() { return t("My own amount"); }, get hint() { return t("You write how much is cut"); } },
];

/** month: chosen here unless the list of a month opened it. children: what stands above the fields until the card is shown */
export function PaySalaryForm({ id, month: fixed, currency, busy, setBusy, children }: Money & { id: string; month: string | null; children?: ReactNode }) {
  const months = lastMonths(13);
  // until the last week the salary that is due is the one of the month before
  const [month, setMonth] = useState(fixed ?? months[Number(today().slice(8)) < 24 ? 1 : 0]!.key);
  const [bonus, setBonus] = useState("");
  const [how, setHow] = useState<Cut["how"]>("days");
  const [own, setOwn] = useState("");
  const [method, setMethod] = useState<Method>("cash");
  const [date, setDate] = useState(today);
  const checked = useChecked(setBusy, closeDialog);
  return (
    <CheckedForm
      checked={checked}
      busy={busy}
      onCheck={() => {
        const extra = typedNumber(bonus);
        const off = how === "own" ? typedNumber(own) : null;
        if (Number.isNaN(extra)) checked.setError(t("Bonus: write only a number."));
        else if (how === "own" && (off === null || Number.isNaN(off) || off < 0)) checked.setError(t("Write how much you cut, as a number."));
        else if (date === "") checked.setError(t("Choose the day."));
        else void checked.check((request) => checkSalary(request, id, { month, bonus: extra, method, date, cut: { how, amount: off } }));
      }}
    >
      {children}
      {fixed === null && <ChoiceField label={t("Month")} value={monthLabel(month)} choices={months.map((item) => ({ label: item.label, on: item.key === month, pick: () => setMonth(item.key) }))} />}
      <ChoiceField
        label={t("Cut from the salary")}
        value={CUTS.find((item) => item.how === how)!.label}
        choices={CUTS.map((item) => ({ label: item.label, hint: item.hint, on: item.how === how, pick: () => setHow(item.how) }))}
      />
      {how === "own" && <NumberField label={t("How much do you cut?")} value={own} after={currency} onChange={setOwn} />}
      <NumberField label={t("Bonus, if any")} value={bonus} after={currency} onChange={setBonus} />
      <div className="flex gap-3">
        <MethodField value={method} onPick={setMethod} />
        <DayField label={t("Day")} value={date} max={today()} onChange={setDate} />
      </div>
      <p className="text-[12.5px] leading-[1.45] text-text-secondary">{t("You decide what is cut. An advance is taken off too. You see everything before you save.")}</p>
    </CheckedForm>
  );
}

const minus = (value: number) => (value === 0 ? "0" : `-${amount(value)}`);

/** The salary of one person in one month: how it comes about, and the next step. */
export function SalaryDetails({ salary, leader, ...form }: Money & { salary: Salary; leader: boolean }) {
  const { paid } = salary;
  const off = paid ?? salary;
  const advance = paid?.advance ?? Math.min(salary.advance_open, salary.earned);
  const days = (count: number) => `${amount(count)} ${count === 1 ? "day" : "days"}`;
  const rows: [string, string][] = [
    [t("Salary"), amount(off.salary)],
    ...(off.off_not_here > 0 ? [[t`Did not work here yet or no longer, ${days(salary.days_not_here)}`, minus(off.off_not_here)] as [string, string]] : []),
    ...(off.off_absent > 0 ? [[t`Cut for ${days(salary.days_absent)} absent`, minus(off.off_absent)] as [string, string]] : []),
    ...(paid !== null && paid.bonus > 0 ? [[t("Bonus"), `+${amount(paid.bonus)}`] as [string, string]] : []),
    ...(advance > 0 ? [[t("Advance cut"), minus(advance)] as [string, string]] : []),
    [paid === null ? t("Salary to give") : t("Salary given"), amount(toPay(salary))],
    ...(paid === null ? [] : [[t("Day"), dayLabel(paid.day)], ...(paid.method === null ? [] : [[t("Paid by"), PLACE[paid.method]]]), [t("By"), paid.by]] as [string, string][]),
  ];
  const sheet = (
    <>
      <div className="flex shrink-0">{paid === null ? <Pill tone="bad">{tAt("Not paid", "to others")}</Pill> : <Pill>{tAt("Paid", "to others")}</Pill>}</div>
      <Facts rows={rows} />
      <p className="px-0.5 text-[12.5px] leading-[1.45] text-text-secondary">
        {t("Amounts in")}{" "}{form.currency}
        {paid === null && salary.missing.length > 0 && t`. ${days(salary.missing.length)} days not marked are counted as present`}
      </p>
    </>
  );
  if (paid === null) {
    return (
      <PaySalaryForm id={salary.employee_id} month={salary.month} {...form}>
        {sheet}
      </PaySalaryForm>
    );
  }
  return (
    <>
      {sheet}
      {leader && (
        <div className={`${BOX} shrink-0`}>
          <Row left={<IconBox name="trash" />} title={<span className="text-bad">{t("Cancel this salary")}</span>} sub={t("Then it can be paid again")} onClick={() => openDialog({ kind: "salary-cancel", salary })} />
        </div>
      )}
    </>
  );
}

export function SalaryCancelForm({ salary, busy, setBusy }: Busy & { salary: Salary }) {
  const [reason, setReason] = useState("");
  const checked = useChecked(setBusy, closeDialog);
  return (
    <CheckedForm
      checked={checked}
      busy={busy}
      saveLabel={t("Cancel the salary")}
      onCheck={() => {
        if (reason.trim() === "") checked.setError(t("Write why you cancel it."));
        else void checked.check((id) => checkSalaryCancel(id, salary.employee_id, { month: salary.month, reason: reason.trim() }));
      }}
    >
      <p className="leading-[1.5] text-text-secondary">{t("The money comes back, and the advance is not cut any more.")}</p>
      <TextField label={t("Reason")} value={reason} maxLength={200} autoFocus onChange={setReason} />
    </CheckedForm>
  );
}

export function TaxForm({ tax, busy, setBusy }: Busy & { tax: Pick<TaxReport, "rate" | "tax_no" | "rev"> }) {
  const [rate, setRate] = useState(tax.rate?.toString() ?? "");
  const [taxNo, setTaxNo] = useState(tax.tax_no ?? "");
  const { save, error, setError } = useSaver(setBusy);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        const value = typedNumber(rate);
        if (value !== null && !(value > 0 && value <= 100)) return setError(t("Write the rate in percent, for example 18, or leave it empty."));
        const body = { rate: value, tax_no: taxNo.trim() || null, rev: tax.rev };
        void save(body, (id) => saveTax(id, body));
      }}
    >
      <NumberField label={t("GST in percent")} value={rate} after="%" autoFocus onChange={setRate} />
      <TextField label={t("Tax number")} value={taxNo} maxLength={40} onChange={setTaxNo} />
      <p className="text-[12.5px] leading-[1.45] text-text-secondary">
        {t("Your prices do not change. GST is already inside the price. New bills will show the GST. Old sales do not change. Leave empty for no GST.")}
      </p>
      <ErrorLine>{error}</ErrorLine>
      <button type="submit" disabled={busy} className={`${MAIN_BTN} w-full shrink-0`}>
        {busy ? t("Saving…") : t("Save")}
      </button>
    </form>
  );
}
