import { monthName, shortDay } from "./rules/dates.js";
import { money, qty } from "./rules/money.js";
import { STATE_NAMES } from "./staffWork.js";
import type { Employee, ExpiryRow, GstReport, PlaceStock, SalarySheet } from "./store.js";
import type { View } from "./views.js";

/** Tables of attendance, GST, expiry and places of goods. */

type Table = Extract<View, { type: "table" }>;
const table = (title: string, note: string | null, columns: Table["columns"], rows: Table["rows"], total = rows.length, marks: Table["marks"] = rows.map(() => null)): Table =>
  ({ type: "table", title, note, columns, rows, total, marks });

/** One day: a state for each person. One person: a row for each day. Otherwise the counts. */
export function attendanceTable(rows: readonly Employee[], from: string, to: string, days: string): View {
  const [one] = rows;
  if (from === to) {
    return table("Attendance", days, [{ label: "Name", number: false }, { label: "Attendance", number: false }],
      rows.map((row) => [row.name, row.days[from] === undefined ? "No entry" : STATE_NAMES[row.days[from]]]));
  }
  if (rows.length === 1 && one !== undefined) {
    const all = [...Object.entries(one.days).map(([day, state]) => [day, STATE_NAMES[state]] as const), ...one.missing.map((day) => [day, "No entry"] as const)]
      .sort(([a], [b]) => a.localeCompare(b));
    return table(`Attendance: ${one.name}`, days, [{ label: "Day", number: false }, { label: "Attendance", number: false }], all.map(([day, state]) => [shortDay(day), state]));
  }
  return table("Attendance", days, [
    { label: "Name", number: false }, { label: "Present", number: true }, { label: "Absent", number: true }, { label: "Half days", number: true }, { label: "Leave", number: true }, { label: "No entry", number: true },
  ], rows.map((row) => [row.name, qty(row.present), qty(row.absent), qty(row.half), qty(row.leave), qty(row.missing.length)]));
}

/** One person: work, salary, the days and the money of the month. */
export function personTable(one: Employee, sheet: SalarySheet | undefined, days: string, currency: string): View {
  const amount = (value: number) => money(value, currency);
  const lines: [string, string][] = [
    ...(one.job === null ? [] : [["Work", one.job] as [string, string]]),
    ...(one.phone === null ? [] : [["Phone", one.phone] as [string, string]]),
    ["Salary for one month", amount(one.salary)],
    ["First day", shortDay(one.started_on)],
    ...(one.left_on === null ? [] : [["Last day", shortDay(one.left_on)] as [string, string]]),
    ["Present", qty(one.present)], ["Absent", qty(one.absent)], ["Half days", qty(one.half)], ["Leave", qty(one.leave)], ["No entry", qty(one.missing.length)],
    ["Open advances", amount(one.advance_open)],
  ];
  if (sheet !== undefined) {
    const month = monthName(sheet.month.slice(0, 7));
    const { paid } = sheet;
    const off = paid ?? sheet;
    const advance = paid?.advance ?? Math.min(sheet.advance_open, sheet.earned);
    if (off.off_not_here > 0) lines.push([`Taken off, not here (${month})`, amount(off.off_not_here)]);
    if (off.off_absent > 0) lines.push([`Taken off, absent (${month})`, amount(off.off_absent)]);
    if (paid !== null && paid.bonus > 0) lines.push([`Bonus (${month})`, amount(paid.bonus)]);
    if (advance > 0) lines.push([`Advance taken off (${month})`, amount(advance)]);
    lines.push(paid === null ? [`To pay for ${month}`, amount(sheet.earned - advance)] : [`Paid for ${month}, on ${shortDay(paid.day)}`, amount(paid.paid)]);
  }
  return table(one.name, days, [{ label: "What", number: false }, { label: "Details", number: true }], lines);
}

export function gstTable(report: GstReport, month: string, currency: string): View {
  const difference = report.collected - report.paid;
  const without = [
    ...(report.sales_without.count > 0 ? [`${qty(report.sales_without.count)} ${report.sales_without.count === 1 ? "sale" : "sales"}`] : []),
    ...(report.purchases_without.count > 0 ? [`${qty(report.purchases_without.count)} ${report.purchases_without.count === 1 ? "purchase" : "purchases"}`] : []),
  ];
  return table(`GST: ${monthName(month)}`, without.length === 0 ? null : `without GST in the record: ${without.join(" and ")}`, [
    { label: "What", number: false }, { label: "Bills with GST", number: true }, { label: "GST in them", number: true },
  ], [
    ["Collected on sales", money(report.sales, currency), money(report.collected, currency)],
    ["Paid on purchases", money(report.purchases, currency), money(report.paid, currency)],
    ["Difference", "—", money(difference, currency)],
  ]);
}

export const leftText = (days: number): string =>
  days < 0 ? `expired ${qty(-days)} ${days === -1 ? "day" : "days"} ago` : days === 0 ? "today is the last day" : `${qty(days)} ${days === 1 ? "day" : "days"}`;

export function expiryTable(rows: readonly ExpiryRow[], total: number, note: string): View {
  // a salesman sees no bill and no supplier
  const bills = rows.some((row) => row.purchase_no !== undefined);
  return table("Goods that expire", note, [
    { label: "Product", number: false }, { label: "Good until", number: false }, { label: "Left", number: false }, { label: "Quantity", number: true }, ...(bills ? [{ label: "Bought", number: false }] : []),
  ], rows.map((row) => [
    row.name, shortDay(row.expiry), leftText(row.days_left), `${qty(row.qty)} ${row.base_unit}`, ...(bills ? [`Purchase ${row.purchase_no}, ${row.supplier}`] : []),
  ]), total, rows.map((row) => (row.days_left < 0 ? "expired" : null)));
}

export const placeTable = (place: PlaceStock): View => table(`Goods in ${place.name}`, null, [
  { label: "Product", number: false }, { label: `In ${place.name}`, number: true }, { label: "Stock in all", number: true },
], place.rows.map((row) => [row.name, `${qty(row.qty)} ${row.base_unit}`, `${qty(row.stock)} ${row.base_unit}`]), place.total);
