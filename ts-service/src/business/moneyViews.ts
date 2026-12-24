import { METHOD_NAMES, upper } from "./cards.js";
import { shortDay } from "./rules/dates.js";
import { money } from "./rules/money.js";
import { cashEnds, MONEY_WORDS } from "./reports.js";
import type { Method } from "./inputs.js";
import type { Balances, CashBook, CashRow, Expense } from "./store.js";
import type { View } from "./views.js";

/** Tables of cash, bank and expenses. */

type Table = Extract<View, { type: "table" }>;
const table = (title: string, note: string | null, columns: Table["columns"], rows: Table["rows"], total: number): Table =>
  ({ type: "table", title, note, columns, rows, total, marks: rows.map(() => null) });
const known = (value: number | null, currency: string) => (value === null ? "not known" : money(value, currency));

/** "Expense 3, Tea: for the guests" */
export function whatText({ kind, no, name, note }: Pick<CashRow, "kind" | "no" | "name" | "note">): string {
  const place = METHOD_NAMES[name as Method] ?? name;
  const words: Record<CashRow["kind"], string> = {
    sale: `Sale ${no}`, sale_cancel: `Sale ${no} cancelled`, refund: `Return ${no}`, collection: `${name} paid`, purchase: `Purchase ${no}`, purchase_cancel: `Purchase ${no} cancelled`,
    supplier_payment: `Paid ${name}`, expense: `Expense ${no}, ${name}`, move_in: `From ${place}`, move_out: `To ${place}`,
    owner_in: MONEY_WORDS.owner_in, owner_out: MONEY_WORDS.owner_out, count: "Counted, difference", start: MONEY_WORDS.start,
  };
  return `${words[kind]}${note === null ? "" : `: ${note}`}`;
}

export function cashTable(book: CashBook, currency: string, days: string): View {
  const several = book.accounts.length > 1;
  const ends = cashEnds(book);
  const title = book.accounts.length === 1 ? `Cash book: ${METHOD_NAMES[book.accounts[0]!.method]}` : "Cash book";
  return table(title, `${days}, ${known(ends.opening, currency)} at the start, ${known(ends.closing, currency)} at the end`, [
    { label: "Day", number: false }, { label: "What", number: false }, ...(several ? [{ label: "Account", number: false }] : []),
    { label: "In", number: true }, { label: "Out", number: true }, { label: "Balance", number: true },
  ], book.rows.map((row) => [
    shortDay(row.day), whatText(row), ...(several ? [METHOD_NAMES[row.method]] : []),
    row.amount > 0 ? money(row.amount, currency) : "—", row.amount < 0 ? money(-row.amount, currency) : "—", row.balance === null ? "—" : money(row.balance, currency),
  ]), book.total);
}

export function balanceTable({ accounts, total }: Balances, currency: string): View {
  const rows = accounts.filter((account) => account.used);
  return table("Cash and bank", total === null ? null : `together ${money(total, currency)}`, [
    { label: "Account", number: false }, { label: "Balance", number: true }, { label: "Last counted", number: false },
  ], rows.map((account) => [upper(METHOD_NAMES[account.method]), known(account.balance, currency), account.last_count === null ? "never" : shortDay(account.last_count.day)]), rows.length);
}

export function expenseTable(title: string, rows: readonly Expense[], total: number, currency: string, note: string): View {
  return table(title, note, [
    { label: "Number", number: false }, { label: "Day", number: false }, { label: "Kind", number: false }, { label: "Note", number: false }, { label: "Paid by", number: false }, { label: "Amount", number: true },
  ], rows.map((row) => [
    String(row.no), shortDay(row.day), row.category, row.cancelled ? `Cancelled: ${row.cancel_reason ?? ""}` : (row.note ?? "—"), METHOD_NAMES[row.method], money(row.amount, currency),
  ]), total);
}
