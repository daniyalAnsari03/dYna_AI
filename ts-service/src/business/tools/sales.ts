import { inFull, sameBones } from "../rules/shortWords.js";
import { goodsIn, goodsBefore } from "../orderTalk.js";
import type { Sale } from "../store.js";
import { z } from "zod";
import { Day, Id, Qty } from "../inputs.js";
import { problem, type Problem } from "../problems.js";
import { defineTool, type Run } from "../registry.js";
import { isDay, shortDay } from "../rules/dates.js";
import { money as moneyText } from "../rules/money.js";
import { soldGoodsTable, LEDGER_WORDS, ledgerTable, ledgerWord, ORDER_NAMES, orderTable, orderState, orderView, rateListTable, rateTable, saleTable, saleView } from "../views.js";
import { peopleTable } from "../views.js";
import type { Inputs } from "../inputs.js";
import { choiceOf, kindsIn, lookAgain, thaansSaid } from "../said.js";
import { orNull } from "../salesWork.js";
import { customerDetails, orderDetails, saleDetails } from "../details.js";
import { newPersonFields, NOTHING_SAVED, ALL, BOOKS, fromStock, HEADS, maybeMoney, method, methodOrCash, money, note, page, payment, per, personId, productId, qty, range, SELLERS, unit } from "./fields.js";
import { savedCount, savedRate } from "../rules/lineText.js";
import { givenForModel, givenTable, awayText } from "../givenWork.js";
import { eachSize, itemsBesideSets, SELL_SIZES, ALL_SIZES, soldSets, withSets } from "./goods.js";
import { daysOf, OFFERS, openOrder, openSale, ORDERS, saleForModel, sees, WRONG_DAYS } from "./reading.js";
import { personForModel, remember } from "./shared.js";
import { isProblem } from "../problems.js";
import { otherCustomer, ownersFor, whichOne } from "../whose.js";
import { orderHints, phoneHints } from "../hints.js";

/** Sales, customers, orders, quotations and price lists: steps 3 and 6. */

const P = "00000000-0000-4000-8000-000000000001";
const C = "00000000-0000-4000-8000-000000000006";
const saleNo = z.number().int().positive().describe("The number of the sale as it is printed on the bill.");
const orderNo = z.number().int().positive().describe("The number of the order.");
const share = z.number().min(1).max(99).nullable().describe("Only when a share of the bill was paid and no amount was said: 50 for half. The app works out the money. Otherwise null.");
const aboutFile = ({ person, day }: { person: { name: string } | null; day: string }) => [person?.name, shortDay(day)].filter(Boolean).join(" · ");
/** A day that the person may also not want at all. */
const wanted = z.enum(["day", "no_day", "not_said"]).describe("What was said about the day. day = a day was named; no_day = the person wants none; not_said = nothing was said about a day for this job.");

const fromQuotation = z.number().int().positive().nullable().describe("The quotation_no of list_orders, when the goods are the ones of a price offer that this customer accepted: 'quotation wala maal'. Its rate and prices then count and are not asked. Otherwise null.");
const saleItems = z.array(z.object({
  product_id: productId,
  qty,
  unit,
  price: maybeMoney("What the person said these goods cost, as it was said; null when nothing was said. The rate comes from the product: the app compares the two and refuses another one."),
  price_per: per("this price"),
  discount: maybeMoney("Discount on this line as an amount of money; null when none was said."),
  from_stock: fromStock,
})).min(1).max(100).describe("One entry per product that is sold.");
/** The thaan that was chosen stays only when the person said it. */
const chosen = <T extends { items: readonly { from_stock?: Parameters<typeof choiceOf>[1] }[] }>(input: T, run: Run) =>
  ({ ...input, items: input.items.map(({ from_stock, ...item }) => ({ ...item, stock: choiceOf(run, from_stock) })) as (Omit<T["items"][number], "from_stock"> & { stock: ReturnType<typeof choiceOf> })[] });
/** An order keeps no single thaans, so a length that was said for them stands in the note. */
async function later<K extends "order" | "quotation">(run: Run, kind: K, input: Inputs[K]) {
  if (!thaansSaid(run, input.items, input.note).lost || !run.mentions.once("thaan in the note")) return input;
  return problem("thaan_not_named", "The person spoke of thaan, but these lines hold only gaz. No card was made yet.",
    "When the goods are thaans of their own length, call the tool again with it in note, short and in English: '1 thaan of 20 gaz in each colour'. The gaz in the lines stay as they are. When whole thaans of the usual length were meant, use thaan as the unit. When neither fits, call it again exactly as before.");
}
/** Orders and offers take nothing from the stock, so no thaan is chosen for them. */
const laterItems = z.array(z.object({
  product_id: productId, qty, unit,
  price: maybeMoney("What the person said these goods cost, as it was said; null when nothing was said. The rate comes from the product: the app compares the two and refuses another one."),
  price_per: per("this price"),
  discount: maybeMoney("Discount on this line as an amount of money; null when none was said."),
})).min(1).max(100).describe("One entry per product.");
const returned = z.array(z.object({ product_id: productId, qty, unit })).min(1).max(100).describe("One entry per product that comes back.");

export const listCustomers = defineTool({
  name: "list_customers", does: "read", agents: ["sales", "front_desk"], short: "list all customers, or all who owe money, with phone and balance",
  description:
    "Lists the customers of the shop with phone, area and balance. " +
    "Use it for 'show my customers', 'how many customers do I have' and 'who owes me money'. " +
    "Do not use it for one customer by name (find_person). " +
    "Nothing has to be called first. " +
    "It returns every customer, also those who owe nothing, unless owing is true; total_count is how many there are and owed_all_together what they owe.",
  input: { owing: z.boolean().describe("true only when the person asks who owes money; false for 'my customers', also those with no balance."), ...page },
  show: ["none", "table"], roles: ALL, sections: ["customers"], step: 3,
  example: { say: "show my customers", input: { owing: false, limit: 50, offset: 0 } },
  busy: "Reading the customers",
  async run({ owing, limit, offset }, run, show) {
    const { total, owed, rows } = await run.shop.customers(null, owing, limit, offset);
    if (rows.length === 0) return { data: { rows: [], checked: owing ? "customers who owe money" : "all customers", total_count: total } };
    remember(run, rows.slice(0, 5).map((row) => ({ id: row.id, name: `${row.name} (customer)` })).reverse());
    return {
      data: { total_count: total, complete: offset + rows.length >= total, owed_all_together: owed, rows: rows.map(personForModel), ...run.hints.give(phoneHints(rows)) },
      ...(show === "table" ? { view: peopleTable(owing ? "Customers who owe" : "All customers", rows, total, run.mine.shop.currency) } : {}),
    };
  },
});

