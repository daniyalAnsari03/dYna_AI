import { randomUUID } from "node:crypto";
import { METHOD_NAMES, upper } from "./cards.js";
import { changeWords } from "./changes.js";
import { moment, shortDay } from "./rules/dates.js";
import { money, qty, roundMoney } from "./rules/money.js";
import type { CashBook, MoneyKind, ProfitGroup, SalesGroup, ShopDoor } from "./store.js";
import type { Chart, Tile, View } from "./views.js";

/**
 * Every report of the business. Built once from the sums of the database: the
 * chat draws it, the page draws it, and the Excel and PDF files are made of it,
 * so all of them show the same figures.
 */

export type Value = string | number | null;
export type ReportColumn = {
  label: string;
  type: "text" | "number" | "money" | "date" | "percent";
  /** only in the file: the screen has less room */
  file?: true;
  /** the column whose text stands behind the figure on the screen */
  unit?: number;
};
export type Report = {
  id: string;
  title: string;
  /** the days or the moment it is about */
  note: string;
  tiles: Tile[];
  columns: ReportColumn[];
  rows: Value[][];
  /** how many rows there are in all */
  total: number;
  chart: Chart | null;
  /** what has to be known to read the figures rightly */
  remarks: string[];
};
export type ReportDesk = { shop: ShopDoor; currency: string; today: string; zone: string };
/** `data` is for the model: the plain figures. */
export type Made = { report: Report; data: Record<string, unknown> };

/** Rows that are kept with a report. */
const KEPT = 500;
const FOR_MODEL = 40;
/** A longer time is split by month: nobody reads hundreds of days. */
const MOST_DAYS = 370;
const splitBy = <T extends string>(group: T, from: string, to: string): T | "month" => (group === "day" && daysBetween(from, to) > MOST_DAYS ? "month" : group);

const DAY = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
const plusDays = (day: string, days: number) => iso(at(day) + days * DAY);
export const daysBetween = (from: string, to: string) => Math.round((at(to) - at(from)) / DAY);
const lastOfMonth = (year: number, month: number) => iso(Date.UTC(year, month + 1, 0));

/**
 * What a period is compared with: from the first of a month the same days of the
 * months before, otherwise as many days right before it.
 */
export function periodBefore(from: string, to: string): { from: string; to: string } {
  const [start, end] = [new Date(at(from)), new Date(at(to))];
  if (start.getUTCDate() !== 1) return { from: plusDays(from, -daysBetween(from, to) - 1), to: plusDays(from, -1) };
  const months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + end.getUTCMonth() - start.getUTCMonth() + 1;
  const last = lastOfMonth(end.getUTCFullYear(), end.getUTCMonth() - months);
  const full = lastOfMonth(end.getUTCFullYear(), end.getUTCMonth()) === to;
  const same = `${last.slice(0, 8)}${to.slice(8)}`;
  return { from: iso(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - months, 1)), to: full || same > last ? last : same };
}

