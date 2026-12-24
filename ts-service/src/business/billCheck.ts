import { money, qty, roundMoney } from "./rules/money.js";
import type { View } from "./views.js";

/** Adds up a supplier bill that was read from a photo. The model reads, this file calculates. */

export type BillRow = { line: number; name: string; qty: number; rate: number; discount: number | null; written: number | null; unclear: string | null };
export type Bill = { rows: BillRow[]; extra: number | null; tax: number | null; written_total: number | null };

/** Paper bills are often written without paisa: 1,249.50 as 1,250 or 1,249 is no mistake. */
const fits = (written: number, right: number) => Math.abs(written - right) < 0.005 || (Number.isInteger(written) && Math.abs(written - right) < 1);

export function checkBill({ rows, extra, tax, written_total }: Bill, currency: string) {
  const lines = rows.map((row) => {
    const right = roundMoney(row.qty * row.rate - (row.discount ?? 0));
    return { ...row, right_amount: right, fits: row.unclear !== null || row.written === null ? null : fits(row.written, right) };
  });
  const sum = roundMoney(lines.reduce((all, line) => all + line.right_amount, 0));
  const total = roundMoney(sum + (extra ?? 0) + (tax ?? 0));
  const unclear = lines.filter((line) => line.unclear !== null);
  const wrong = lines.filter((line) => line.fits === false);
  const totalFits = written_total === null ? null : fits(written_total, total);
  const all = unclear.length === 0 && wrong.length === 0 && totalFits !== false;
  const next = unclear.length > 0
    ? "Ask about every unclear line in one message, with the name of the product and what it could be. Do not prepare a card before it is clear."
    : wrong.length > 0 || totalFits === false
      ? "Name what is written and what it should be, and ask whether to enter it as written or as calculated. As written: when the paper asks for more, the difference goes into extra_cost; when it asks for less, into the discount of a line."
      : "All sums fit. Go on with find_person and find_product, then prepare_purchase.";
  const data = {
    all_fits: all, lines: lines.map(({ fits: ok, ...line }) => ({ ...line, state: ok === false ? "wrong" : line.unclear !== null ? "unclear" : ok === null ? "no amount written" : "fits" })),
    sum_of_lines: sum, extra, tax, calculated_total: total, written_total, total_difference: written_total === null ? null : roundMoney(written_total - total),
    wrong_lines: wrong.map((line) => line.line), unclear_lines: unclear.map((line) => line.line), next,
  };
  const show = (value: number | null) => (value === null ? "—" : money(value, currency));
  const view: View = {
    type: "table", title: "Check of the bill", total: lines.length,
    note: [`calculated ${money(total, currency)}`, ...(written_total === null ? [] : [`on the bill ${money(written_total, currency)}`])].join(", "),
    columns: [
      { label: "Line", number: false }, { label: "Product", number: false }, { label: "Quantity", number: true }, { label: "Price", number: true },
      { label: "On the bill", number: true }, { label: "Calculated", number: true },
    ],
    rows: lines.map((line) => [
      String(line.line), line.unclear === null ? line.name : `${line.name} (unclear: ${line.unclear})`, qty(line.qty), money(line.rate, currency), show(line.written), money(line.right_amount, currency),
    ]),
    marks: lines.map((line) => (line.fits === false ? "out" : line.unclear !== null ? "low" : null)),
  };
  return { data, view };
}
