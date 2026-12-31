import { t } from "./businessWords";
import { tsRequest } from "./api";
import type { MyBusiness } from "./business";
import { today, type Method } from "./businessSales";
import { zone, type ShownCard } from "./businessWork";

/** Staff, attendance, salaries and GST of dYna Business: the shapes and the calls. Every figure comes finished from the server. */

export type Attendance = "present" | "absent" | "half" | "leave";
export const ATTENDANCE: readonly { state: Attendance; label: string }[] = [
  { state: "present", get label() { return t("Present"); } },
  { state: "absent", get label() { return t("Absent"); } },
  { state: "half", get label() { return t("Half day"); } },
  { state: "leave", get label() { return t("Leave"); } },
];
export type Person = {
  id: string;
  name: string;
  phone: string | null;
  job: string | null;
  /** for one month */
  salary: number;
  started_on: string;
  left_on: string | null;
  rev: number;
  /** advances that no salary has taken off yet */
  advance_open: number;
  days: Record<string, Attendance>;
  present: number;
  absent: number;
  half: number;
  leave: number;
  /** days up to today without an entry */
  missing: string[];
  salaries: { month: string; paid: number }[];
};
export type Salary = {
  employee_id: string;
  name: string;
  job: string | null;
  month: string;
  salary: number;
  days: number;
  days_not_here: number;
  days_absent: number;
  off_not_here: number;
  off_absent: number;
  earned: number;
  advance_open: number;
  entries: number;
  missing: string[];
  paid: null | {
    salary: number;
    off_not_here: number;
    off_absent: number;
    bonus: number;
    advance: number;
    paid: number;
    day: string;
    method: Method | null;
    expense_no: number | null;
    by: string;
  };
};
/** What is taken off the salary is the decision of the person who pays it. */
export type Cut = { how: "days" | "none" | "own"; amount: number | null };
export type PersonForm = { name: string; phone: string | null; job: string | null; salary: number; started_on: string; left_on: string | null };
type TaxBill = { no: number; day: string; person: string; bill_no: string | null; total: number };
export type TaxReport = {
  rate: number | null;
  tax_no: string | null;
  rev: number;
  collected: number;
  sales: number;
  bills: number;
  paid: number;
  purchases: number;
  rates: { rate: number; sales: number; tax: number }[];
  sales_without: { count: number; total: number };
  purchases_with: (TaxBill & { kind: "purchase" | "return"; tax: number })[];
  purchases_without: { count: number; rows: TaxBill[] };
};

const books = ({ me }: MyBusiness) => me.role !== "salesman";
export const hasStaff = (business: MyBusiness) => books(business) && business.shop.sections.includes("salary");
export const hasTax = (business: MyBusiness) => books(business) && business.shop.sections.includes("tax");

type Made = { card: ShownCard };
const send = (path: string, requestId: string, body: object, method = "POST") =>
  tsRequest<Made>(`/business/${path}`, { method, body: JSON.stringify({ request_id: requestId, ...body }) });

export const listStaff = (from: string, to: string) => tsRequest<{ rows: Person[] }>(`/business/staff?${new URLSearchParams({ from, to, timezone: zone() })}`);
export const savePerson = (requestId: string, person: Person | null, form: PersonForm) =>
  send("staff", requestId, { employee_id: person?.id ?? null, rev: person?.rev ?? null, ...form });
export const saveAttendance = (requestId: string, date: string, items: { employee_id: string; state: Attendance }[]) =>
  send("staff/attendance", requestId, { date, items });
export const listSalaries = (month: string) => tsRequest<{ month: string; rows: Salary[] }>(`/business/salaries?${new URLSearchParams({ month, timezone: zone() })}`);

/** These only make the card. It is saved with its own Save button. */
export const checkAdvance = (requestId: string, id: string, body: { amount: number; method: Method; date: string; note: string | null }) =>
  send(`staff/${id}/advance`, requestId, body);
export const checkSalary = (requestId: string, id: string, body: { month: string; bonus: number | null; method: Method; date: string; cut: Cut }) =>
  send(`staff/${id}/salary`, requestId, body);
export const checkSalaryCancel = (requestId: string, id: string, body: { month: string; reason: string }) =>
  send(`staff/${id}/salary/cancel`, requestId, body);

export const getTax = (month: string) => tsRequest<TaxReport>(`/business/tax?${new URLSearchParams({ month, timezone: zone() })}`);
export const saveTax = (requestId: string, body: { rate: number | null; tax_no: string | null; rev: number }) => send("tax", requestId, body, "PUT");

/** "December 2026" from "2026-12" */
export const monthLabel = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", month: "long", year: "numeric" });

/** This month and the ones before it, the newest first. */
export function lastMonths(count: number, now = today()): { key: string; label: string }[] {
  const [year, month] = now.split("-").map(Number) as [number, number];
  return Array.from({ length: count }, (_, back) => {
    const key = new Date(Date.UTC(year, month - 1 - back, 1)).toISOString().slice(0, 7);
    return { key, label: monthLabel(key) };
  });
}

/** Works on this day: not before the first and not after the last day of work. */
export const worksOn = ({ started_on, left_on }: Pick<Person, "started_on" | "left_on">, day: string) =>
  started_on <= day && (left_on === null || day <= left_on);

/** What was picked and differs from the record; only this is sent. */
export const changedStates = (people: readonly Pick<Person, "id" | "days">[], day: string, picked: Readonly<Record<string, Attendance>>) =>
  people.flatMap(({ id, days }) => (picked[id] === undefined || picked[id] === days[day] ? [] : [{ employee_id: id, state: picked[id] }]));

/** What a salary comes to before a bonus; the card of the server has the last word. */
export const toPay = ({ paid, earned, advance_open }: Pick<Salary, "paid" | "earned" | "advance_open">) =>
  paid === null ? Math.round((earned - Math.min(advance_open, earned)) * 100) / 100 : paid.paid;