export const listSales = defineTool({
  name: "list_sales", does: "read", agents: ["sales"], short: "show sales: who sold what to whom, by date, customer, seller or payment state",
  description:
    "Lists sales and returns of a range of days: of everybody, of one customer, or of one person of the team who made them. " +
    "Use it for 'today's sales', 'what did Example Seller sell', 'who were the customers of Example Seller', 'which bills are unpaid', 'when does he pay the rest' and 'is there a note on it'. When no days were said, take from 2000-01-01. " +
    "A question about one seller or one customer gets only that one: fill seller or person_id, never list everybody and pick. " +
    "Do not use it for totals per product or month (the reports specialist) or for the balance of one customer (find_person has it, get_customer_ledger shows how it came about). " +
    "Call find_person first when a customer is named. " +
    "It returns rows with sold_by, note and due_on, total_count and complete; a cut list is not everything. With goods every row holds its products with colour, quantity and rate. For unpaid bills of everybody it also returns customers_who_owe (not to a salesman), with the whole balance of each.",
  input: {
    ...range,
    person_id: Id.nullable().describe("The customer from find_person; null for all customers."),
    seller: z.string().max(80).nullable().describe("Name of the person of the team who made the sales, as it was said; null for everybody. Also filled for a short follow-up about the same person."),
    goods: z.boolean().describe("true when the question is what was sold: the goods come with every row, and a table shows product, colour, quantity and rate."),
    state: z.enum(["all", "paid", "unpaid", "cancelled"]).describe("unpaid also holds bills that are paid in part."),
    ...page,
  },
  show: ["none", "table"], roles: ALL, sections: ["sales"], step: 3,
  example: { say: "today's sales", input: { from: "2026-01-15", to: "2026-01-15", person_id: null, seller: null, goods: false, state: "all", limit: 50, offset: 0 } },
  busy: "Reading the sales",
  async run({ from, to, person_id, seller, goods, state, limit, offset }, run, show) {
    if (!isDay(from) || !isDay(to) || from > to) return WRONG_DAYS;
    const name = seller?.trim() || null;
    const other = name === null ? await otherCustomer(run, person_id === null ? null : { id: person_id }, "this list") : null;
    if (other !== null) return other;
    // a balance can come from before the app, without any bill
    const [{ total, sum, open, rows, sellers }, owing] = await Promise.all([
      run.shop.sold({ from, to, person: person_id, seller: name, state, limit, offset }),
      state === "unpaid" && person_id === null && name === null && run.mine.me.role !== "salesman" ? run.shop.customers(null, true, 50, 0) : null,
    ]);
    const debts = owing === null ? {} : {
      customers_who_owe: owing.rows.map((row) => ({ name: row.name, balance_owed: row.balance })),
      customers_who_owe_count: owing.total, owed_by_all_customers: owing.owed,
    };
    const days = daysOf(from, to, rows.map((row) => row.day));
    if (name !== null && sellers.length === 0) {
      return { data: { rows: [], checked: `no person of the team is called ${JSON.stringify(name)}`, next: run.mine.me.role === "salesman" ? "This person sees only the own sales. Say so." : "Look with find_person whether it is a customer, otherwise ask who is meant." } };
    }
    const who = sellers.length === 0 ? {} : {
      seller: sellers.map((one) => ({ name: one.name, role: one.role, joined_on: one.joined_on, still_in_the_team: one.here })),
      how_these_sales_were_made: "this person saved them in the app with the own login",
    };
    const whose = run.mine.me.role === "salesman" ? "only the sales of this salesman" : name === null ? "all sales of the shop" : `only the sales of ${sellers.map((one) => one.name).join(" and ")}`;
    const noDay = rows.filter((row) => row.open > 0 && row.due_on === null).map((row) => row.no);
    if (rows.length === 0) return { data: { rows: [], checked: `${whose}, state ${state}, ${days}`, total_count: total, ...who, ...debts } };
    return {
      data: {
        checked: whose, ...who, total_count: total, complete: offset + rows.length >= total,
        sum_of_all_rows_less_returns_and_cancelled: sum, still_open_in_all_rows: open, ...debts,
        rows: rows.map((row) => ({
          sale_no: row.no, is: row.cancelled ? "cancelled" : row.kind, day: row.day, customer: row.person, total: row.total, still_open: row.open, due_on: row.due_on, sold_by: row.by, note: row.note,
          ...(goods ? { goods: row.items.map((item) => ({ product: item.name, quantity: savedCount(item), rate: savedRate(item, row.price_kind, run.mine.shop.currency).replace("\n", ", "), ...(item.set === undefined ? {} : { part_of_set: item.set.name }) })) } : {}),
        })),
        ...(noDay.length > 0 ? { no_day_agreed_for_sales: noDay, a_day_can_be_set_with: "prepare_due_date", suggestion: "When the question was when the money comes, add one line of its own after the answer: offer to write a day for it." } : {}),
      },
      ...(show === "table" ? { view: goods ? soldGoodsTable(sellers.length === 1 ? `Sold by ${sellers[0]!.name}` : "Goods sold", rows, total, run.mine.shop.currency, days) : saleTable(state === "unpaid" ? "Unpaid sales" : state === "cancelled" ? "Cancelled sales" : "Sales", rows, total, run.mine.shop.currency, days) } : {}),
    };
  },
});

export const getSale = defineTool({
  name: "get_sale", does: "read", agents: ["sales"], short: "open one sale with its lines and payments",
  description:
    "Opens one sale with every line, its payments and what is still open. " +
    "Use it before a return or a cancellation, when a person asks what was on a bill, and for 'how much profit was in this sale' and 'which stock went out'. " +
    "Do not use it to search (list_sales), or for the detail of an order or a purchase (find_record). " +
    "Nothing has to be called first when the number is known. " +
    "It returns no row when the sale does not exist or belongs to another salesman.",
  input: { sale_no: saleNo },
  show: ["none", "table"], roles: ALL, sections: ["sales"], step: 3,
  example: { say: "what was on bill 1042?", input: { sale_no: 1042 } },
  busy: "Opening the sale",
  async run({ sale_no }, run, show) {
    const sale = await openSale(run, sale_no);
    if (sale === null) return { data: { rows: [], checked: `sale number ${sale_no}` } };
    const other = await otherCustomer(run, sale.person, `sale ${sale_no}`);
    if (other !== null) return other;
    return { data: saleForModel(sale), ...(show === "table" ? { views: [saleView(sale, run.mine.shop.currency), saleDetails(sale, run.mine.shop.currency)] } : {}) };
  },
});

export const getCustomerLedger = defineTool({
  name: "get_customer_ledger", does: "read", agents: ["sales"], short: "show the ledger of a customer with the balance",
  description:
    "Shows the ledger of one customer: every sale, return and payment of the range, with the balance after each. " +
    "Use it for 'show the khata' and 'how did this balance come about'. " +
    "Do not use it for the balance alone, which find_person returns, or for everybody who owes money (list_customers with owing). " +
    "Call find_person first. " +
    "It returns the opening balance, the rows and the closing balance; use these and never add up yourself.",
  input: { person_id: personId, ...range },
  show: ["none", "table"], roles: BOOKS, sections: ["customers"], step: 3,
  example: { say: "show the khata of Example Store for this month", input: { person_id: C, from: "2026-01-01", to: "2026-01-31" } },
  busy: "Reading the ledger",
  async run({ person_id, from, to }, run, show) {
    if (!isDay(from) || !isDay(to) || from > to) return WRONG_DAYS;
    const ledger = await run.shop.ledger(person_id, from, to, 200);
    const other = await otherCustomer(run, ledger.person, "this money history");
    if (other !== null) return other;
    remember(run, [{ id: ledger.person.id, name: `${ledger.person.name} (customer)` }]);
    return {
      data: {
        customer: personForModel(ledger.person), balance_at_the_start: ledger.opening, balance_at_the_end: ledger.closing,
        total_count: ledger.total, complete: ledger.rows.length >= ledger.total,
        rows: ledger.rows.map((row) => ({ day: row.day, what: ledgerWord(LEDGER_WORDS, row, row.sale_no), sale_no: row.sale_no, amount: row.amount, balance_after: row.balance, note: row.note })),
      },
      ...(show === "table" ? { views: [customerDetails(ledger.person, run.mine.shop.currency), ledgerTable(ledger, run.mine.shop.currency, daysOf(from, to, ledger.rows.map((row) => row.day)))] } : {}),
    };
  },
});

const sellKind = z.enum(["retail", "wholesale", "not_said"]).describe("Which of the two saved rates counts. not_said when the person did not say it for this job; the app then tells you what to ask, and asks nothing when the goods have only one rate.");

const DELIVERY = /(?<!\p{L})(?:del[ie]?v\p{L}*|de diya|maal de do|handed over|sent the goods)(?!\p{L})|ڈیلیور|پہنچا/iu;
const SEPARATE = /(?<!\p{L})(?:separate|another|alag|alg|new sale|nayi|nai|doosri|dusri|dosri)(?!\p{L})|الگ/iu;
const LINK = /(?<!\p{L})(?:link|attach|connect|jo[dr]\p{L}*|milao|mila do)(?!\p{L})|جوڑ/iu;
const CANCEL = /cancel|kans[ei]l|mansoo?[kh]|khatam|nahi chah|nhi chah|does not want|منسوخ|کینسل/iu;

/** A delivery is written on its order. A sale beside it is looked at once more; the records stop the same goods twice. */
async function orderFirst(run: Run, person: string | null, separate: boolean): Promise<Problem | null> {
  if (person === null || separate || !run.mine.shop.sections.includes("orders") || run.mine.me.role === "salesman" || !run.work.some((text) => DELIVERY.test(text))) return null;
  const { total, rows } = await run.shop.orders({ kind: "order", state: "open", person, today: run.today, limit: 5, offset: 0 });
  return total === 0 ? null : lookAgain(run, `order first ${person}`, problem("use_order", `They speak of a delivery, and this customer has an open order: ${rows.map((row) => row.no).join(", ")}. No card was made.`,
    "Use prepare_order_status for the order that went out, also at another rate. Never cancel it to make a sale."));
}

