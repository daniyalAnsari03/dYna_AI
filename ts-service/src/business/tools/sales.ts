import { z } from "zod";
import { Day, Id } from "../inputs.js";
import { problem } from "../problems.js";
import { defineTool } from "../registry.js";
import { isDay, shortDay } from "../rules/dates.js";
import { LEDGER_WORDS, ledgerTable, saleTable, saleView } from "../views.js";
import { ALL, BOOKS, HEADS, maybeMoney, method, money, note, page, personId, productId, qty, range, SELLERS, unit } from "./fields.js";
import { openSale, saleForModel } from "./reading.js";
import { personForModel, remember } from "./shared.js";

/** Sales, customers, orders, quotations and price lists: steps 3 and 6. */

const P = "00000000-0000-4000-8000-000000000001";
const C = "00000000-0000-4000-8000-000000000006";
const saleNo = z.number().int().positive().describe("The number of the sale as it is printed on the bill.");
const orderNo = z.number().int().positive().describe("The number of the order.");
const NOTHING_SAVED = "Nothing is saved until the person presses Allow. ";

const saleItems = z.array(z.object({
  product_id: productId,
  qty,
  unit,
  price: maybeMoney("Price for one of the unit above, when the person said one; null takes the saved price."),
  discount: maybeMoney("Discount on this line as an amount of money; null when none was said."),
})).min(1).max(100).describe("One entry per product that is sold.");
const returned = z.array(z.object({ product_id: productId, qty, unit })).min(1).max(100).describe("One entry per product that comes back.");

const WRONG_DAYS = problem("wrong_dates", "These days are not a valid range.", "Work the days out again from today's date in the facts.");
const daysOf = (from: string, to: string) => (from === to ? shortDay(from) : `${shortDay(from)} to ${shortDay(to)}`);

export const listSales = defineTool({
  name: "list_sales", does: "read", agents: ["sales"], short: "list sales by date, customer or payment state",
  description:
    "Lists sales and returns of a range of days, for everybody or for one customer. " +
    "Use it for 'today's sales', 'which bills are unpaid' and 'who has to pay us'. An unpaid bill can be old: when no days were said, take from 2000-01-01 for unpaid ones. " +
    "Do not use it for totals per product or month (the reports specialist) or for the balance of a customer (get_customer_ledger). " +
    "Call find_person first when a customer is named. " +
    "It returns rows, total_count and complete; a cut list is not everything. For unpaid bills of everybody it also returns customers_who_owe (not to a salesman), with the whole balance of each: this answers who has to pay.",
  input: {
    ...range,
    person_id: Id.nullable().describe("The customer from find_person; null for all customers."),
    state: z.enum(["all", "paid", "unpaid", "cancelled"]).describe("unpaid also holds bills that are paid in part."),
    ...page,
  },
  show: ["none", "table"], roles: ALL, sections: ["sales"], step: 3,
  example: { say: "today's sales", input: { from: "2026-01-15", to: "2026-01-15", person_id: null, state: "all", limit: 50, offset: 0 } },
  busy: "Reading the sales",
  async run({ from, to, person_id, state, limit, offset }, run, show) {
    if (!isDay(from) || !isDay(to) || from > to) return WRONG_DAYS;
    // a balance can come from before the app, without any bill
    const [{ total, sum, open, rows }, owing] = await Promise.all([
      run.shop.sales({ from, to, person: person_id, state, limit, offset }),
      state === "unpaid" && person_id === null && run.mine.me.role !== "salesman" ? run.shop.customers(null, true, 50, 0) : null,
    ]);
    const debts = owing === null ? {} : {
      customers_who_owe: owing.rows.map((row) => ({ name: row.name, balance_owed: row.balance })),
      customers_who_owe_count: owing.total, owed_by_all_customers: owing.owed,
    };
    const days = daysOf(from, to);
    const whose = run.mine.me.role === "salesman" ? "only the sales of this salesman" : "all sales of the shop";
    if (rows.length === 0) return { data: { rows: [], checked: `${whose}, state ${state}, ${days}`, total_count: total, ...debts } };
    return {
      data: {
        checked: whose, total_count: total, complete: offset + rows.length >= total,
        sum_of_all_rows_less_returns_and_cancelled: sum, still_open_in_all_rows: open, ...debts,
        rows: rows.map((row) => ({
          sale_no: row.no, is: row.cancelled ? "cancelled" : row.kind, day: row.day, customer: row.person, total: row.total, still_open: row.open, due_on: row.due_on, sold_by: row.by,
        })),
      },
      ...(show === "table" ? { view: saleTable(state === "unpaid" ? "Unpaid sales" : state === "cancelled" ? "Cancelled sales" : "Sales", rows, total, run.mine.shop.currency, days) } : {}),
    };
  },
});

