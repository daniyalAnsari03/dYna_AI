"use client";

import { t, tAt } from "@/lib/businessWords";
import { useState } from "react";
import Icon from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import { leads, type MyBusiness } from "@/lib/business";
import { useStockVersion } from "@/lib/businessChats";
import { openDialog } from "@/lib/businessDialogs";
import { dayLabel, today } from "@/lib/businessSales";
import {
  ATTENDANCE,
  changedStates,
  hasStaff,
  lastMonths,
  listSalaries,
  listStaff,
  saveAttendance,
  toPay,
  worksOn,
  type Attendance,
  type Person,
  type Salary,
} from "@/lib/businessStaff";
import { amount } from "@/lib/businessWork";
import { useSaver } from "./forms";
import { Bar, Empty, Filter, Head, Lines, Short, TOGGLE } from "./listParts";
import { BOX, ErrorLine, MAIN_BTN, Pill, Row } from "./parts";
import { FIELD } from "./SetupFields";
import { useLoaded } from "./useLoaded";
import { Leave, WithBusiness } from "./WithBusiness";

/** Who came to work, who works here, and what each person gets. */

export const StaffPage = () => <WithBusiness>{(business) => (hasStaff(business) ? <Staff business={business} /> : <Leave />)}</WithBusiness>;

const TABS = [
  { key: "attendance", get label() { return t("Attendance"); } },
  { key: "people", get label() { return t("People"); } },
  { key: "salaries", get label() { return t("Salaries"); } },
] as const;

function Staff({ business }: { business: MyBusiness }) {
  const leader = leads(business);
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("attendance");
  const { currency } = business.shop;
  const add = () => openDialog({ kind: "person-form", person: null });
  return (
    <>
      <Head title={t("Staff & salary")} button={leader ? t("New person") : null} onClick={add} />
      <Bar>
        {TABS.map((item) => (
          <button key={item.key} type="button" aria-pressed={item.key === tab} onClick={() => setTab(item.key)} className={`${TOGGLE} ${item.key === tab ? "!bg-sel" : ""}`}>
            {item.label}
          </button>
        ))}
      </Bar>
      {tab === "attendance" && <Days leader={leader} onAdd={add} />}
      {tab === "people" && <People leader={leader} currency={currency} onAdd={add} />}
      {tab === "salaries" && <Salaries leader={leader} currency={currency} onAdd={add} />}
    </>
  );
}

type Tab = { leader: boolean; onAdd: () => void };
const Nobody = ({ leader, onAdd }: Tab) => (
  <Empty
    icon="users"
    text={leader ? t("No staff yet. Add your workers and their monthly salary.") : t("No staff yet. The owner or a manager adds them.")}
    button={leader ? t("New person") : null}
    onClick={onAdd}
  />
);

const labelOf = (state: Attendance | undefined) => ATTENDANCE.find((item) => item.state === state)?.label ?? t("Not marked");

function Days({ leader, onAdd }: Tab) {
  const [day, setDay] = useState(today);
  const { data, error } = useLoaded(`day-${day}-${useStockVersion()}`, async () => (day === "" ? null : { day, rows: (await listStaff(day, day)).rows }));
  return (
    <>
      <Bar>
        <label className="block">
          <span className="sr-only">{t("Day")}</span>
          <input type="date" className={`${FIELD} !w-[170px] [color-scheme:light_dark]`} value={day} max={today()} onChange={(event) => setDay(event.target.value)} />
        </label>
      </Bar>
      <ErrorLine>{error}</ErrorLine>
      {data === null ? (
        error === null && day !== "" && <Lines />
      ) : data.rows.length === 0 ? (
        <Nobody leader={leader} onAdd={onAdd} />
      ) : (
        <Day key={data.day} day={data.day} people={data.rows.filter((person) => worksOn(person, data.day))} />
      )}
    </>
  );
}

/** One day: pick for each person, then save all of it at once. */
function Day({ day, people }: { day: string; people: Person[] }) {
  const [picked, setPicked] = useState<Record<string, Attendance>>({});
  const [busy, setBusy] = useState(false);
  const { save, error } = useSaver(setBusy);
  const items = changedStates(people, day, picked);
  const open = people.filter((person) => (picked[person.id] ?? person.days[day]) === undefined);
  if (people.length === 0) return <Empty icon="users" text={t`Nobody worked here on ${dayLabel(day)}.`} button={null} onClick={() => undefined} />;
  return (
    <>
      <div className={`${BOX} shrink-0`}>
        {people.map((person) => {
          const state = picked[person.id] ?? person.days[day];
          const paid = person.salaries.some((row) => row.month === day.slice(0, 7));
          return (
            <Row
              key={person.id}
              title={person.name}
              sub={[person.job, paid ? t("salary of this month is paid") : ""].filter(Boolean).join(", ")}
              right={
                <PopMenu
                  label={`${person.name}: ${labelOf(state)}`}
                  width={180}
                  triggerClassName={`ui-focus ${TOGGLE} !min-w-[118px] !justify-between`}
                  items={ATTENDANCE.map((item) => ({ label: item.label, checked: item.state === state, onSelect: () => setPicked((now) => ({ ...now, [person.id]: item.state })) }))}
                >
                  <span className={state === undefined ? "text-text-secondary" : ""}>{labelOf(state)}</span>
                  <Icon name="chevronDown" size={14} />
                </PopMenu>
              }
            />
          );
        })}
      </div>
      <ErrorLine>{error}</ErrorLine>
      <div className="flex shrink-0 flex-wrap justify-end gap-2.5">
        {open.length > 0 && (
          <button type="button" disabled={busy} onClick={() => setPicked((now) => ({ ...now, ...Object.fromEntries(open.map((person) => [person.id, "present" as const])) }))} className={`${TOGGLE} max-lg:!h-[50px] max-lg:!rounded-[25px] max-lg:flex-1`}>
            {open.length === people.length ? t("All present") : t("The others present")}
          </button>
        )}
        <button type="button" disabled={busy || items.length === 0} onClick={() => void save({ day, items }, (id) => saveAttendance(id, day, items))} className={`${MAIN_BTN} max-lg:flex-1`}>
          {busy ? t("Saving…") : t("Save")}
        </button>
      </div>
      <p className="text-[12.5px] leading-[1.45] text-text-secondary">
        {t("You decide the salary cut when you pay. Leave is paid. A day not marked is counted as present.")}
      </p>
    </>
  );
}