export const prepareSale = defineTool({
  name: "prepare_sale", does: "prepare", agents: ["sales"], short: "make a sale, for cash or on credit",
  description:
    `Prepares the card of a new sale. ${NOTHING_SAVED}` +
    "Use it when goods leave the shop now, also when they were in a price offer that the customer accepted. " +
    "Do not use it when only a price for later is said and nothing left the shop (the stock specialist sets it), for an order that is delivered later (prepare_order) or for a price offer (prepare_quotation). " +
    "Call find_product for every product first, and find_person when a customer is named. " +
    "Without a name and fully paid, person_id is null; on credit a customer is needed. A customer who is not in the shop yet goes on this same card with new_name. " +
    "Goods that came at two purchase rates or lie in different thaans need the choice of the person in from_stock; the app asks for it. " +
    "It returns the total, the balance of the customer after it, warnings about stock and credit limit, and needs_an_ok when the owner or a manager has to allow it: a low price, or credit above the limit of the customer when a salesman sells.",
  input: {
    person_id: Id.nullable().describe("The customer from find_person; null for a new one, and for a fully paid sale without a name."), ...newPersonFields("customer"),
    separate_sale: z.boolean().nullable().describe("true only when the person said that this is a new sale beside their open order with the same goods; otherwise null."),
    from_quotation: fromQuotation, price_kind: sellKind,
    items: saleItems,
    bill_discount: maybeMoney("Discount on the whole bill as an amount of money; null when none was said."),
    payment, paid: maybeMoney("Only with payment part: the money received now. Otherwise null."),
    paid_percent: share,
    method: method.exclude(["not_said"]).nullable().describe("How the money came; null when nothing was paid, cash when only 'paid' was said."),
    due_on: Day.nullable().describe("The day the customer promised to pay; null when none was said."),
    date: Day.describe("Day of the sale; today unless the person said another day."),
    note,
  },
  roles: SELLERS, sections: ["sales"], step: 3,
  example: {
    say: "sold 5 blue mugs to Example Store wholesale, 1000 received, rest on credit",
    words: { customer: "Example Store", goods: "5 blue mugs", price_kind: "wholesale", payment: "1000 received, rest on credit" },
    input: {
      person_id: C, new_name: null, new_phone: null, separate_sale: null, from_quotation: null, price_kind: "wholesale", items: [{ product_id: P, qty: 5, unit: "piece", price: null, price_per: null, discount: null, from_stock: null }],
      bill_discount: null, payment: "part", paid: 1000, paid_percent: null, method: "cash", due_on: null, date: "2026-01-15", note: null,
    },
  },
  busy: "Making the card",
  card: "sale",
  toInput: async ({ separate_sale, ...input }, run) => {
    const separate = separate_sale === true;
    const stop = goodsBefore(run, input) ?? await orderFirst(run, input.person_id, separate) ?? (separate && !run.job.some((text) => SEPARATE.test(text)) && !/[?؟]/.test(run.asked)
      ? lookAgain(run, "separate sale", problem("check_order", "Nobody said that this is a separate sale. No card was made.", "Send null in separate_sale; the app then compares it with the open orders.")) : null);
    return stop ?? { ...withSets(chosen(input, run)), separate };
  },
  sizes: {
    text: SELL_SIZES, input: { items: itemsBesideSets("is sold", true), sets: soldSets },
    example: {
      say: "1 set of the black example suit sold, retail, paid", words: { goods: "black example suit", price_kind: "retail", payment: "paid" },
      input: {
        person_id: null, new_name: null, new_phone: null, separate_sale: null, from_quotation: null, price_kind: "retail", items: [], sets: [{ set_id: "00000000-0000-4000-8000-000000000008", colour: "Black", qty: 1, price: null }],
        bill_discount: null, payment: "in_full", paid: null, paid_percent: null, method: "cash", due_on: null, date: "2026-01-15", note: null,
      },
    },
  },
});

export const prepareSaleReturn = defineTool({
  name: "prepare_sale_return", does: "prepare", agents: ["sales"], short: "take goods back from a customer",
  description:
    `Prepares a card for goods that a customer brings back. ${NOTHING_SAVED}` +
    "Use it for all or a part of the goods of one sale. " +
    "Do not use it when the whole bill was written wrong; that is prepare_sale_cancel. " +
    "Call get_sale first, because only goods of that sale can come back; when no number was said, find the bill with list_sales. " +
    "It returns the money or credit the customer gets back and the stock after it.",
  input: {
    sale_no: saleNo, items: returned,
    refund: z.enum(["cash", "bank", "credit", "not_said"]).describe("How the customer gets the value back: money in cash or by bank, or credit, which takes it off the balance. not_said when the person did not say it."),
    note,
  },
  roles: HEADS, sections: ["sales"], step: 3,
  example: { say: "2 mugs of bill 1042 came back, give cash", words: { refund: "give cash" }, input: { sale_no: 1042, items: [{ product_id: P, qty: 2, unit: "piece" }], refund: "cash", note: null } },
  busy: "Making the card",
  card: "sale_return",
  toInput: (input, run) => ({ ...input, date: run.today }),
});

export const prepareExchange = defineTool({
  name: "prepare_exchange", does: "prepare", agents: ["sales"], short: "exchange goods: some come back, others go out",
  description:
    `Prepares ONE card for an exchange: goods of an old bill come back and other goods go out. ${NOTHING_SAVED}` +
    "Use it whenever a customer brings something back and takes something else instead, such as another size or colour. " +
    "Do not use it when nothing goes out (prepare_sale_return), and never write an exchange as a return and a sale on two cards. " +
    "Call get_sale for the goods that come back (list_sales finds the bill when no number was said) and find_product for those that go out. " +
    "The app works out the difference. It returns the value of both sides and who pays how much.",
  input: {
    sale_no: saleNo, back: returned,
    out: itemsBesideSets("goes out", true), sets: soldSets,
    settle: z.enum(["money", "credit", "not_said"]).describe("How the difference between both sides is settled: money = paid or given back now; credit = it goes on the balance of the customer. not_said when the person did not say it; the app knows whether there is something to ask."),
    method: methodOrCash,
    note,
  },
  roles: HEADS, sections: ["variants"], step: 3,
  example: {
    say: "the blue M of bill 1042 came back, give a black XL",
    input: {
      sale_no: 1042, back: [{ product_id: P, qty: 1, unit: "piece" }],
      out: [{ product_id: "00000000-0000-4000-8000-000000000002", qty: 1, unit: "piece", price: null, price_per: null, discount: null, from_stock: null }], sets: null,
      settle: "money", method: "cash", note: null,
    },
  },
  busy: "Making the card",
  card: "exchange",
  toInput: (input, run) => ({ ...withSets(input), out: input.out.map(({ from_stock, ...item }) => ({ ...item, stock: choiceOf(run, from_stock) })), date: run.today }),
});

export const prepareSaleCancel = defineTool({
  name: "prepare_sale_cancel", does: "prepare", agents: ["sales"], short: "cancel a wrong sale",
  description:
    `Prepares a card that cancels one sale that was written wrong. The sale stays in the record; stock and credit go back. ${NOTHING_SAVED}` +
    "Use it for a mistake in the bill. " +
    "Do not use it when the customer brings goods back (prepare_sale_return). " +
    "Call get_sale first and be sure that it is the right bill; when no number was said, find it with list_sales. " +
    "It returns what goes back into stock and what happens to the balance.",
  input: { sale_no: saleNo, reason: z.string().min(1).max(200).describe("Why, copied from the person's message without changing it. Ask when it was not said.") },
  roles: HEADS, sections: ["sales"], step: 3,
  example: { say: "cancel bill 1042, wrong customer", words: { reason: "wrong customer" }, input: { sale_no: 1042, reason: "wrong customer" } },
  busy: "Making the card",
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
    "For a change send null for everything that stays; a limit goes away only with remove_credit_limit. A name is enough for a new customer. A salesman can add one too; a limit or old balance that was said is then left out, and the card says so. " +
    "It returns the details before and after.",
  input: {
    person_id: Id.nullable().describe("null for a new customer; for a change the person_id from find_person."),
    name: z.string().min(1).max(80).describe("Name of the person or shop as it was said."),
    phone: z.string().max(30).nullable().describe("Phone number; null when none was said."),
    area: z.string().max(60).nullable().describe("Area or market; null when none was said."),
    credit_limit: maybeMoney("The most this customer may owe; 0 means no credit at all. null when no limit was said: a new customer then has none, for a change it stays as it is."),
    remove_credit_limit: z.boolean().describe("true only when the person wants no limit any more for a customer who has one; otherwise false."),
    opening_balance: maybeMoney("What a new customer owed before the app was used; null when none was said, and always null for a change."),
  },
  roles: SELLERS, sections: ["customers"], step: 3,
  example: { say: "add customer Example Store, limit 50 thousand", input: { person_id: null, name: "Example Store", phone: null, area: null, credit_limit: 50000, remove_credit_limit: false, opening_balance: null } },
  busy: "Making the card",
  card: "customer",
  // the database refuses it too; said here, no card promises what cannot be saved
  toInput: ({ remove_credit_limit, ...input }, run) => {
    const whole = { ...input, no_limit: remove_credit_limit, date: run.today };
    if (run.mine.me.role !== "salesman") return whole;
    if (input.person_id !== null) return problem("not_allowed", "A salesman cannot change a customer or the credit limit.", "Say that the owner or a manager can do it.");
    if (input.credit_limit === null && input.opening_balance === null) return whole;
    return { ...whole, credit_limit: null, opening_balance: null, left_out: { limit: input.credit_limit, opening: input.opening_balance } };
  },
});