export const span = (from: string, to: string) => (from === to ? shortDay(from) : `${shortDay(from)} to ${shortDay(to)}`);
const monthText = (month: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "short", year: "numeric" }).format(new Date(`${month}-01T00:00:00Z`));
const dayText = (day: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(at(day));
const plural = (count: number, one: string, many: string) => `${qty(count)} ${count === 1 ? one : many}`;
const share = (part: number, whole: number) => (whole === 0 ? null : Math.round((part / whole) * 1000) / 10);
/** by how many percent it changed; null when that says nothing */
const grown = (now: number, before: number) => (before <= 0 ? null : Math.round(((now - before) / before) * 1000) / 10);

const base = (title: string, note: string): Report => ({ id: randomUUID(), title, note, tiles: [], columns: [], rows: [], total: 0, chart: null, remarks: [] });
const chartOf = (label: string, form: Chart["form"], points: readonly { label: string; value: number }[], currency: string): Chart | null =>
  (points.length < 2 ? null : { form, label, points: points.map((point) => ({ ...point, text: money(point.value, currency) })) });

type Compared = { from: string; to: string; known: boolean; since: string | null };
function compared(from: string, to: string, first: string | null): Compared {
  const before = periodBefore(from, to);
  return { ...before, known: first !== null && first <= before.to, since: first !== null && first > before.from && first <= before.to ? first : null };
}
const comparedText = (before: Compared) => (before.since === null ? span(before.from, before.to) : `${span(before.from, before.to)}, saved from ${shortDay(before.since)}`);
const comparedData = (before: Compared) => (before.known
  ? { from: before.from, to: before.to, ...(before.since === null ? {} : { recorded_only_from: before.since }) }
  : "there is no earlier data");
const was = (value: number, before: Compared, currency: string) => (before.known ? `${money(value, currency)} before` : null);

/** All days or months of a period up to today, also those without a sale. */
function timeLine<T extends { label: string | null }>(rows: readonly T[], group: "day" | "month", from: string, to: string, today: string): { key: string; row: T | null }[] {
  const have = new Map(rows.map((row) => [row.label ?? "", row]));
  // a sale can be written for a day that is still to come
  const latest = rows.reduce((last, row) => (row.label !== null && row.label > last ? row.label : last), today.slice(0, group === "day" ? 10 : 7));
  const end = to < latest ? to : latest;
  const keys: string[] = [];
  if (group === "day") for (let day = from; day <= end; day = plusDays(day, 1)) keys.push(day);
  else {
    for (let month = from.slice(0, 7); month <= end.slice(0, 7);) {
      keys.push(month);
      const [year, number] = month.split("-").map(Number) as [number, number];
      month = iso(Date.UTC(year, number, 1)).slice(0, 7);
    }
  }
  // nothing was there before the first entry
  const first = keys.findIndex((key) => have.has(key));
  return (first === -1 ? [] : keys.slice(first)).map((key) => ({ key, row: have.get(key) ?? null }));
}
const timeForm = (count: number): Chart["form"] => (count > 31 ? "line" : "columns");
const NAMELESS: Record<string, string> = { category: "No category", customer: "Without a name", product: "—", salesman: "—", size: "No size", colour: "No colour", part: "—", set: "—" };
const HEADS: Record<string, string> = { day: "Day", month: "Month", product: "Product", category: "Category", customer: "Customer", salesman: "Sold by", size: "Size", colour: "Colour", part: "Product", set: "Set" };
const GROUP_WORDS: Record<string, string> = { part: "size and colour" };
/** What can be counted in one row: pieces of a product, of a size, of a set. */
const COUNTED: readonly string[] = ["product", "part", "size", "colour", "set"];
const nameOf = (group: string, label: string | null) => (label === null ? NAMELESS[group]! : group === "month" ? monthText(label) : label);
/** The name under a point of a chart. */
const pointName = (group: string, label: string | null) => (group === "day" ? dayText(label!) : nameOf(group, label));

/** The first rows with the names of their columns. */
function rowsFor({ columns, rows, total }: Report): Record<string, unknown> {
  const keys = columns.map((column) => column.label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""));
  const shown = rows.slice(0, FOR_MODEL);
  return { rows: shown.map((row) => Object.fromEntries(row.map((value, i) => [keys[i]!, value]))), rows_in_all: total, complete: total <= shown.length };
}

// ------------------------------------------------------------------- profit

type Parts = { sales: number; cost: number; expenses: number | null };
export const profitOf = ({ sales, cost, expenses }: Parts) => roundMoney(sales - cost - (expenses ?? 0));