export const getSale = defineTool({
  name: "get_sale", does: "read", agents: ["sales"], short: "open one sale with its lines and payments",
  description:
    "Opens one sale with every line, its payments and what is still open. " +
    "Use it before a return or a cancellation, and when a person asks what was on a bill. " +
    "Do not use it to search; list_sales does that. " +
    "Nothing has to be called first when the number is known. " +
    "It returns no row when the sale does not exist or belongs to another salesman.",
  input: { sale_no: saleNo },
  show: ["none", "table"], roles: ALL, sections: ["sales"], step: 3,
  example: { say: "what was on bill 1042?", input: { sale_no: 1042 } },
  busy: "Opening the sale",
  async run({ sale_no }, run, show) {
    const sale = await openSale(run, sale_no);
    if (sale === null) return { data: { rows: [], checked: `sale number ${sale_no}` } };
    return { data: saleForModel(sale), ...(show === "table" ? { view: saleView(sale, run.mine.shop.currency) } : {}) };
  },
});

export const getCustomerLedger = defineTool({
  name: "get_customer_ledger", does: "read", agents: ["sales"], short: "show the ledger of a customer with the balance",
  description:
    "Shows the ledger of one customer: every sale, return and payment of the range, with the balance after each. " +
    "Use it for 'what does this customer owe' and 'show the khata'. " +
    "Do not use it for everybody who owes money; the reports specialist has the dues report. " +
    "Call find_person first. " +
    "It returns the opening balance, the rows and the closing balance; use these and never add up yourself.",
  input: { person_id: personId, ...range },
  show: ["none", "table"], roles: BOOKS, sections: ["customers"], step: 3,
  example: { say: "show the khata of Example Store for this month", input: { person_id: C, from: "2026-01-01", to: "2026-01-31" } },
  busy: "Reading the ledger",
  async run({ person_id, from, to }, run, show) {
    if (!isDay(from) || !isDay(to) || from > to) return WRONG_DAYS;
    const ledger = await run.shop.ledger(person_id, from, to, 200);
    remember(run, [{ id: ledger.person.id, name: `${ledger.person.name} (customer)` }]);
    return {
      data: {
        customer: personForModel(ledger.person), balance_at_the_start: ledger.opening, balance_at_the_end: ledger.closing,
        total_count: ledger.total, complete: ledger.rows.length >= ledger.total,
        rows: ledger.rows.map((row) => ({ day: row.day, what: LEDGER_WORDS[row.kind], sale_no: row.sale_no, amount: row.amount, balance_after: row.balance, note: row.note })),
      },
      ...(show === "table" ? { view: ledgerTable(ledger, run.mine.shop.currency, daysOf(from, to)) } : {}),
    };
  },
});

export const prepareSale = defineTool({
  name: "prepare_sale", does: "prepare", agents: ["sales"], short: "make a sale, for cash or on credit",
  description:
    `Prepares the card of a new sale. ${NOTHING_SAVED}` +
    "Use it when goods leave the shop now. " +
    "Do not use it for an order that is delivered later (prepare_order) or for a price offer (prepare_quotation). " +
    "Call find_product for every product first, and find_person when a customer is named. " +
    "Use the price the person said; null takes the saved price. Without a name and fully paid, person_id is null; on credit a customer is needed. " +
    "It returns the total, the balance of the customer after it and warnings about stock and credit limit.",
  input: {
    person_id: Id.nullable().describe("The customer from find_person; null only for a fully paid sale without a name."),
    price_kind: z.enum(["retail", "wholesale"]).describe("Which saved price to take where price is null: wholesale for shops, retail for walk-in customers."),
    items: saleItems,
    bill_discount: maybeMoney("Discount on the whole bill as an amount of money; null when none was said."),
    paid: maybeMoney("Money received now. null when the whole bill was paid, so that the app takes the total; 0 when all of it is on credit."),
    method: method.nullable().describe("How it was paid; null when paid is 0, cash when nothing was said."),
    due_on: Day.nullable().describe("The day the customer promised to pay; null when none was said."),
    date: Day.describe("Day of the sale; today unless the person said another day."),
    note,
  },
  roles: SELLERS, sections: ["sales"], step: 3,
  example: {
    say: "sold 5 blue mugs to Example Store, 1000 received, rest on credit",
    input: {
      person_id: C, price_kind: "wholesale", items: [{ product_id: P, qty: 5, unit: "piece", price: null, discount: null }],
      bill_discount: null, paid: 1000, method: "cash", due_on: null, date: "2026-01-15", note: null,
    },
  },
  busy: "Preparing the sale",
  card: "sale",
});