function People({ leader, currency, onAdd }: Tab & { currency: string }) {
  const now = today();
  const { data, error } = useLoaded(`people-${useStockVersion()}`, () => listStaff(`${now.slice(0, 8)}01`, now));
  // who left stands at the end
  const rows = data === null ? [] : [...data.rows].sort((a, b) => Number(a.left_on !== null) - Number(b.left_on !== null));
  return (
    <>
      <ErrorLine>{error}</ErrorLine>
      {data === null ? (
        error === null && <Lines />
      ) : rows.length === 0 ? (
        <Nobody leader={leader} onAdd={onAdd} />
      ) : (
        <>
          <Short
            rows={rows}
            icon="users"
            columns={[{ label: t("Name") }, { label: t("Work") }, { label: t("Salary for a month"), number: true }, { label: t("Advance not cut yet"), number: true }, { label: t("State"), number: true }]}
            cells={(row) => [row.name, row.job ?? "—", amount(row.salary), amount(row.advance_open), row.left_on === null ? null : <Pill key="left">{t("Left")}</Pill>]}
            title={(row) => row.name}
            sub={(row) => [row.job, row.left_on === null ? "" : "left", row.advance_open > 0 ? t`advance ${amount(row.advance_open)}` : ""].filter(Boolean).join(", ")}
            right={(row) => amount(row.salary)}
            idOf={(row) => row.id}
            open={(person) => openDialog({ kind: "person", person })}
          />
          <p className="text-[12.5px] text-text-secondary">{t("Amounts in")}{" "}{currency}</p>
        </>
      )}
    </>
  );
}

const MONTHS = 13;

function Salaries({ leader, currency, onAdd }: Tab & { currency: string }) {
  const months = lastMonths(MONTHS);
  const [month, setMonth] = useState(months[0]!.key);
  const { data, error } = useLoaded(`salaries-${month}-${useStockVersion()}`, () => listSalaries(month));
  // who did not work here in this month gets nothing for it
  const rows = data === null ? [] : data.rows.filter((row) => row.days_not_here < row.days || row.paid !== null);
  const open = rows.filter((row) => row.paid === null);
  const pill = (row: Salary) => (row.paid === null ? <Pill tone="bad">{tAt("Not paid", "to others")}</Pill> : <Pill>{tAt("Paid", "to others")}</Pill>);
  return (
    <>
      <Bar>
        <Filter label={t("Month")} value={month} options={months} onPick={setMonth} />
        {rows.length > 0 && <p className="ml-auto text-[13px] tabular-nums text-text-secondary max-lg:ml-0">{open.length === 0 ? t("All are paid") : t`${open.length} not paid yet`}</p>}
      </Bar>
      <ErrorLine>{error}</ErrorLine>
      {data === null ? (
        error === null && <Lines />
      ) : data.rows.length === 0 ? (
        <Nobody leader={leader} onAdd={onAdd} />
      ) : rows.length === 0 ? (
        <Empty icon="users" text={t("Nobody worked here in this month.")} button={null} onClick={() => undefined} />
      ) : (
        <>
          <Short
            rows={rows}
            icon="users"
            columns={[{ label: t("Name") }, { label: t("Salary"), number: true }, { label: t("Cut for absent days"), number: true }, { label: t("Advance"), number: true }, { label: t("Salary to give"), number: true }, { label: t("State"), number: true }]}
            cells={(row) => {
              const off = row.paid ?? row;
              const advance = row.paid?.advance ?? Math.min(row.advance_open, row.earned);
              return [row.name, amount(off.salary), amount(Math.round((off.off_not_here + off.off_absent) * 100) / 100), amount(advance), amount(toPay(row)), <span key="state">{pill(row)}</span>];
            }}
            title={(row) => row.name}
            sub={(row) => (row.paid === null ? t("Not paid yet") : t`Paid on ${dayLabel(row.paid.day)}`)}
            right={(row) => amount(toPay(row))}
            idOf={(row) => row.employee_id}
            open={(salary) => openDialog({ kind: "salary", salary })}
          />
          <p className="text-[12.5px] text-text-secondary">{t("Amounts in")}{" "}{currency}</p>
        </>
      )}
    </>
  );
}