export async function profitReport(desk: ReportDesk, options: { from: string; to: string; group: ProfitGroup }): Promise<Made> {
  const { shop, currency, today } = desk;
  const { from, to } = options;
  const group = splitBy(options.group, from, to);
  const days = periodBefore(from, to);
  const [now, old] = await Promise.all([shop.profitReport(from, to, group), shop.profitReport(days.from, days.to, "none")]);
  const before = compared(from, to, now.first_day);
  const [profit, past] = [profitOf(now), profitOf(old)];
  const report = base(group === "none" ? "Profit" : `Profit by ${GROUP_WORDS[group] ?? group}`, span(from, to));
  report.tiles = [
    { label: "Sales", value: money(now.sales, currency), note: was(old.sales, before, currency) },
    { label: "Cost of goods", value: money(now.cost, currency), note: was(old.cost, before, currency) },
    { label: "Expenses", value: money(now.expenses, currency), note: was(old.expenses, before, currency) },
    { label: "Profit", value: money(profit, currency), note: was(past, before, currency) },
  ];
  if (now.unknown_pieces > 0) {
    const names = now.unknown_products;
    report.remarks.push(`Profit is not full: ${plural(now.unknown_pieces, "piece was", "pieces were")} sold with no purchase rate (${names.slice(0, 5).join(", ")}${names.length > 5 ? " and more" : ""}). Their cost is counted as 0.`);
  }
  if (now.waiting_pieces > 0) report.remarks.push("Some goods were sold before stock was added. Their cost comes with the supplier bill.");
  if (before.known) report.remarks.push(`Compared with ${comparedText(before)}.`);

  if (group === "none") {
    report.columns = [{ label: "Part", type: "text" }, { label: "Amount", type: "money" }, ...(before.known ? [{ label: "Before", type: "money" as const }] : [])];
    const line = (label: string, value: number, then: number): Value[] => [label, value, ...(before.known ? [then] : [])];
    const minus = (value: number) => (value === 0 ? 0 : -value);
    report.rows = [
      line("Sales", now.sales, old.sales), line("Cost of the goods", minus(now.cost), minus(old.cost)),
      ...now.expense_kinds.map(({ category, sum }) => line(`Expense: ${category}`, minus(sum), minus(old.expense_kinds.find((kind) => kind.category === category)?.sum ?? 0))),
      ...(before.known ? old.expense_kinds.filter(({ category }) => !now.expense_kinds.some((kind) => kind.category === category))
        .map(({ category, sum }) => line(`Expense: ${category}`, 0, minus(sum))) : []),
      line("Profit", profit, past),
    ];
  } else {
    const split = group === "day" || group === "month";
    const rows = split
      ? timeLine(now.rows, group, from, to, today).map(({ key, row }) => row ?? { label: key, sales: 0, cost: 0, expenses: 0, unknown_pieces: 0 })
      : [...now.rows].sort((a, b) => profitOf(b) - profitOf(a));
    report.columns = [
      { label: HEADS[group]!, type: group === "day" ? "date" : "text" }, { label: "Sales", type: "money" }, { label: "Cost", type: "money" },
      ...(split ? [{ label: "Expenses", type: "money" as const }] : []), { label: "Profit", type: "money" },
    ];
    report.rows = rows.slice(0, KEPT).map((row) => [nameOf(group, row.label), row.sales, row.cost, ...(split ? [row.expenses ?? 0] : []), profitOf(row)]);
    report.chart = chartOf("Profit", split ? timeForm(rows.length) : "bars",
      (split ? rows : rows.slice(0, 12)).map((row) => ({ label: pointName(group, row.label), value: profitOf(row) })), currency);
    if (!split && now.expenses > 0) report.remarks.push("Shop expenses are not cut in each line.");
    report.total = rows.length;
  }
  report.total = Math.max(report.total, report.rows.length);
  const empty = now.bills === 0 && now.sales === 0 && now.expenses === 0;
  return {
    report,
    data: {
      from, to, ...(empty ? { nothing_recorded: "no sale, return or expense in these days" } : {}),
      sales: now.sales, cost_of_goods: now.cost, expenses: now.expenses, profit, ...(profit < 0 ? { this_is: "a loss" } : {}),
      returned_goods: now.returned, sales_bills: now.bills, expense_kinds: now.expense_kinds,
      pieces_without_a_known_buy_price: now.unknown_pieces, products_without_a_known_buy_price: now.unknown_products,
      period_before: comparedData(before),
      ...(before.known ? {
        before: { sales: old.sales, cost_of_goods: old.cost, expenses: old.expenses, profit: past, expense_kinds: old.expense_kinds },
        change: {
          sales: roundMoney(now.sales - old.sales), cost_of_goods: roundMoney(now.cost - old.cost), expenses: roundMoney(now.expenses - old.expenses),
          profit: roundMoney(profit - past), sales_percent: grown(now.sales, old.sales), profit_percent: grown(profit, past),
        },
      } : {}),
      ...(group === "none" ? {} : rowsFor(report)),
    },
  };
}

/** The profit of a month until today, for the overview. */
export async function monthProfit({ shop, currency, today }: Omit<ReportDesk, "zone">) {
  const now = await shop.profitReport(`${today.slice(0, 8)}01`, today, "none");
  const profit = profitOf(now);
  return {
    tile: { label: "Profit this month", value: money(profit, currency), note: now.unknown_pieces > 0 ? "some purchase rates are missing" : null },
    data: { profit_this_month: profit, expenses_this_month: now.expenses, ...(now.unknown_pieces > 0 ? { profit_is_not_complete: "pieces were sold without a known purchase rate" } : {}) },
  };
}

// ------------------------------------------------------------------- sales