export const prepareSaleReturn = defineTool({
  name: "prepare_sale_return", does: "prepare", agents: ["sales"], short: "take goods back from a customer",
  description:
    `Prepares a card for goods that a customer brings back. ${NOTHING_SAVED}` +
    "Use it for all or a part of the goods of one sale. " +
    "Do not use it when the whole bill was written wrong; that is prepare_sale_cancel. " +
    "Call get_sale first, because only goods of that sale can come back. " +
    "It returns the money or credit the customer gets back and the stock after it.",
  input: {
    sale_no: saleNo, items: returned,
    refund: z.enum(["cash", "bank", "credit"]).describe("How the customer gets the value back; credit takes it off the balance. Ask when it was not said."),
    note,
  },
  roles: HEADS, sections: ["sales"], step: 3,
  example: { say: "2 mugs of bill 1042 came back, give cash", input: { sale_no: 1042, items: [{ product_id: P, qty: 2, unit: "piece" }], refund: "cash", note: null } },
  busy: "Preparing the return",
  card: "sale_return",
  toInput: (input, run) => ({ ...input, date: run.today }),
});

export const prepareSaleCancel = defineTool({
  name: "prepare_sale_cancel", does: "prepare", agents: ["sales"], short: "cancel a wrong sale",
  description:
    `Prepares a card that cancels one sale that was written wrong. The sale stays in the record; stock and credit go back. ${NOTHING_SAVED}` +
    "Use it for a mistake in the bill. " +
    "Do not use it when the customer brings goods back (prepare_sale_return). " +
    "Call get_sale first and be sure that it is the right bill. " +
    "It returns what goes back into stock and what happens to the balance.",
  input: { sale_no: saleNo, reason: z.string().min(1).max(200).describe("Why, copied from the person's message without changing it. Ask when it was not said.") },
  roles: HEADS, sections: ["sales"], step: 3,
  example: { say: "cancel bill 1042, wrong customer", input: { sale_no: 1042, reason: "wrong customer" } },
  busy: "Preparing the cancellation",
  card: "sale_cancel",
  toInput: (input, run) => ({ ...input, date: run.today }),
});

export const prepareCustomer = defineTool({
  name: "prepare_customer", does: "prepare", agents: ["sales"], short: "add or change a customer",
  description:
    `Prepares a card that adds a customer or changes one. ${NOTHING_SAVED}` +
    "Use it for a new customer, a new phone number, area or credit limit. " +
    "Do not use it for a supplier (the purchase specialist) or for a payment (prepare_customer_payment). " +
    "Call find_person first, so that nobody is added twice. " +
    "For a change send null for everything that stays. A salesman can add a customer, but not set a limit or an opening balance.",
  input: {
    person_id: Id.nullable().describe("null for a new customer; for a change the person_id from find_person."),
    name: z.string().min(1).max(80).describe("Name of the person or shop as it was said."),
    phone: z.string().max(30).nullable().describe("Phone number; null when none was said."),
    area: z.string().max(60).nullable().describe("Area or market; null when none was said."),
    credit_limit: maybeMoney("The most this customer may owe; null when none was said. Null is no limit, 0 is no credit at all."),
    opening_balance: maybeMoney("What the customer owed before the app was used; null when none was said."),
  },
  roles: SELLERS, sections: ["customers"], step: 3,
  example: { say: "add customer Example Store, limit 50 thousand", input: { person_id: null, name: "Example Store", phone: null, area: null, credit_limit: 50000, opening_balance: null } },
  busy: "Preparing the customer",
  card: "customer",
  toInput: (input, run) => ({ ...input, date: run.today }),
});