export const prepareCustomerPayment = defineTool({
  name: "prepare_customer_payment", does: "prepare", agents: ["sales"], short: "record money received from a customer",
  description:
    `Prepares a card for money that a customer paid on the balance. ${NOTHING_SAVED}` +
    "Use it when money comes in without new goods: the customer gave it to the shop. " +
    "Do not use it for the money paid at a sale (the field paid of prepare_sale) or for money the shop gave to a supplier (the purchase specialist). " +
    "Call find_person first. " +
    "It returns the balance before and after.",
  input: {
    person_id: personId,
    amount: z.number().positive().max(999_999_999).describe("How much was received."),
    method,
    date: Day.describe("The day the money came; today unless another day was said."),
    note,
  },
  roles: BOOKS, sections: ["customers"], step: 3,
  example: { say: "Example Store gave 5000 cash", words: { customer: "Example Store", amount: "5000", method: "cash" }, input: { person_id: C, amount: 5000, method: "cash", date: "2026-01-15", note: null } },
  busy: "Making the card",
  card: "customer_payment",
});

export const prepareDueDate = defineTool({
  name: "prepare_due_date", does: "prepare", agents: ["sales"], short: "write, change or take away the day on which the rest of a sale is paid",
  description:
    `Prepares a card with the day on which a customer pays the rest of a saved sale. ${NOTHING_SAVED}` +
    "Use it for 'he pays on Friday', 'give him ten days more' and 'take the date off'. " +
    "Do not use it when money came in (prepare_customer_payment) or for the day of a new sale (due_on of prepare_sale). " +
    "Call list_sales with unpaid first to get the number of the sale. " +
    "It returns the open amount and the day.",
  input: {
    sale_no: saleNo, wanted,
    due_on: Day.nullable().describe("With wanted day: the day of the payment as YYYY-MM-DD. Otherwise null."),
  },
  roles: BOOKS, sections: ["sales"], step: 7,
  example: { say: "Example Store pays bill 1042 on Friday", words: { day: "on Friday" }, input: { sale_no: 1042, wanted: "day", due_on: "2026-01-16" } },
  busy: "Making the card",
  card: "sale_due",
  toInput: (input, run) => ({ ...input, date: run.today }),
});

export const preparePaymentCancel = defineTool({
  name: "prepare_payment_cancel", does: "prepare", agents: ["sales", "purchase"], short: "cancel a wrong payment of a customer or to a supplier",
  description:
    `Prepares a card that cancels one payment that was written wrong. It stays in the record, and the balance is as before. ${NOTHING_SAVED}` +
    "Use it for money that a customer gave on the balance, or that was paid to a supplier on the balance, and that was a mistake. " +
    "For a wrong amount make this card and then the card of the right payment. Do not use it for money that came together with a sale or a purchase: there the whole bill is cancelled. " +
    "Call find_person first. " +
    "It returns the balance before and after, or the payments to choose from.",
  input: {
    person_id: Id.describe("The customer or supplier from find_person."),
    amount: z.number().positive().max(999_999_999).nullable().describe("The amount of the wrong payment as it was saved; null when it was not said."),
    day: Day.nullable().describe("The day of the wrong payment; null when it was not said."),
    reason: z.string().min(1).max(200).describe("Why, in the person's words."),
  },
  roles: HEADS, sections: ["customers", "suppliers"], step: 7,
  example: { say: "the 5000 of Example Store was a mistake", words: { person: "Example Store", reason: "was a mistake" }, input: { person_id: C, amount: 5000, day: null, reason: "a mistake" } },
  busy: "Making the card",
  card: "payment_cancel",
  toInput: (input, run) => ({ ...input, date: run.today }),
});

export const preparePersonArchive = defineTool({
  name: "prepare_person_remove", does: "prepare", agents: ["sales", "purchase"], short: "take a customer or supplier off the list",
  description:
    `Prepares a card that takes a customer or a supplier off the list. Old bills and the money history stay. ${NOTHING_SAVED}` +
    "Use it for 'delete this customer' and 'remove this supplier'. " +
    "Do not use it for staff (prepare_staff_member with a last day) or for people with a login (prepare_team_member). " +
    "Call find_person first. " +
    "It refuses while money, an order or goods to show are open, and says which.",
  input: { person_id: Id.describe("The customer or supplier from find_person.") },
  roles: HEADS, sections: ["customers", "suppliers"], step: 7,
  example: { say: "delete the customer Example Store", words: { person: "Example Store" }, input: { person_id: C } },
  busy: "Making the card",
  card: "person_archive",
  toInput: (input, run) => ({ ...input, date: run.today }),
});

/** The other new bills of the same customer, so that "the one before it" is found at once. */
async function otherBills(run: Run, sale: Sale): Promise<object> {
  if (sale.person === null) return {};
  const { rows } = await run.shop.sold({ from: "2000-01-01", to: run.today, person: sale.person.id, seller: null, state: "all", limit: 6, offset: 0 });
  const others = rows.filter((row) => !row.cancelled && row.kind === "sale" && row.no !== sale.no).slice(0, 4);
  return others.length === 0 ? {} : { other_bills_of_this_customer: others.map((row) => ({ number: row.no, day: row.day, total: row.total, goods: row.items.map((item) => item.name).join(", ") })), when_another_was_meant: "Call the tool again with its number." };
}