export async function salesReport(desk: ReportDesk, options: { from: string; to: string; group: SalesGroup; order: "high" | "low"; limit: number }): Promise<Made> {
  const { shop, currency, today } = desk;
  const { from, to, order, limit } = options;
  const group = splitBy(options.group, from, to);
  const days = periodBefore(from, to);
  const [now, old] = await Promise.all([shop.salesReport(from, to, group), shop.salesReport(days.from, days.to, group === "set" ? "set" : "month")]);
  const before = compared(from, to, now.first_day);
  const report = base(`Sales by ${GROUP_WORDS[group] ?? group}`, span(from, to));
  const time = group === "day" || group === "month";
  const line = time ? timeLine(now.rows, group, from, to, today).map(({ key, row }) => row ?? { label: key, sales: 0, bills: 0, qty: null, unit: null }) : [];
  const ranked = [...(time ? line : now.rows)].sort((a, b) => (order === "high" ? b.sales - a.sales : a.sales - b.sales));
  // goods without a size are no size that sells best
  const best = now.rows.filter((row) => row.label !== null || (group !== "size" && group !== "colour")).sort((a, b) => b.sales - a.sales)[0];
  report.tiles = [
    { label: "Sales", value: money(now.sales, currency), note: was(old.sales, before, currency) },
    { label: "Bills", value: qty(now.bills), note: before.known ? `${qty(old.bills)} before` : null },
    { label: "Returned", value: money(now.returned, currency), note: "cut from the sales" },
    ...(best === undefined || best.sales <= 0 ? [] : [{
      label: `Best ${group === "salesman" ? "seller" : group === "part" ? "of all" : group}`, value: pointName(group, best.label), note: money(best.sales, currency),
    }]),
  ];
  const pieces = COUNTED.includes(group);
  report.columns = [
    { label: HEADS[group]!, type: group === "day" ? "date" : "text" },
    ...(pieces ? [{ label: "Sold", type: "number" as const, unit: 2 }, { label: "Unit", type: "text" as const, file: true as const }] : []),
    { label: "Bills", type: "number" }, { label: "Sales", type: "money" }, { label: "Share", type: "percent" },
  ];
  // days stand one after another, unless only the best or the slowest were asked for
  const cut = time && line.length <= limit ? line : ranked.slice(0, limit);
  report.rows = cut.map((row) => [nameOf(group, row.label), ...(pieces ? [row.qty, row.unit] : []), row.bills, row.sales, share(row.sales, now.sales)]);
  report.total = ranked.length;
  report.chart = time
    ? chartOf("Sales", timeForm(line.length), line.map((row) => ({ label: pointName(group, row.label), value: row.sales })), currency)
    : chartOf("Sales", "bars", cut.slice(0, 12).map((row) => ({ label: nameOf(group, row.label), value: row.sales })), currency);
  if (group === "set") report.remarks.push("Only full sets are here. Goods sold one by one are not counted.");
  if (now.returned > 0) report.remarks.push(`Goods for ${money(now.returned, currency)} came back and are cut.`);
  if (before.known) report.remarks.push(`Compared with ${comparedText(before)}.`);
  return {
    report,
    data: {
      from, to, ...(now.bills === 0 && now.sales === 0 ? { nothing_recorded: "no sale and no return in these days" } : {}),
      ...(group === "set" ? { counts: "only goods sold as full sets, not all sales" } : {}), total_sales_of_the_whole_range: now.sales, bills: now.bills, returned_goods: now.returned, period_before: comparedData(before),
      ...(before.known ? { before: { sales: old.sales, bills: old.bills }, change: { sales: roundMoney(now.sales - old.sales), sales_percent: grown(now.sales, old.sales) } } : {}),
      ...(best === undefined || best.sales <= 0 ? {} : { best: { [group]: nameOf(group, best.label), sales: best.sales } }),
      ...(pieces && order === "low" ? { note: "Only products that were sold at least once in these days. Goods without any sale are in get_stock_report, kind not_selling." } : {}),
      ...rowsFor(report),
    },
  };
}

// ------------------------------------------------------------------- dues