export const prepareCustomerPayment = defineTool({
  name: "prepare_customer_payment", does: "prepare", agents: ["sales"], short: "record money received from a customer",
  description:
    `Prepares a card for money that a customer paid on the balance. ${NOTHING_SAVED}` +
    "Use it when money comes in without new goods. " +
    "Do not use it for the money paid at a sale; that is the field paid of prepare_sale. " +
    "Call find_person first. " +
    "It returns the balance before and after.",
  input: {
    person_id: personId,
    amount: z.number().positive().max(999_999_999).describe("How much was received."),
    method: method.describe("How it was paid. Ask when it was not said."),
    date: Day.describe("The day the money came; today unless another day was said."),
    note,
  },
  roles: BOOKS, sections: ["customers"], step: 3,
  example: { say: "Example Store gave 5000 cash", input: { person_id: C, amount: 5000, method: "cash", date: "2026-01-15", note: null } },
  busy: "Preparing the payment",
  card: "customer_payment",
});

export const makeBillPdf = defineTool({
  name: "make_bill_pdf", does: "read", agents: ["sales"], short: "make the PDF bill of a sale",
  description:
    "Makes the PDF bill of a saved sale, ready to print or send. " +
    "Use it when the person asks for the bill or a receipt. " +
    "Do not use it before the sale is saved; a card that waits for Allow has no bill. " +
    "The number of the sale has to be known. " +
    "It returns the file, which the app shows for download.",
  input: { sale_no: saleNo },
  show: ["none"], roles: ALL, sections: ["sales"], step: 3,
  example: { say: "give me the bill for 1042", input: { sale_no: 1042 } },
  busy: "Making the bill",
  async run({ sale_no }, run) {
    const sale = await openSale(run, sale_no);
    if (sale === null) return problem("not_found", "There is no sale with this number.", "Ask for the number on the bill, or look for it with list_sales.");
    const title = `${sale.kind === "return" ? "Return" : "Bill"} ${sale.no}`;
    return {
      data: { file: `${title}, PDF`, shown: "The app shows the file with a Download button.", sale_no: sale.no, total: sale.total, still_open: sale.open, customer: sale.person?.name ?? null },
      view: { type: "bill", title, note: `${shortDay(sale.day)}, ${sale.person?.name ?? "without a name"}`, no: sale.no },
    };
  },
});

export const listOrders = defineTool({
  name: "list_orders", does: "read", agents: ["sales"], short: "list orders by delivery state",
  description:
    "Lists orders with their delivery day and state. " +
    "Use it for 'what has to be delivered'. " +
    "Do not use it for sales; an order becomes a sale only when it is delivered. " +
    "Call find_person first when a customer is named. " +
    "It returns rows, total_count and complete.",
  input: {
    state: z.enum(["open", "delivered", "cancelled", "all"]).describe("open = still to be delivered."),
    person_id: Id.nullable().describe("The customer from find_person; null for all customers."),
    ...page,
  },
  show: ["none", "table"], roles: SELLERS, sections: ["orders"], step: 6,
  example: { say: "which orders are open?", input: { state: "open", person_id: null, limit: 50, offset: 0 } },
  busy: "Reading the orders",
});

export const prepareOrder = defineTool({
  name: "prepare_order", does: "prepare", agents: ["sales"], short: "take an order that is delivered later",
  description:
    `Prepares a card for an order that is delivered later. Stock and balance do not change yet. ${NOTHING_SAVED}` +
    "Use it when a customer wants goods on another day. " +
    "Do not use it when the goods leave now (prepare_sale). " +
    "Call find_person and find_product first. " +
    "It returns the total and warns when the stock would not be enough.",
  input: {
    person_id: personId, items: saleItems,
    deliver_on: Day.nullable().describe("The day it is wanted; null when none was said."),
    note,
  },
  roles: SELLERS, sections: ["orders"], step: 6,
  example: {
    say: "Example Store wants 2 cartons of blue mugs on Friday",
    input: { person_id: C, items: [{ product_id: P, qty: 2, unit: "carton", price: null, discount: null }], deliver_on: "2026-01-16", note: null },
  },
  busy: "Preparing the order",
});