export const makeBillPdf = defineTool({
  name: "make_bill_pdf", does: "read", agents: ["sales", "front_desk"], short: "make the PDF of a bill, an order or a quotation",
  description:
    "Makes the PDF of a saved sale, order or quotation, ready to print or send. " +
    "Use it when the person asks for the bill, a receipt, or the paper of an order or a price offer. " +
    "Do not use it before the record is saved; a card that waits for Allow has no paper. " +
    "Call it at once for 'give the bill', without looking anything up: put the customer that is named, or that the talk is about, into customer, and send null for a number that was not said. It then takes the newest bill of that customer, never the bill of anybody else. " +
    "It returns the file, which the app shows for download.",
  input: {
    paper: z.enum(["bill", "order", "quotation"]).describe("bill for a sale or a return; order for goods that are delivered later; quotation for a price offer."),
    number: z.number().int().positive().nullable().describe("The number of that sale, order or quotation; each kind has its own numbers. null when no number was said: then the newest one is taken, of the customer when one is given."),
    customer: z.string().min(1).max(100).nullable().describe("The customer whose paper it is, by name in Latin letters or by phone number: 'Usman' for 'Usman ka bill', and also for a follow-up such as 'uska bill'. null only when no customer is meant."),
  },
  show: ["none"], roles: ALL, sections: ["sales"], step: 3,
  example: { say: "give me the bill for 1042", input: { paper: "bill", number: 1042, customer: null } },
  busy: "Making the bill",
  async run({ paper, number: said, customer }, run) {
    const maySee = paper === "bill" || sees(run.mine, ...(paper === "order" ? ORDERS : OFFERS));
    // whose paper it is comes from the words of the person, not only from the model
    const owners = maySee ? await ownersFor(run, customer) : null;
    if (isProblem(owners)) return owners;
    // a number that was said is about that paper; only a customer of this message can speak against it
    const people = owners === null || (said !== null && owners.from === "chat") ? null : owners.people;
    const notTheirs = (person: { id: string; name: string } | null) => (people === null || people.some((one) => one.id === person?.id) || !run.mentions.once(`${paper} ${String(said)}`) ? null
      : problem("other_customer", `This ${paper} belongs to ${person?.name ?? "nobody by name"}, not to ${people[0]!.name}, so nothing was made.`, `Call the tool again with number null for the newest ${paper} of ${people[0]!.name}, or ask which number is meant. Only when the person really asked for number ${String(said)}, call it again exactly as before.`));
    // "us se pehla, pvc pipe wala": the newest bill with these goods
    const goods = paper === "bill" && said === null ? (await goodsIn(run, [run.said])).map((row) => (row.style ?? row.name).toLowerCase()) : [];
    const withGoods = async (person: string | null): Promise<number | undefined> => (goods.length === 0 ? undefined
      : (await run.shop.sold({ from: "2000-01-01", to: run.today, person, seller: null, state: "all", limit: 50, offset: 0 })).rows.find((row) => !row.cancelled && row.kind === "sale" && row.items.some((item) => goods.some((name) => item.name.toLowerCase().includes(name))))?.no);
    const newest = async (person: string | null): Promise<number | undefined> => await withGoods(person) ?? (paper === "bill"
      ? (await run.shop.sales({ from: "2000-01-01", to: run.today, person, state: "all", limit: 50, offset: 0 })).rows.find((row) => !row.cancelled && row.kind === "sale")?.no
      : (await run.shop.orders({ kind: paper, state: "all", person, today: run.today, limit: 50, offset: 0 })).rows.map((row) => row.no).sort((a, b) => b - a)[0]);
    let number: number | undefined;
    if (said !== null) number = said;
    else if (!maySee) number = 0;
    else if (people === null) number = (paper === "bill" && goods.length === 0 ? run.sold : null) ?? await newest(null);
    else {
      const papers = (await Promise.all(people.map(async (one) => ({ one, no: await newest(one.id) })))).filter((row) => row.no !== undefined);
      if (papers.length > 1) return whichOne(papers.map((row) => row.one));
      if (papers.length === 0) return problem("not_found", `${people[0]!.name} has no ${paper} yet.`, `Say exactly that. Do not give the ${paper} of anybody else.`);
      number = papers[0]!.no;
    }
    if (number === undefined) return problem("not_found", `Nothing is saved yet, so there is no ${paper}.`, "Say so. A card that waits for Allow has no paper yet.");
    if (paper !== "bill") {
      if (!sees(run.mine, ...(paper === "order" ? ORDERS : OFFERS))) return problem("not_allowed", `This role may not see ${paper}s, or the shop does not use them.`, "Say so plainly.");
      const order = await openOrder(run, paper, number);
      if (order === null) return problem("not_found", `There is no ${paper} with this number.`, "Ask for the number, or look for it with list_orders.");
      const stop = notTheirs(order.person);
      if (stop !== null) return stop;
      const title = `${ORDER_NAMES[paper]} ${order.no}`;
      return {
        data: { file: `${title}, PDF`, shown: "The app shows the file with a Download button.", total: order.total, customer: order.person?.name ?? null },
        view: { type: "bill", title, note: aboutFile(order), no: order.no, paper, total: moneyText(order.total, run.mine.shop.currency) },
      };
    }
    const sale = await openSale(run, number);
    if (sale === null) return problem("not_found", "There is no sale with this number.", "Ask for the number on the bill, or look for it with list_sales.");
    const stop = notTheirs(sale.person);
    if (stop !== null) return stop;
    const title = `${sale.kind === "return" ? "Return" : "Bill"} ${sale.no}`;
    return {
      data: { file: `${title}, PDF`, shown: "The app shows the file with a Download button.", sale_no: sale.no, total: sale.total, still_open: sale.open, customer: sale.person?.name ?? null, goods_on_it: sale.items.map((item) => item.name), ...await otherBills(run, sale) },
      view: {
        type: "bill", title, note: aboutFile(sale), no: sale.no, total: moneyText(sale.total, run.mine.shop.currency),
        ...(sale.cancelled ? { state: "cancelled" as const } : sale.kind === "return" ? {} : sale.open > 0 ? { due: moneyText(sale.open, run.mine.shop.currency) } : { state: "paid" as const }),
      },
    };
  },
});

const givenId = Id.describe("The given_id of an answer of list_given_goods in this chat. Never invent one.");
const givenQty = Qty.nullable().describe("How many, when the person said a number; null for all of it that is still there.");
const givenUnit = z.string().min(1).max(30).nullable().describe("The unit that was said, for example thaan or gaz; null when qty is null or no unit was said, then it is the unit in which the goods were given.");

export const listGivenGoods = defineTool({
  name: "list_given_goods", does: "read", agents: ["sales", "front_desk", "stock"], short: "show which goods other shops have to show, and what became of them",
  description:
    "Lists goods of this shop that another shop took to show to a customer: which shop has what, how much, since which day. " +
    "Use it for 'who has my goods?', 'what is with Example Store?', 'did the thaan come back?', and always before prepare_given_sold and prepare_given_back, which need its given_id. " +
    "Do not use it for goods in the own godown (lies_in of find_product has them), for orders, or for goods that were sold on credit. " +
    "Call find_person first when a shop is named and find_product when a product is named; for everything leave both null. " +
    "It returns rows with given_id, the shop, the product and still_with_them, the longest away first, total_count, complete, and with_other_shops_now as the sum of all of them.",
  input: {
    state: z.enum(["open", "done", "all"]).describe("open = still with the other shop, take this for nearly every question; done = everything of it was sold or came back; all = both."),
    person_id: Id.nullable().describe("The shop from find_person; null for all shops."),
    product_id: Id.nullable().describe("The product_id from find_product, or its style_id for all sizes and colours; null for all products."),
    ...page,
  },
  show: ["none", "table"], roles: HEADS, sections: ["sales"], step: 7,
  example: { say: "which shops have my goods?", input: { state: "open", person_id: null, product_id: null, limit: 50, offset: 0 } },
  busy: "Looking who has the goods",
  async run({ state, person_id, product_id, limit, offset }, run, show) {
    const { rows, total, shops, away } = await run.shop.given({ state, person: person_id, product: product_id, limit, offset });
    const checked = `goods given to ${person_id === null ? "all shops" : "this shop"}${product_id === null ? "" : ", only this product"}, ${state === "open" ? "still with them" : state === "done" ? "finished" : "all"}`;
    if (rows.length === 0) return { data: { rows: [], checked, total_count: total } };
    remember(run, rows.slice(0, 5).map((row) => ({ id: row.person_id, name: `${row.person} (customer)` })).reverse());
    const sum = `${awayText(away)}${shops > 1 ? ` with ${shops} shops` : ""}`;
    return {
      data: { checked, total_count: total, complete: offset + rows.length >= total, ...(state === "done" ? {} : { with_other_shops_now: sum }), rows: rows.map(givenForModel) },
      ...(show === "table" ? { view: givenTable(state === "done" ? "Finished: goods given to show" : "Goods given to show", rows, total, away.length === 0 ? null : `With other shops now: ${sum}`) } : {}),
    };
  },
});

export const prepareGoodsGiven = defineTool({
  name: "prepare_goods_given", does: "prepare", agents: ["sales"], short: "give goods to another shop to show, without selling them",
  description:
    `Prepares a card for goods that another shop takes to show to a customer: sold there it pays, otherwise they come back. ${NOTHING_SAVED}` +
    "Use it when goods go out only to be shown or on trial and nobody owes anything yet: 'dikhane ke liye le gaya', 'bik gaya to paise, warna wapas'. " +
    "Do not use it when the goods are sold, also on credit (prepare_sale), for goods that are wanted later (prepare_order) or for a move to the own godown (the stock specialist). " +
    "Call find_product for every product and find_person for the shop first. Without a match send its name in new_name: the same card adds it as a customer. " +
    "Stock and balance do not change; the goods cannot be sold to anybody else while they are away. It returns what is still free here after it, and warnings.",
  input: {
    person_id: Id.nullable().describe("The shop from find_person; null when find_person did not find it."),
    new_name: z.string().min(1).max(80).nullable().describe("Only when person_id is null: the name of the shop or person as it was said. Ask when no name was said. Otherwise null."),
    items: z.array(z.object({ product_id: productId, qty, unit, from_stock: fromStock })).min(1).max(50).describe("One entry per product, and per colour and size, that goes out."),
    date: Day.describe("The day the goods went; today unless the person said another day."),
    note: z.string().max(300).nullable().describe("Everything else the person said about these goods, short and in their words: who took them, for which customer, until when, which price was agreed. The other shop is in the list with it. null when nothing more was said."),
  },
  roles: HEADS, sections: ["sales"], step: 7,
  example: { say: "Example Store took 1 carton of blue mugs to show", words: { customer: "Example Store", goods: "blue mugs" }, input: { person_id: C, new_name: null, items: [{ product_id: P, qty: 1, unit: "carton", from_stock: null }], date: "2026-01-15", note: null } },
  busy: "Making the card",
  card: "given_out",
  toInput: chosen,
  sizes: {
    text: "Every size and colour is an entry of its own with its own product_id from sizes_and_colours; ask for the colour when it was not said. Cloth can go by thaan or by gaz, as it was said.",
    example: { say: "Example Store took one thaan of green cotton to show", words: { customer: "Example Store", goods: "green cotton" }, input: { person_id: C, new_name: null, items: [{ product_id: P, qty: 1, unit: "thaan", from_stock: null }], date: "2026-01-15", note: null } },
  },
});