export async function duesReport(desk: ReportDesk, options: { kind: "collect" | "pay"; older: number | null }): Promise<Made> {
  const { shop, currency, today } = desk;
  const { kind } = options;
  const older = options.older === 0 ? null : options.older;
  const dues = await shop.duesReport(kind, today);
  const late = (row: (typeof dues.rows)[number]) =>
    roundMoney(row.parts.filter((part) => older !== null && daysBetween(part.day, today) > older).reduce((sum, part) => sum + part.amount, 0));
  const rows = dues.rows.map((row) => ({ ...row, older: late(row), age: daysBetween(row.oldest_day, today) }))
    .filter((row) => older === null || row.older > 0).sort((a, b) => (older === null ? b.owed - a.owed : b.older - a.older));
  const sum = (pick: (row: (typeof rows)[number]) => number) => roundMoney(rows.reduce((all, row) => all + pick(row), 0));
  const report = base(kind === "collect" ? "Money to get" : "To pay", `${shortDay(today)}${older === null ? "" : `, older than ${plural(older, "day", "days")}`}`);
  const people = (count: number) => (kind === "collect" ? plural(count, "customer", "customers") : plural(count, "supplier", "suppliers"));
  report.tiles = [
    { label: kind === "collect" ? "Money to get" : "We have to pay", value: money(sum((row) => row.owed), currency), note: people(rows.length) },
    ...(older === null ? [{ label: "Up to 30 days", value: money(sum((row) => row.to_30), currency), note: null }]
      : [{ label: `Older than ${plural(older, "day", "days")}`, value: money(sum((row) => row.older), currency), note: null }]),
    { label: "31 to 60 days", value: money(sum((row) => row.to_60), currency), note: null },
    { label: "Over 60 days", value: money(sum((row) => row.over_60), currency), note: null },
  ];
  report.columns = [
    { label: "Name", type: "text" }, { label: "Phone", type: "text", file: true }, { label: "Area", type: "text", file: true },
    { label: kind === "collect" ? "Owes" : "We have to pay", type: "money" }, ...(older === null ? [] : [{ label: `Older than ${older} days`, type: "money" as const }]),
    { label: "Up to 30 days", type: "money" }, { label: "31 to 60", type: "money" }, { label: "Over 60", type: "money" },
    { label: "Open since", type: "date" }, { label: "Last payment", type: "date" },
  ];
  report.rows = rows.slice(0, KEPT).map((row) => [
    row.name, row.phone, row.area, row.owed, ...(older === null ? [] : [row.older]), row.to_30, row.to_60, row.over_60, row.oldest_day, row.last_payment?.day ?? null,
  ]);
  report.total = rows.length;
  if (rows.length > 0) report.remarks.push("Each bill is counted from its own date. An old balance is counted from the day you wrote it.");
  return {
    report,
    data: {
      what: kind === "collect" ? "customers owe the shop" : "the shop owes suppliers", ...(older === null ? {} : { only_debts_older_than_days: older }),
      people: rows.length, total: sum((row) => row.owed), ...(older === null ? {} : { total_older: sum((row) => row.older) }),
      up_to_30_days: sum((row) => row.to_30), days_31_to_60: sum((row) => row.to_60), over_60_days: sum((row) => row.over_60),
      ...(rows.length === 0 ? { nothing_recorded: dues.total > 0 ? `nothing that old; ${people(dues.total)} with a newer balance` : "nobody has an open balance" } : {}),
      rows: rows.slice(0, FOR_MODEL).map((row) => ({
        person_id: row.person_id, name: row.name, owes: row.owed, ...(older === null ? {} : { of_that_older: row.older }), open_since: row.oldest_day, days_open: row.age,
        ...(row.due_on === null ? {} : { promised_for: row.due_on }),
        last_payment: row.last_payment === null ? "no payment yet" : { ...row.last_payment, days_ago: daysBetween(row.last_payment.day, today) },
      })),
      complete: rows.length <= FOR_MODEL,
    },
  };
}

// ------------------------------------------------------------------- stock

