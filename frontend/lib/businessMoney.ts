import { t } from "./businessWords";
import { tsRequest } from "./api";
import type { MyBusiness } from "./business";
import { daysAgo, today, type Method, type Page } from "./businessSales";
import { downloadFile, zone, type Chart, type Column, type ShownCard, type Tile } from "./businessWork";

/** Cash, expenses and reports of dYna Business: the shapes and the calls. Every figure comes finished from the server. */

export type Account = {
  id: string;
  method: Method;
  /** null: nobody has counted it yet, which is not zero */
  balance: number | null;
  used: boolean;
  last_count: { day: string; counted: number; difference: number | null; by: string } | null;
};
export type Balances = { total: number | null; accounts: Account[] };
export type BookRow = { day: string; at: string; method: Method; what: string; amount: number; balance: number | null; by: string };
export type CashBook = {
  accounts: { id: string; method: Method; opening: number | null; closing: number | null; in: number; out: number }[];
  total: number;
  /** oldest first */
  rows: BookRow[];
};
export type Expense = {
  no: number;
  category: string;
  amount: number;
  day: string;
  note: string | null;
  cancelled: boolean;
  cancel_reason: string | null;
  method: Method;
  by: string;
};
export type ExpenseList = Page<Expense> & { sum: number; kinds: { category: string; sum: number; count: number }[]; used: string[] };

/** The name of the place where the money is. */
export const PLACE: Record<Method, string> = { get cash() { return t("Cash"); }, get bank() { return t("Bank"); }, easypaisa: "Easypaisa", jazzcash: "JazzCash", get cheque() { return t("Cheques"); } };

export const hasCash = ({ shop, me }: MyBusiness) => me.role !== "salesman" && shop.sections.includes("cash");
export const hasExpenses = ({ shop, me }: MyBusiness) => me.role !== "salesman" && shop.sections.includes("expenses");

type Made = { card: ShownCard };
const send = (path: string, requestId: string, body: object) =>
  tsRequest<Made>(`/business/money/${path}`, { method: "POST", body: JSON.stringify({ request_id: requestId, ...body }) });

export const getBalances = () => tsRequest<Balances>("/business/money/balances");
export const getCashBook = (from: string, to: string, account: string | null) =>
  tsRequest<CashBook>(`/business/money/book?${new URLSearchParams({ from, to, ...(account === null ? {} : { account }) })}`);
export const listExpenses = (query: { from: string; to: string; category: string | null; offset: number; limit?: number }) =>
  tsRequest<ExpenseList>(`/business/money/expenses?${new URLSearchParams({
    from: query.from, to: query.to, limit: String(query.limit ?? 50), offset: String(query.offset), ...(query.category === null ? {} : { category: query.category }),
  })}`);

type Entry = { amount: number; date: string; note: string | null };
/** These only make the card. It is saved with its own Save button. */
export const checkExpense = (requestId: string, body: Entry & { category: string; method: Method }) => send("expenses", requestId, body);
export const checkExpenseCancel = (requestId: string, no: number, reason: string) => send(`expenses/${no}/cancel`, requestId, { reason });
export const checkMove = (requestId: string, body: Entry & { from_id: string; to_id: string }) => send("move", requestId, body);
export const checkOwnerMoney = (requestId: string, body: Entry & { kind: "in" | "out"; method: Method }) => send("owner", requestId, body);
export const checkCount = (requestId: string, body: { method: Method; date: string; counted: number; note: string | null }) => send("count", requestId, body);

// ---------------------------------------------------------------- reports

export type ReportName = "profit" | "sales" | "dues" | "stock" | "money" | "people" | "changes";
export type Report = {
  title: string;
  note: string;
  tiles: Tile[];
  columns: Column[];
  rows: string[][];
  total: number;
  chart: Chart | null;
  remarks: string[];
};
export type ReportQuery = Record<string, string>;

/** The reports of this person, the most asked one first. The server checks the role again. */
export function reportsOf({ shop, me }: MyBusiness): { key: ReportName; label: string }[] {
  if (me.role === "salesman") return [];
  const lead = me.role !== "accounts";
  const on = (...sections: MyBusiness["shop"]["sections"]) => sections.some((section) => shop.sections.includes(section));
  return [
    ...(lead ? [{ key: "profit" as const, label: t("Profit") }] : []),
    { key: "sales", label: t("Sales") },
    ...(on("customers", "suppliers") ? [{ key: "dues" as const, label: t("Unpaid money") }] : []),
    ...(lead ? [{ key: "stock" as const, label: t("Stock") }] : []),
    ...(on("cash") ? [{ key: "money" as const, label: t("Money") }] : []),
    ...(lead && on("watch") ? [{ key: "people" as const, label: t("Each person") }] : []),
    ...(lead ? [{ key: "changes" as const, label: t("Changes") }] : []),
  ];
}

const params = (query: ReportQuery) => new URLSearchParams({ ...query, timezone: zone() });
export const getReport = (name: ReportName, query: ReportQuery) => tsRequest<{ report: Report; team?: string[] }>(`/business/reports/${name}?${params(query)}`);

export type ReportFormat = "excel" | "pdf";
const ending = (format: ReportFormat) => (format === "excel" ? "xlsx" : "pdf");
/** A name that every computer takes; letters of any language stay. */
export const fileName = (title: string, format: ReportFormat) =>
  `${title.replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "report"}.${ending(format)}`;
export const downloadReport = (name: ReportName, query: ReportQuery, title: string, format: ReportFormat) =>
  downloadFile(`/business/reports/${name}?${params({ ...query, format })}`, fileName(title, format));
/** The file of a report of a chat: the same figures that the answer showed. */
export const downloadChatReport = (view: { chat: string; report: string; title: string; format: ReportFormat }) =>
  downloadFile(`/business/chats/${view.chat}/reports/${view.report}?${new URLSearchParams({ format: view.format, title: view.title.slice(0, 80) })}`, fileName(view.title, view.format));

export const TIMES = [
  { key: "month", get label() { return t("This month"); } },
  { key: "last", get label() { return t("Last month"); } },
  { key: "0", get label() { return t("Today"); } },
  { key: "6", get label() { return t("Last 7 days"); } },
  { key: "29", get label() { return t("Last 30 days"); } },
  { key: "year", get label() { return t("This year"); } },
  { key: "own", get label() { return t("Choose days"); } },
] as const;
export type Time = (typeof TIMES)[number]["key"];

/** First and last day of a choice, on this device. */
export function daysFor(time: Exclude<Time, "own">, now = today()): { from: string; to: string } {
  if (time === "month") return { from: `${now.slice(0, 8)}01`, to: now };
  if (time === "year") return { from: `${now.slice(0, 5)}01-01`, to: now };
  if (time === "last") {
    const end = new Date(`${now.slice(0, 8)}01T00:00:00Z`);
    end.setUTCDate(0);
    const to = end.toISOString().slice(0, 10);
    return { from: `${to.slice(0, 8)}01`, to };
  }
  return { from: daysAgo(Number(time)), to: now };
}