export const prepareGivenSold = defineTool({
  name: "prepare_given_sold", does: "prepare", agents: ["sales"], short: "mark goods that another shop had to show as sold",
  description:
    `Prepares a card for goods that were given to show and are sold now. It makes an ordinary sale to that shop, with its money or its credit. ${NOTHING_SAVED}` +
    "Use it when the shop that took the goods sold or kept them, all or a part. " +
    "Do not make a prepare_sale for the same goods, that would be a second sale; and do not use it for goods that come back (prepare_given_back). " +
    "Call list_given_goods first for the given_id. All goods of one card are with one shop. " +
    "It returns the total, what was paid, the balance of that shop after it, and warnings.",
  input: {
    items: z.array(z.object({
      given_id: givenId, qty: givenQty, unit: givenUnit,
      price: maybeMoney("What the person said these goods cost, as it was said; null when nothing was said. The rate comes from the product: the app compares the two and refuses another one."),
      price_per: per("this price"),
      from_stock: fromStock,
    })).min(1).max(50).describe("One entry per row of list_given_goods that was sold. When a shop has the same product from two days, name one of them with the whole quantity; the app takes the rest from the other."),
    price_kind: sellKind,
    bill_discount: maybeMoney("Discount on the whole bill as an amount of money; null when none was said."),
    payment, paid: maybeMoney("Only with payment part: the money received now. Otherwise null."),
    paid_percent: share,
    method: method.exclude(["not_said"]).nullable().describe("How the money came; null when nothing was paid, cash when only 'paid' was said."),
    due_on: Day.nullable().describe("The day the shop promised to pay; null when none was said."),
    date: Day.describe("Day of the sale; today unless the person said another day."),
    note,
  },
  roles: HEADS, sections: ["sales"], step: 7,
  example: {
    say: "Example Store sold the carton of mugs, wholesale, it will pay later", words: { price_kind: "wholesale", payment: "it will pay later" },
    input: {
      items: [{ given_id: "00000000-0000-4000-8000-000000000009", qty: null, unit: null, price: null, price_per: null, from_stock: null }], price_kind: "wholesale", bill_discount: null,
      payment: "on_credit", paid: null, paid_percent: null, method: null, due_on: null, date: "2026-01-15", note: null,
    },
  },
  busy: "Making the card",
  card: "given_sold",
  toInput: chosen,
});

export const prepareGivenBack = defineTool({
  name: "prepare_given_back", does: "prepare", agents: ["sales"], short: "take back goods that another shop had to show and did not sell",
  description:
    `Prepares a card for goods that were given to show and came back unsold. ${NOTHING_SAVED}` +
    "Use it when the other shop brings back all or a part of what it took. " +
    "Do not use it for goods that were sold on a bill (prepare_sale_return), and never add such goods to the stock with a stock change: they were in the stock all the time. " +
    "Call list_given_goods first for the given_id. All goods of one card are with one shop. " +
    "No money moves. It returns what is still with that shop after it.",
  input: {
    items: z.array(z.object({ given_id: givenId, qty: givenQty, unit: givenUnit, from_stock: fromStock })).min(1).max(50).describe("One entry per row of list_given_goods that came back."),
    date: Day.describe("The day the goods came back; today unless the person said another day."),
    note,
  },
  roles: HEADS, sections: ["sales"], step: 7,
  example: { say: "Example Store brought the mugs back", input: { items: [{ given_id: "00000000-0000-4000-8000-000000000009", qty: null, unit: null, from_stock: null }], date: "2026-01-15", note: null } },
  busy: "Making the card",
  card: "given_back",
  toInput: chosen,
});

const priceKind = sellKind;

export const listOrders = defineTool({
  name: "list_orders", does: "read", agents: ["sales"], short: "list orders or quotations",
  description:
    "Lists orders with their day and state, or the quotations that were written. Also the first step when a customer accepted an offer: its products and prices are in the answer. " +
    "Use it for 'what has to be delivered', 'which orders are late' and 'show my quotations'. Open orders come with the earliest wanted day first. " +
    "Do not use it for sales; an order becomes a sale only when it is delivered. " +
    "Call find_person first when a customer is named. " +
    "It returns rows with their goods (for up to three rows with product_id and the price of each, otherwise the first five by name), total_count, complete and due_today_or_late, the number of open orders whose day has come.",
  input: {
    kind: z.enum(["order", "quotation"]).describe("order for goods that are delivered later, quotation for price offers."),
    state: z.enum(["open", "delivered", "cancelled", "all"]).describe("open = still to be delivered. Take all for quotations; they have no state."),
    person_id: Id.nullable().describe("The customer from find_person; null for all customers."),
    ...page,
  },
  show: ["none", "table"], roles: SELLERS, sections: ["orders", "quotations"], step: 6,
  example: { say: "which orders are open?", input: { kind: "order", state: "open", person_id: null, limit: 50, offset: 0 } },
  busy: "Reading the orders",
  async run({ kind, state, person_id, limit, offset }, run, show) {
    if (!sees(run.mine, ...(kind === "order" ? ORDERS : OFFERS))) return problem("not_allowed", `The shop does not use ${kind}s.`, "Say so plainly.");
    const other = await otherCustomer(run, person_id === null ? null : { id: person_id }, "this list");
    if (other !== null) return other;
    const { total, sum, due, rows } = await run.shop.orders({ kind, state: kind === "order" ? state : "all", person: person_id, today: run.today, limit, offset });
    // the prices of one or a few papers, so that a sale can be made from them without asking again
    const papers = rows.length > 3 ? [] : await Promise.all(rows.map((row) => run.shop.order(kind, row.no)));
    const full = new Map(papers.map((order) => [order.no, order.items]));
    // the one paper of a customer is shown with everything that is written on it
    const only = person_id !== null && total === 1 ? papers[0] : undefined;
    const checked = `${run.mine.me.role === "salesman" ? "only the own" : "all"} ${kind}s${kind === "order" ? `, state ${state}` : ""}`;
    if (rows.length === 0) return { data: { rows: [], checked, total_count: total } };
    const titles = { open: "Open orders", delivered: "Delivered orders", cancelled: "Cancelled orders", all: "Orders" };
    return {
      data: {
        checked, total_count: total, complete: offset + rows.length >= total, sum_of_all_rows_without_cancelled: sum, ...(kind === "order" ? { due_today_or_late: due } : {}), ...(kind === "order" ? run.hints.give(orderHints(rows, run.today)) : {}),
        rows: rows.map((row) => ({
          [`${kind}_no`]: row.no, ...(kind === "order" ? { is: orderState(row).toLowerCase(), wanted_on: row.for_day } : { valid_until: row.for_day }),
          ...(full.has(row.no) ? { price_kind: papers.find((paper) => paper.no === row.no)!.price_kind } : {}), written_on: row.day, customer: row.person ?? "none: no customer name is written on it", ...(full.has(row.no)
            ? { goods: full.get(row.no)!.map((item) => ({ product_id: item.product_id, name: item.name, qty: item.qty, unit: item.unit, price_per_unit: item.price, discount: item.discount, ...(item.set ? { part_of_set: item.set.name } : {}) })) }
            : { goods: row.items, goods_not_listed_here: Math.max(0, row.lines - row.items.length) }), total: row.total, written_by: row.by, ...(only?.note ? { note: only.note } : {}),
        })),
      },
      ...(show !== "table" ? {} : only !== undefined ? { views: [orderView(only, run.mine.shop.currency), orderDetails(only, run.mine.shop.currency)] } : { view: orderTable(kind === "order" ? titles[state] : "Price offers", kind, rows, total, run.mine.shop.currency, due > 0 ? `${due} due today or late` : null) }),
    };
  },
});