export async function stockReport(desk: ReportDesk, options: { kind: "value" | "not_selling" | "running_out"; days: number }): Promise<Made> {
  const { shop, currency, today, zone } = desk;
  const { kind, days } = options;
  if (kind === "running_out") {
    const found = await shop.runningOut(days, today, zone);
    const report = base("Finishing soon", `within ${plural(days, "day", "days")}, ${shortDay(today)}`);
    report.columns = [
      { label: "Product", type: "text" }, { label: "In stock", type: "number", unit: 2 }, { label: "Unit", type: "text", file: true },
      { label: "Sold per day", type: "number" }, { label: "Days left", type: "number" }, { label: "Order for 30 days", type: "number", unit: 2 },
    ];
    report.rows = found.rows.map((row) => [row.name, row.stock, row.base_unit, row.per_day, row.days_left, row.need_30]);
    report.total = found.total;
    const few = found.too_little_history;
    if (few.length > 0) report.remarks.push(`Not enough old sales to say: ${few.slice(0, 12).join(", ")}${few.length > 12 ? ` and ${few.length - 12} more` : ""}.`);
    return {
      report,
      data: {
        within_days: days, products: found.total,
        rows: found.rows.slice(0, FOR_MODEL).map(({ product_id, name, stock, base_unit, per_day, days_left, need_30 }) =>
          ({ product_id, name, stock, unit: base_unit, sold_per_day: per_day, days_left, to_order_for_30_days: need_30 })),
        complete: found.total <= FOR_MODEL, not_enough_history: few,
      },
    };
  }
  const found = await shop.stockWorth(kind, days, today, zone);
  const idle = kind === "not_selling";
  const report = base(idle ? "Goods not selling" : "Stock value", idle ? `no sale for ${plural(days, "day", "days")}, ${shortDay(today)}` : shortDay(today));
  report.tiles = [
    { label: idle ? "Money stuck in stock" : "Stock value", value: money(found.value, currency), note: "at purchase rate" },
    { label: "Products", value: qty(found.products ?? found.total), note: null },
  ];
  report.columns = [
    { label: "Product", type: "text" }, { label: "In stock", type: "number", unit: 2 }, { label: "Unit", type: "text", file: true },
    { label: "Value", type: "money" }, ...(idle ? [] : [{ label: "Share", type: "percent" as const }]), { label: "Last sale", type: "date" },
  ];
  report.rows = found.rows.slice(0, KEPT).map((row) => [row.name, row.stock, row.base_unit, row.value, ...(idle ? [] : [share(row.value, found.value)]), row.last_sale]);
  report.total = found.total;
  // goods that came into the shop during these days can be unsold too; they are no old stock yet
  const fresh = idle ? (await shop.stockWorth("value", days, today, zone)).rows
    .filter((row) => row.last_sale === null && !found.rows.some((old) => old.product_id === row.product_id)).map((row) => row.name) : [];
  if (fresh.length > 0) report.remarks.push(`Not sold yet, but in the shop for less than ${plural(days, "day", "days")}: ${fresh.slice(0, 12).join(", ")}${fresh.length > 12 ? ` and ${fresh.length - 12} more` : ""}.`);
  if (found.unknown_products > 0) report.remarks.push(`${plural(found.unknown_products, "product has", "products have")} goods have no purchase rate. They are counted as 0.`);
  return {
    report,
    data: {
      ...(idle ? { without_a_sale_for_days: days, never_sold_yet_but_newer_than_that: fresh.slice(0, FOR_MODEL) } : {}), products: found.products ?? found.total, value_at_buy_price: found.value, products_with_an_unknown_buy_price: found.unknown_products,
      rows: found.rows.slice(0, FOR_MODEL).map((row) => ({
        product_id: row.product_id, name: row.name, stock: row.stock, unit: row.base_unit, value: row.value, last_sale: row.last_sale ?? "never sold",
        ...(idle ? { days_without_a_sale: daysBetween(row.since, today) } : {}),
      })),
      complete: found.total <= FOR_MODEL,
    },
  };
}

// ------------------------------------------------------------------- cash

/** What came or went, in words. Money between two own accounts is neither. */
export const MONEY_WORDS: Record<MoneyKind, string> = {
  sale: "Sales", collection: "Customers paid", refund: "Money back for goods returned", sale_cancel: "Given back for cancelled sales",
  purchase: "Supplier bills paid", supplier_payment: "Suppliers paid", purchase_cancel: "Back from cancelled supplier bills", expense: "Expenses",
  owner_in: "Owner put in", owner_out: "Owner took out", move_in: "From another account", move_out: "To another account",
  count: "Gap at counting", start: "First count",
};
const MONEY_ORDER = Object.keys(MONEY_WORDS) as MoneyKind[];

/** Opening and closing of all accounts together; null when one that was used is not known. */
export function cashEnds({ accounts }: Pick<CashBook, "accounts">) {
  const add = (pick: "opening" | "closing") =>
    (accounts.length === 0 || accounts.some((account) => account[pick] === null) ? null : roundMoney(accounts.reduce((sum, account) => sum + account[pick]!, 0)));
  return { opening: add("opening"), closing: add("closing"), unknown: accounts.filter((account) => account.closing === null).map((account) => METHOD_NAMES[account.method]) };
}