export const prepareOrderStatus = defineTool({
  name: "prepare_order_status", does: "prepare", agents: ["sales"], short: "mark an order as delivered or cancelled",
  description:
    `Prepares a card that closes one order. Delivered makes the sale and takes the stock. ${NOTHING_SAVED}` +
    "Use it when the goods were handed over, or the customer does not want them any more. " +
    "Do not make a second sale for a delivered order. " +
    "Call list_orders first when the number is not known. " +
    "It returns the sale that will be made and the balance after it.",
  input: {
    order_no: orderNo,
    status: z.enum(["delivered", "cancelled"]).describe("What happened to the order."),
    paid: maybeMoney("Money received at the delivery; null for a cancelled order, 0 when nothing was paid."),
    method: method.nullable().describe("How it was paid; null when nothing was paid."),
  },
  roles: HEADS, sections: ["orders"], step: 6,
  example: { say: "order 77 is delivered, 3000 cash received", input: { order_no: 77, status: "delivered", paid: 3000, method: "cash" } },
  busy: "Preparing the order",
});

export const prepareQuotation = defineTool({
  name: "prepare_quotation", does: "prepare", agents: ["sales"], short: "make a price offer",
  description:
    `Prepares a card for a price offer. It does not touch stock or balance. ${NOTHING_SAVED}` +
    "Use it when a customer asks what something would cost and wants it in writing. " +
    "Do not use it for one price in the chat; find_product answers that. " +
    "Call find_product first, and find_person when a customer is named. " +
    "It returns the total of the offer.",
  input: {
    person_id: Id.nullable().describe("The customer from find_person; null for an offer without a name."),
    items: saleItems,
    valid_until: Day.nullable().describe("The last day of the offer; null when none was said."),
  },
  roles: SELLERS, sections: ["quotations"], step: 6,
  example: {
    say: "make an offer for 100 blue mugs",
    input: { person_id: null, items: [{ product_id: P, qty: 100, unit: "piece", price: null, discount: null }], valid_until: null },
  },
  busy: "Preparing the offer",
});

export const getRateList = defineTool({
  name: "get_rate_list", does: "read", agents: ["sales"], short: "show the special prices of a customer or a group",
  description:
    "Shows the special prices of one customer or one named price list. " +
    "Use it for 'what is his rate'. " +
    "Do not use it for the normal prices (find_product). " +
    "Call find_person first when a customer is named; otherwise give the name of the list. " +
    "It returns the products with their special price beside the normal one.",
  input: {
    person_id: Id.nullable().describe("The customer from find_person; null when the list is named instead."),
    name: z.string().max(60).nullable().describe("The name of the price list; null when a customer is given."),
  },
  show: ["none", "table"], roles: SELLERS, sections: ["quotations"], step: 6,
  example: { say: "what are the rates of Example Store?", input: { person_id: C, name: null } },
  busy: "Reading the price list",
});

export const prepareRateList = defineTool({
  name: "prepare_rate_list", does: "prepare", agents: ["sales"], short: "set special prices for customers",
  description:
    `Prepares a card with special prices for one customer or a group. ${NOTHING_SAVED}` +
    "Use it when somebody always gets another price. " +
    "Do not use it for a price of one sale (the field price of prepare_sale) or for the normal price (the stock specialist). " +
    "Call find_person and find_product first. " +
    "It returns the special prices beside the normal ones and warns when one is below the buy price.",
  input: {
    name: z.string().min(1).max(60).describe("Name of the list; the customer's name when it is for one."),
    person_ids: z.array(personId).min(1).max(200).describe("Everybody who gets these prices."),
    items: z.array(z.object({ product_id: productId, price: money("The special price per base unit.") })).min(1).max(200).describe("One entry per product."),
  },
  roles: HEADS, sections: ["quotations"], step: 6,
  example: { say: "Example Store always gets the blue mug for 390", input: { name: "Example Store", person_ids: [C], items: [{ product_id: P, price: 390 }] } },
  busy: "Preparing the price list",
});