export const prepareOrder = defineTool({
  name: "prepare_order", does: "prepare", agents: ["sales"], short: "take an order that is delivered later",
  description:
    `Prepares a card for an order that is delivered later. Stock and balance do not change yet. ${NOTHING_SAVED}` +
    "Use it whenever somebody says order: 'X ka 10 carton ka order hai' is a NEW order, not a question about old ones. Also when a customer wants goods on another day. " +
    "Do not use it when the goods leave now (prepare_sale), and not for a price in writing (prepare_quotation). " +
    "Call find_person and find_product first. An order always needs a customer; one who is not in the shop yet goes on this same card with new_name. " +
    "It returns the total and warns when the stock, less what other open orders hold, would not be enough.",
  input: {
    person_id: Id.nullable().describe("The customer from find_person; null for a new one, and when nobody named the customer."), ...newPersonFields("customer"), from_quotation: fromQuotation, price_kind: priceKind, items: laterItems,
    wanted, deliver_on: Day.nullable().describe("With wanted day: the day the goods are wanted as YYYY-MM-DD. Otherwise null."),
    note,
  },
  roles: SELLERS, sections: ["orders"], step: 6,
  example: {
    say: "Example Store wants 2 cartons of blue mugs on Friday, wholesale",
    words: { customer: "Example Store", goods: "2 cartons of blue mugs", price_kind: "wholesale", day: "on Friday" },
    input: { person_id: C, new_name: null, new_phone: null, from_quotation: null, price_kind: "wholesale", items: [{ product_id: P, qty: 2, unit: "carton", price: null, price_per: null, discount: null }], wanted: "day", deliver_on: "2026-01-16", note: null },
  },
  busy: "Making the card",
  card: "order",
  toInput: (input, run) => goodsBefore(run, input) ?? later(run, "order", { ...withSets(input), date: run.today }),
  sizes: {
    text: SELL_SIZES, input: { items: itemsBesideSets("is ordered"), sets: soldSets },
    example: {
      say: "Example Store wants 2 sets of the black example suit on Friday, wholesale", words: { customer: "Example Store", goods: "black example suit", price_kind: "wholesale", day: "on Friday" },
      input: { person_id: C, new_name: null, new_phone: null, from_quotation: null, price_kind: "wholesale", items: [], sets: [{ set_id: "00000000-0000-4000-8000-000000000008", colour: "Black", qty: 2, price: null }], wanted: "day", deliver_on: "2026-01-16", note: null },
    },
  },
});

const goodsWords = (text: string): string[] => [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])];
/** The words against the call: each doubt sends the AI to look once more, then its call counts. What must never happen is stopped by the records. */
async function orderDoubt(run: Run, no: number, status: "delivered" | "cancelled", rate: "as_ordered" | "retail" | "wholesale", link: number | null): Promise<Problem | null> {
  const order = await orNull(run.shop.order("order", no));
  // a wrong or closed number is answered by the work itself
  if (order === null || order.state !== "open" || run.corrects) return null;
  const texts = /[?؟]/.test(run.asked) ? [run.asked, ...run.work] : run.work;
  const names = (value: number) => texts.some((text) => new RegExp(`(?<!\\d)${value}(?!\\d)`).test(text));
  if (order.person !== null && !names(no)) {
    const { total, rows } = await run.shop.orders({ kind: "order", state: "open", person: order.person.id, today: run.today, limit: 5, offset: 0 });
    // "junaid ka linen wala": the words of the message fit the goods of this one better than those of every other one
    const said = goodsWords(run.said), fits = (row: { items: { name: string }[] }) => said.filter((word) => row.items.some((item) => goodsWords(item.name).some((part) => part === word || sameBones(part, word)))).length;
    const mine = rows.find((row) => row.no === no), clear = mine !== undefined && fits(mine) > 0 && rows.every((row) => row.no === no || fits(row) < fits(mine));
    const which = total < 2 || clear ? null : lookAgain(run, `which order ${no}`, problem("which_order", `${order.person.name} has ${total} open orders: ${rows.map((row) => row.no).join(", ")}. Nobody named number ${no}. No card was made.`,
      "Compare the goods and the day with list_orders. When their words fit only one, take that one; otherwise ask which order it is."));
    if (which !== null) return which;
  }
  if (status === "cancelled") {
    return texts.some((text) => CANCEL.test(inFull(text))) ? null : lookAgain(run, `cancel ${no}`, problem("not_said", "Nobody asked to cancel this order. No card was made.", "For goods that went out, also at another rate, send status delivered."));
  }
  if (link !== null) {
    return texts.some((text) => LINK.test(text)) && names(link) ? null
      : lookAgain(run, `link ${no} ${link}`, problem("confirm_link", `Nobody asked to link bill ${link} to order ${no}. No card was made.`, "Show the bill and ask whether it belongs to this order. Without a yes send null in link_sale_no."));
  }
  const last = [...run.work].reverse().map(kindsIn).find((one) => one.retail !== one.wholesale);
  const said = last === undefined ? null : last.retail ? "retail" : "wholesale";
  const meant = rate === "as_ordered" ? order.price_kind : rate;
  if (said === null ? meant === order.price_kind : meant === said) return null;
  return lookAgain(run, `delivery rate ${no} ${rate}`, said === null
    ? problem("nobody_said", `Nobody changed the rate for this delivery to ${meant}. No card was made.`, "Send as_ordered.")
    : problem("other_rate", `The order is ${order.price_kind}, the card would be ${meant}, and their newest words about a rate say ${said}. No card was made.`, `Send ${said === order.price_kind ? "as_ordered" : said} when they want that rate for this delivery.`));
}

export const prepareOrderStatus = defineTool({
  name: "prepare_order_status", does: "prepare", agents: ["sales"], short: "mark an order as delivered or cancelled",
  description:
    `Prepares a card that closes one order. Delivered makes the sale with the prices of the order, or at the other rate when the person changes it now, takes the stock and writes the credit. ${NOTHING_SAVED}` +
    "Use it when the goods were handed over, or the customer does not want them any more. " +
    "Do not make a second sale for a delivered order, and do not use it for a part of an order. " +
    "Call list_orders first when the number is not known. " +
    "It returns the total, what was paid and the balance after it.",
  input: {
    order_no: orderNo,
    status: z.enum(["delivered", "cancelled"]).describe("What happened to the order."),
    delivery_rate: z.enum(["as_ordered", "retail", "wholesale"]).describe("as_ordered keeps the prices of the order. retail or wholesale only when the person changes the rate for this delivery."),
    link_sale_no: z.number().int().positive().nullable().describe("A bill that was made for this order already and is only linked to it, when the person asks for that: nothing is sold or paid again. Otherwise null."),
    payment, paid: maybeMoney("Only with payment part: the money received at the delivery. Otherwise null."),
    paid_percent: share,
    method: method.exclude(["not_said"]).nullable().describe("How the money came; null when nothing was paid, cash when only 'paid' was said."),
    from_stock: z.array(z.object({ product_id: productId, choice: fromStock, pieces: z.number().int().positive().nullable().describe("How many thaans come from this stock, when one colour comes from two; otherwise null.") })).max(100).nullable()
      .describe("Only for delivered goods, one entry for each stock or thaan that the person chose; null when nothing was said."),
  },
  roles: HEADS, sections: ["orders"], step: 6,
  example: { say: "order 77 is delivered, 3000 cash received", words: { payment: "3000 cash received" }, input: { order_no: 77, status: "delivered", delivery_rate: "as_ordered", link_sale_no: null, payment: "part", paid: 3000, paid_percent: null, method: "cash", from_stock: null } },
  busy: "Making the card",
  card: "order_status",
  toInput: async ({ from_stock, delivery_rate, link_sale_no, ...input }, run) => {
    const link = input.status === "cancelled" ? null : link_sale_no;
    const stop = await orderDoubt(run, input.order_no, input.status, delivery_rate, link);
    if (stop !== null) return stop;
    const base = { ...input, date: run.today, link_sale_no: link };
    if (input.status === "cancelled" || link !== null) return { ...base, price_kind: null, stock: null };
    return {
      ...base, price_kind: delivery_rate === "as_ordered" ? null : delivery_rate,
      stock: (from_stock ?? []).flatMap(({ product_id, choice, pieces }) => {
        const stock = choiceOf(run, choice);
        return stock === null ? [] : [{ product_id, ...stock, pieces }];
      }),
    };
  },
});