export async function cashReport(desk: ReportDesk, options: { from: string; to: string }): Promise<Made> {
  const { shop, currency } = desk;
  const { from, to } = options;
  const book = await shop.cashBook(null, from, to, 1);
  const spent = book.kinds.some(({ kind }) => kind === "expense") ? (await shop.expenses({ from, to, category: null, limit: 1, offset: 0 })).kinds : [];
  const kinds = book.kinds.filter(({ kind, sum }) => kind !== "move_in" && kind !== "move_out" && sum !== 0)
    .sort((a, b) => MONEY_ORDER.indexOf(a.kind) - MONEY_ORDER.indexOf(b.kind));
  const real = kinds.filter(({ kind }) => kind !== "count");
  const sum = (sign: 1 | -1) => roundMoney(real.reduce((all, { sum: value }) => (value * sign > 0 ? all + value * sign : all), 0));
  const [came, went, ends] = [sum(1), sum(-1), cashEnds(book)];
  const report = base("Money in and out", span(from, to));
  const known = (value: number | null) => (value === null ? "Not set" : money(value, currency));
  report.tiles = [
    { label: "At the start", value: known(ends.opening), note: null }, { label: "Came in", value: money(came, currency), note: null },
    { label: "Went out", value: money(went, currency), note: null }, { label: "At the end", value: known(ends.closing), note: null },
  ];
  report.columns = [{ label: "What", type: "text" }, { label: "Entries", type: "number" }, { label: "Came in", type: "money" }, { label: "Went out", type: "money" }];
  report.rows = kinds.map(({ kind, sum: value, count }) => [MONEY_WORDS[kind], count, value > 0 ? value : null, value < 0 ? -value : null]);
  report.total = report.rows.length;
  report.chart = chartOf("Money in and out", "bars", kinds.map(({ kind, sum: value }) => ({ label: MONEY_WORDS[kind], value })), currency);
  if (ends.unknown.length > 0) report.remarks.push(`Money in ${ends.unknown.join(", ")} is not counted yet.`);
  return {
    report,
    data: {
      from, to, ...(kinds.length === 0 ? { nothing_recorded: "no money came or went in these days" } : {}),
      opening_balance: ends.opening ?? "not known, it was never counted", came_in: came, went_out: went, closing_balance: ends.closing ?? "not known, it was never counted",
      balance_unknown_for: ends.unknown,
      kinds: kinds.map(({ kind, sum: value, count }) => ({ what: MONEY_WORDS[kind], entries: count, [value > 0 ? "came_in" : "went_out"]: Math.abs(value) })),
      ...(spent.length === 0 ? {} : { expenses_by_kind: spent }),
      accounts: book.accounts.map((account) => ({ account: METHOD_NAMES[account.method], opening: account.opening, closing: account.closing })),
    },
  };
}

// ------------------------------------------------------------------- changes

export async function changesReport(desk: ReportDesk, options: { from: string; to: string; member: string | null; limit: number; offset: number }): Promise<Made> {
  const { shop, currency, zone } = desk;
  const { from, to, member, limit, offset } = options;
  const found = await shop.changeReport({ from, to, zone, member, limit, offset });
  const report = base("Changes", `${span(from, to)}${member === null ? "" : `, ${member}`}`);
  report.columns = [{ label: "When", type: "text" }, { label: "Who", type: "text" }, { label: "What", type: "text" }, { label: "Details", type: "text" }];
  const lines = found.rows.map((row) => ({ when: moment(zone, new Date(row.created_at)), who: row.actor, ...changeWords(row, currency) }));
  report.rows = lines.map(({ when, who, what, details }) => [when, who, what, details]);
  report.total = found.total;
  return {
    report,
    data: {
      from, to, total_count: found.total, complete: offset + lines.length >= found.total, team: found.members,
      ...(found.total === 0 ? { nothing_recorded: "nothing was saved or changed in these days" } : {}), rows: lines,
    },
  };
}

// ------------------------------------------------------------------- each person

