"use client";

import { t } from "@/lib/businessWords";
import { useState } from "react";
import type { Role } from "@/lib/business";
import { openDialog } from "@/lib/businessDialogs";
import { addCustomer, dayLabel, editCustomer, getLedger, type Customer, type LedgerKind } from "@/lib/businessSales";
import { amount, typedNumber, zone } from "@/lib/businessWork";
import { DataTable } from "./DataView";
import { NumberField, PhoneField, TextField, useSaver } from "./forms";
import { BOX, ErrorLine, GHOST_BTN, IconBox, MAIN_BTN, Row } from "./parts";
import { balanceLabel } from "./SaleForms";
import { useLoaded } from "./useLoaded";

type Form = { person: Customer | null; leader: boolean; currency: string; busy: boolean; setBusy: (busy: boolean) => void };

/** A new customer, or the details of one. Limit and old balance are for owner and manager. */
export function CustomerForm({ person, leader, currency, busy, setBusy }: Form) {
  const [name, setName] = useState(person?.name ?? "");
  const [phone, setPhone] = useState(person?.phone ?? "");
  const [area, setArea] = useState(person?.area ?? "");
  const [limit, setLimit] = useState(person?.credit_limit?.toString() ?? "");
  const [opening, setOpening] = useState("");
  const { save, error, setError } = useSaver(setBusy);

  const submit = () => {
    const [credit, before] = [typedNumber(limit), typedNumber(opening)];
    if (name.trim() === "") return setError(t("Write the name of the customer."));
    if (Number.isNaN(credit)) return setError(t("Credit limit: write only a number."));
    if (Number.isNaN(before)) return setError(t("Old unpaid bills: write only a number."));
    const form = { name: name.trim(), phone: phone.trim() || null, area: area.trim() || null, credit_limit: credit };
    void save({ form, before }, (id) => (person === null ? addCustomer(id, form, before) : editCustomer(id, person, form)));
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
        <TextField label={t("Area")} value={area} maxLength={60} onChange={setArea} />
      </div>
      {leader && (
        <div className="flex gap-3">
          <NumberField label={t("Credit limit")} value={limit} after={currency} onChange={setLimit} />
          {person === null && <NumberField label={t("Old balance")} value={opening} after={currency} onChange={setOpening} />}
        </div>
      )}
      {leader && <p className="text-[12.5px] leading-[1.45] text-text-secondary">{t("Leave it empty for no limit. If the customer has to pay more than this, dYna tells you.")}</p>}
      <ErrorLine>{error}</ErrorLine>
      <button type="submit" disabled={busy} className={`${MAIN_BTN} w-full shrink-0`}>
        {busy ? t("Saving…") : t("Save")}
      </button>
    </form>
  );
}

export function CustomerDetails({ person, role, orders, currency }: { person: Customer; role: Role; orders: boolean; currency: string }) {
  const leader = role === "owner" || role === "manager";
  const books = leader || role === "accounts";
  const rows: [string, string][] = [
    [t("Balance"), balanceLabel(person.balance)],
    ...(person.phone === null ? [] : [[t("Phone"), person.phone] as [string, string]]),
    ...(person.area === null ? [] : [[t("Area"), person.area] as [string, string]]),
    [t("Credit limit"), person.credit_limit === null ? t("No limit") : amount(person.credit_limit)],
    ...(person.rate_list ? [[t("Special prices"), person.rate_list.name] as [string, string]] : []),
  ];
  return (
    <>
      <Facts rows={rows} />
      <p className="px-0.5 text-[12.5px] text-text-secondary">{t("Amounts in")}{" "}{currency}</p>
      <div className="flex shrink-0 gap-2.5">
        {books && (
          <button type="button" onClick={() => openDialog({ kind: "payment", person })} className={`${role === "accounts" ? MAIN_BTN : GHOST_BTN} flex-1`}>
            {t("Payment")}
          </button>
        )}
        {role !== "accounts" && (
          <button type="button" onClick={() => openDialog({ kind: "new-sale", person })} className={`${MAIN_BTN} flex-1`}>
            {t("New sale")}
          </button>
        )}
      </div>
      {(books || orders) && (
        <div className={`${BOX} shrink-0`}>
          {orders && <Row left={<IconBox name="truck" />} title={t("New order")} sub={t("Goods for another day")} onClick={() => openDialog({ kind: "new-order", paper: "order", person, from: null })} />}
          {books && <Row left={<IconBox name="file" />} title={t("Money history")} sub={t("Sales, payments and goods back, last 90 days")} onClick={() => openDialog({ kind: "ledger", person })} />}
          {leader && <Row left={<IconBox name="pencil" />} title={t("Change")} sub={t("Name, phone, area and credit limit")} onClick={() => openDialog({ kind: "customer-form", person })} />}
        </div>
      )}
    </>
  );
}

/** Label and value lines of a dialog. */
export function Facts({ rows }: { rows: readonly [string, string][] }) {
  return (
    <dl className={`${BOX} shrink-0`}>
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-5 border-t border-row-line px-4 py-[13px] first:border-t-0 max-lg:text-[15.5px]">
          <dt className="shrink-0 text-text-secondary">{label}</dt>
          <dd className="min-w-0 text-right font-semibold tabular-nums [overflow-wrap:anywhere]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const WORDS: Record<LedgerKind, string> = {
  get opening() { return t("Old balance"); },
  get sale() { return t("Sale"); },
  get payment() { return t("Payment"); },
  get return() { return t("Goods came back"); },
  get refund() { return t("Money given back"); },
  get cancel() { return t("Sale cancelled"); },
};
const plain = (balance: number) => (balance < 0 ? t`${amount(-balance)} paid early` : amount(balance));

/** Both ends of the history, also when nothing was open 90 days ago. */
export const ledgerEnds = ({ opening, closing }: { opening: number; closing: number }): [string, string][] => [[t("90 days ago"), plain(opening)], [t("Today"), balanceLabel(closing)]];

export function LedgerView({ person, currency }: { person: Customer; currency: string }) {
  const { data, error } = useLoaded(person.id, () => getLedger(person.id, zone()));
  if (data === null) return error === null ? <p role="status" className="text-text-secondary">{t("Loading…")}</p> : <ErrorLine>{error}</ErrorLine>;
  return (
    <>
      <Facts rows={ledgerEnds(data)} />
      {data.rows.length === 0 ? (
        <p className="leading-[1.5]">{t("Nothing in these days.")}</p>
      ) : (
        <div className={`${BOX} shrink-0`}>
          <DataTable
            label={t`Money history of ${person.name}`}
            columns={[{ label: t("Day"), number: false }, { label: t("What"), number: false }, { label: t("Amount"), number: true }, { label: t("Balance"), number: true }]}
            rows={data.rows.map((row) => [
              dayLabel(row.day),
              `${row.kind === "cancel" && row.sale_no === null ? t("Payment cancelled") : WORDS[row.kind]}${row.sale_no === null ? "" : row.kind === "payment" ? t` with sale ${row.sale_no}` : ` ${row.sale_no}`}${row.note === null ? "" : `: ${row.note}`}`,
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