export const prepareQuotation = defineTool({
  name: "prepare_quotation", does: "prepare", agents: ["sales"], short: "make a price offer",
  description:
    `Prepares a card for a quotation, a price offer in writing. It does not touch stock or balance. ${NOTHING_SAVED}` +
    "Use it when a customer asks what something would cost and wants it in writing. " +
    "Do not use it for one price in the chat; find_product answers that. " +
    "Call find_product first, and find_person when a customer is named; one who is not in the shop yet goes on this same card with new_name. " +
    "It returns the total of the offer; after Allow make_bill_pdf makes its paper.",
  input: {
    person_id: Id.nullable().describe("The customer from find_person; null for a new one, and for an offer without a name."), ...newPersonFields("customer"),
    price_kind: priceKind, items: laterItems,
    valid_until: Day.nullable().describe("The last day of the offer; null when none was said."),
    note,
  },
  roles: SELLERS, sections: ["quotations"], step: 6,
  example: {
    say: "make a wholesale offer for 100 blue mugs", words: { goods: "100 blue mugs", price_kind: "wholesale" },
    input: { person_id: null, new_name: null, new_phone: null, price_kind: "wholesale", items: [{ product_id: P, qty: 100, unit: "piece", price: null, price_per: null, discount: null }], valid_until: null, note: null },
  },
  busy: "Making the card",
  card: "quotation",
  toInput: (input, run) => later(run, "quotation", { ...withSets(input), date: run.today }),
  sizes: {
    text: SELL_SIZES, input: { items: itemsBesideSets("is offered"), sets: soldSets },
    example: {
      say: "make a wholesale offer for 100 blue mugs", words: { goods: "100 blue mugs", price_kind: "wholesale" },
      input: { person_id: null, new_name: null, new_phone: null, price_kind: "wholesale", items: [{ product_id: P, qty: 100, unit: "piece", price: null, price_per: null, discount: null }], sets: null, valid_until: null, note: null },
    },
  },
});

export const getSpecialPrices = defineTool({
  name: "get_special_prices", does: "read", agents: ["sales"], short: "show the special prices of a customer or a group",
  description:
    "Shows the special prices of one customer or one named price list, or the names of all price lists. " +
    "Use it for 'what is his rate' and 'which price lists do we have', and before prepare_special_prices for a customer who may have special prices already. " +
    "Do not use it for the normal prices (find_product). " +
    "Call find_person first when a customer is named; otherwise give the name of the list, or null in both fields for all lists. " +
    "It returns the products with their special price beside the normal ones, and who gets them.",
  input: {
    person_id: Id.nullable().describe("The customer from find_person; null when the list is named instead."),
    name: z.string().max(60).nullable().describe("The name of the price list; null when a customer is given, or for all lists."),
  },
  show: ["none", "table"], roles: SELLERS, sections: ["quotations"], step: 6,
  example: { say: "what are the rates of Example Store?", input: { person_id: C, name: null } },
  busy: "Reading the price list",
  async run({ person_id, name }, run, show) {
    const { currency } = run.mine.shop;
    let id: string | undefined;
    if (person_id !== null) {
      const person = await run.shop.person(person_id);
      const other = await otherCustomer(run, person, "this price list");
      if (other !== null) return other;
      if (!person.rate_list) return { data: { rows: [], checked: `${person.name} has no special prices; the normal prices count` } };
      id = person.rate_list.id;
    } else {
      const { rows } = await run.shop.rateLists();
      const wanted = name?.trim().toLowerCase() ?? "";
      const same = rows.filter((row) => row.name.toLowerCase() === wanted);
      const near = same.length > 0 || wanted === "" ? same : rows.filter((row) => row.name.toLowerCase().includes(wanted));
      if (near.length === 1) id = near[0]!.id;
      else {
        const shown = near.length > 1 ? near : rows;
        return {
          data: { price_lists: shown.map((row) => ({ name: row.name, prices: row.prices, customers: row.customers })), total_count: shown.length,
            ...(wanted === "" || near.length > 1 ? {} : { note: `No price list is called "${name}".` }) },
          ...(show === "table" && wanted === "" ? { view: rateListTable(shown) } : {}),
        };
      }
    }
    const list = await run.shop.rateList(id);
    remember(run, list.items.slice(0, 5).map((item) => ({ id: item.product_id, name: item.name })));
    return {
      data: {
        price_list: list.name, for_customers: list.people.slice(0, 50).map((row) => ({ person_id: row.id, name: row.name })), customers_count: list.people.length,
        rows: list.items.map((item) => ({
          product_id: item.product_id, name: item.name, special_price: item.price, per: item.base_unit, retail_price: item.retail, wholesale_price: item.wholesale,
        })),
      },
      ...(show === "table" ? { view: rateTable(list, currency) } : {}),
    };
  },
});

export const prepareSpecialPricesOff = defineTool({
  name: "prepare_special_prices_off", does: "prepare", agents: ["sales"], short: "take special prices, a customer or a whole price list away",
  description:
    `Prepares a card that takes something off a price list, or the whole list away. ${NOTHING_SAVED}` +
    "Use it for 'Example Store gets normal prices again' and 'remove the special price of the mug'. " +
    "Do not use it to add or change a special price (prepare_special_prices). " +
    "Call get_special_prices first for the exact name of the list and its products and customers. " +
    "Sales and orders that are written already stay as they are. It returns the list as it is after it.",
  input: {
    name: z.string().min(1).max(60).describe("The name of the list exactly as get_special_prices gives it."),
    whole_list: z.boolean().describe("true to take the whole list away, also when it is only for the one customer who gets normal prices again; otherwise false."),
    product_ids: z.array(productId).max(200).describe("Products whose special price goes; empty for none."),
    person_ids: z.array(personId).max(200).describe("Customers who get normal prices again; empty for none."),
  },
  roles: HEADS, sections: ["quotations"], step: 6,
  example: { say: "no special price for the blue mug any more", input: { name: "Example Store", whole_list: false, product_ids: [P], person_ids: [] } },
  busy: "Making the card",
  card: "rate_list",
  async toInput({ name, whole_list, product_ids, person_ids }, run) {
    const { rows } = await run.shop.rateLists();
    const row = rows.find((one) => one.name.toLowerCase() === name.trim().toLowerCase());
    if (row === undefined) return problem("not_found", "There is no price list with this name.", `The lists are: ${rows.map((one) => one.name).slice(0, 30).join(", ") || "none"}.`);
    const list = await run.shop.rateList(row.id);
    const items = list.items.filter((item) => !product_ids.includes(item.product_id)).map(({ product_id, price }) => ({ product_id, price }));
    const people = list.people.map((one) => one.id).filter((id) => !person_ids.includes(id));
    if (!whole_list && items.length === list.items.length && people.length === list.people.length) return problem("nothing_to_do", "None of these is on this list.", "Read the list again and take the ids from it.");
    return { list_id: list.id, name: list.name, person_ids: people, items, full: true, rev: list.rev, remove: whole_list || items.length === 0 };
  },
});

export const prepareSpecialPrices = defineTool({
  name: "prepare_special_prices", does: "prepare", agents: ["sales"], short: "set special prices for customers",
  description:
    `Prepares a card with special prices for one customer or a group. Every later sale, order and quotation to them takes these prices. ${NOTHING_SAVED}` +
    "Use it when somebody always gets another price. A list with this name that exists gets these prices and customers added; the others in it stay. " +
    "Do not use it to take less for one sale (bill_discount of prepare_sale) or for the normal price (the stock specialist). To take a price, a customer or the whole list off use prepare_special_prices_off. " +
    "Call find_person and find_product first, and get_special_prices for a customer whose details show a price list already: use the name of that list. " +
    "It returns the special prices beside the normal ones and warns when one is below the purchase rate, or when a customer leaves another list.",
  input: {
    name: z.string().min(1).max(60).describe("Name of the list; the customer's name when it is for one."),
    person_ids: z.array(personId).min(1).max(200).describe("Everybody who gets these prices."),
    items: z.array(z.object({ product_id: productId, price: money("The special price per base unit.") })).min(1).max(200).describe("One entry per product."),
  },
  roles: HEADS, sections: ["quotations"], step: 6,
  example: { say: "Example Store always gets the blue mug for 390", input: { name: "Example Store", person_ids: [C], items: [{ product_id: P, price: 390 }] } },
  busy: "Making the card",
  card: "rate_list",
  toInput: async (input, run) => {
    const items = await eachSize(run, input.items);
    return "problem" in items ? items : { ...input, items, list_id: null, full: false, rev: null, remove: false };
  },
  sizes: { text: ALL_SIZES },
});