/** Below the purchase rate stands only here and on "Please check": both are for the owner and managers. */
export async function peopleReport(desk: ReportDesk, options: { from: string; to: string; member: string | null }): Promise<Made> {
  const { shop, currency, zone } = desk;
  const { from, to, member } = options;
  const found = await shop.personReport({ from, to, zone, member });
  const { rows } = found;
  const one = rows.length === 1 && member !== null ? rows[0]! : null;
  const report = base("Record of each person", `${span(from, to)}${one === null ? member === null ? "" : `, ${member}` : `, ${one.name}`}`);
  const sum = (pick: "bills" | "sales" | "low_bills" | "cut" | "asked" | "allowed" | "loss" | "loss_bills" | "cancelled") => roundMoney(rows.reduce((all, row) => all + row[pick], 0));
  report.tiles = [
    { label: "Sales", value: money(sum("sales"), currency), note: plural(sum("bills"), "bill", "bills") },
    { label: "Below normal price", value: money(sum("cut"), currency), note: plural(sum("low_bills"), "bill", "bills") },
    { label: "Asked for an OK", value: qty(sum("asked")), note: `${qty(sum("allowed"))} allowed` },
    { label: "Cancelled", value: qty(sum("cancelled")), note: sum("cancelled") === 1 ? "bill" : "bills" },
  ];
  report.columns = [
    { label: "Name", type: "text" }, { label: "Bills", type: "number" }, { label: "Sales", type: "money" }, { label: "Cancelled", type: "number" },
    { label: "Low price bills", type: "number" }, { label: "Below normal", type: "money" }, { label: "Most on a bill", type: "percent" },
    { label: "Below purchase rate", type: "money" }, { label: "Asked", type: "number" }, { label: "Allowed", type: "number" },
    { label: "Not allowed", type: "number", file: true }, { label: "No answer", type: "number", file: true }, { label: "Returned", type: "money", file: true }, { label: "Limit", type: "percent", file: true },
  ];
  report.rows = rows.map((row) => [
    row.name, row.bills, row.sales, row.cancelled, row.low_bills, row.cut, row.most_percent, row.loss, row.asked, row.allowed, row.refused, row.no_answer, row.returned, row.discount_limit,
  ]);
  report.total = rows.length;
  if (rows.some((row) => row.cut > 0) && rows.length > 1) {
    report.chart = chartOf("Below the normal price", "bars", rows.filter((row) => row.cut > 0).slice(0, 12).map((row) => ({ label: row.name, value: row.cut })), currency);
  }
  if (rows.some((row) => row.cancelled > 0)) report.remarks.push("Cancelled bills are not in the other figures.");
  if (rows.some((row) => row.cut > 0)) report.remarks.push("The low price of an order counts for the person who took the order.");
  return {
    report,
    data: {
      from, to, team: found.members, ...(rows.length === 0 ? { nothing_recorded: member === null ? "nobody sold anything in these days" : "nobody with this name; team holds the names" } : {}),
      together: { sales: sum("sales"), bills: sum("bills"), below_normal_price: sum("cut"), bills_below_normal_price: sum("low_bills"), below_buy_price: sum("loss") },
      people: rows.map((row) => ({
        name: row.name, role: row.role, ...(row.gone ? { has_left: true } : {}), discount_limit_percent: row.role === "owner" ? "the owner has none" : row.discount_limit ?? "no limit",
        bills: row.bills, sales: row.sales, goods_returned: row.returned, cancelled_bills: row.cancelled,
        bills_below_normal_price: row.low_bills, below_normal_price: row.cut, most_percent_below_on_one_bill: row.most_percent, bills_below_buy_price: row.loss_bills, below_buy_price: row.loss, bills_not_checked_yet: row.not_checked,
        asked_for_an_ok: row.asked, allowed: row.allowed, not_allowed: row.refused, nobody_answered_in_time: row.no_answer,
      })),
      complete: true,
    },
  };
}

// ------------------------------------------------------------------- on the screen

function cell(column: ReportColumn, row: readonly Value[], index: number, currency: string): string {
  const value = row[index] ?? null;
  if (value === null || value === "") return "—";
  if (typeof value === "string") return column.type === "date" ? shortDay(value) : value;
  if (column.type === "money") return money(value, currency);
  if (column.type === "percent") return `${qty(value)}%`;
  return column.unit === undefined ? qty(value) : `${qty(value)} ${String(row[column.unit] ?? "")}`.trim();
}
const numeric = ({ type }: ReportColumn) => type === "number" || type === "money" || type === "percent";

/** The rows as they are read: on the screen, or with the columns that only a file has. */
export function cellsOf(report: Report, currency: string, file: boolean): { columns: { label: string; number: boolean }[]; rows: string[][] } {
  const shown = report.columns.flatMap((column, index) => (file || column.file !== true ? [index] : []));
  return {
    columns: shown.map((index) => ({ label: report.columns[index]!.label, number: numeric(report.columns[index]!) })),
    rows: report.rows.map((row) => shown.map((index) => {
      const column = report.columns[index]!;
      return cell(file ? { label: column.label, type: column.type } : column, row, index, currency);
    })),
  };
}

export function viewOf(report: Report, show: string, currency: string): View | undefined {
  if (show === "none") return undefined;
  const { title, note, total, chart } = report;
  if (show === "dashboard" && report.tiles.length > 0) return { type: "dashboard", title, note, tiles: report.tiles, attention: [], chart };
  const rows = cellsOf(report, currency, false);
  // one point is no change over time; the table says it better
  if (show === "chart" && chart !== null) return { type: "chart", title, note, chart, ...rows, total };
  return { type: "table", title, note, ...rows, total, marks: report.rows.map(() => null) };
}

export const reportTitle = (report: Report) => upper(`${report.title}, ${report.note}`);
