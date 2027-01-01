import { z } from "zod";
import { Day, Id } from "../inputs.js";
import { defineTool } from "../registry.js";
import { isDay } from "../rules/dates.js";
import { checkBill as checked } from "../billCheck.js";
import { ledgerWord, purchaseTable, SUPPLIER_WORDS, supplierLedgerTable } from "../views.js";
import { problem } from "../problems.js";
import { choiceOf } from "../said.js";
import { newPersonFields, NOTHING_SAVED, BOOKS, fromStock, HEADS, maybeMoney, method, money, note, page, paymentAmount, per, personId, productId, qty, range, unit } from "./fields.js";
import { colourWord, sizeWord } from "./goods.js";
import { daysOf, WRONG_DAYS } from "./reading.js";
import { remember, supplierForModel } from "./shared.js";

/** Supplier bills, suppliers and what we owe them: step 4. */

const P = "00000000-0000-4000-8000-000000000001";
const S = "00000000-0000-4000-8000-000000000007";
const purchaseNo = z.number().int().positive().describe("Our own number of the purchase, not the bill number of the supplier.");
const read = (what: string) => z.number().nullable().describe(`${what}; null when the bill does not show it or it cannot be read.`);

export const checkBill = defineTool({
  name: "check_bill", does: "read", agents: ["purchase"], short: "check the sums of a supplier bill",
  description:
    "Adds up a supplier bill that you read and names every line or total that is written wrong. " +
    "Use it for every photo of a bill, before prepare_purchase. " +
    "Do not use it for bills of our own sales. " +
    "Read the photo line by line first. Put what you could not read into unclear; never fill in a likely number. " +
    "It returns each line with the right amount, the sum, and the differences to what is written.",
  input: {
    rows: z.array(z.object({
      line: z.number().int().positive().describe("Number of the line on the bill, from 1."),
      name: z.string().max(120).describe("The product as it is written."),
      qty: z.number().describe("The quantity as it is written."),
      rate: z.number().describe("The price for one, as it is written."),
      discount: read("Discount of this line"),
      written: read("The amount written at the end of the line"),
      unclear: z.string().max(200).nullable().describe("What could not be read in this line; null when all of it is clear."),
    })).min(1).max(200).describe("Every line of the bill, in its order, also the unclear ones."),
    extra: read("Delivery, loading or other extra cost"),
    tax: read("Tax"),
    written_total: read("The total at the bottom of the bill"),
  },
  show: ["none", "table"], roles: BOOKS, sections: ["purchases"], step: 4,
  example: {
    say: "(a photo of a bill)",
    input: {
      rows: [{ line: 1, name: "Blue mug", qty: 24, rate: 320, discount: null, written: 7680, unclear: null }],
      extra: null, tax: null, written_total: 7680,
    },
  },
  busy: "Checking the bill",
  async run(input, run, show) {
    const { data, view } = checked(input, run.mine.shop.currency);
    return { data, ...(show === "table" ? { view } : {}) };
  },
});

export const listPurchases = defineTool({
  name: "list_purchases", does: "read", agents: ["purchase"], short: "list supplier bills",
  description:
    "Lists supplier bills of a range of days, for all suppliers or for one. " +
    "Use it for 'what did we buy this week' or 'which bills are unpaid'. An unpaid bill can be old: when no days were said, take from 2000-01-01 for unpaid ones. " +
    "Do not use it for the balance of a supplier (get_supplier_ledger). " +
    "Call find_person first when a supplier is named. " +
    "It returns rows, total_count and complete. purchase_no is our own number, bill_no the one on the supplier's paper. For unpaid bills of everybody it also returns suppliers_we_owe with the whole balance of each: this answers whom we have to pay.",
  input: {
    ...range,
    person_id: Id.nullable().describe("The supplier from find_person; null for all suppliers."),
    state: z.enum(["all", "paid", "unpaid", "cancelled"]).describe("unpaid also holds bills that are paid in part."),
    ...page,
  },
  show: ["none", "table"], roles: BOOKS, sections: ["purchases"], step: 4,
  example: { say: "which supplier bills are unpaid?", input: { from: "2000-01-01", to: "2026-01-15", person_id: null, state: "unpaid", limit: 50, offset: 0 } },
  busy: "Reading the supplier bills",
  async run({ from, to, person_id, state, limit, offset }, run, show) {
    if (!isDay(from) || !isDay(to) || from > to) return WRONG_DAYS;
    // a balance can come from before the app, without any bill
    const [{ total, sum, open, rows }, owing] = await Promise.all([
      run.shop.purchases({ from, to, person: person_id, state, limit, offset }),
      state === "unpaid" && person_id === null ? run.shop.suppliers(null, true, 50, 0) : null,
    ]);
    const debts = owing === null ? {} : {
      suppliers_we_owe: owing.rows.map((row) => ({ name: row.name, we_owe: supplierForModel(row).we_owe })),
      suppliers_we_owe_count: owing.total, we_owe_all_suppliers: owing.owed,
    };
    const days = daysOf(from, to);
    if (rows.length === 0) return { data: { rows: [], checked: `all supplier bills, state ${state}, ${days}`, total_count: total, ...debts } };
    return {
      data: {
        total_count: total, complete: offset + rows.length >= total, sum_of_all_rows_less_returns_and_cancelled: sum, still_open_in_all_rows: open, ...debts,
        rows: rows.map((row) => ({
          purchase_no: row.no, is: row.cancelled ? "cancelled" : row.kind, day: row.day, supplier: row.person, bill_no: row.bill_no, total: row.total, still_open: row.open, entered_by: row.by,
        })),
      },
      ...(show === "table" ? { view: purchaseTable(state === "unpaid" ? "Unpaid supplier bills" : state === "cancelled" ? "Cancelled supplier bills" : "Supplier bills", rows, total, run.mine.shop.currency, days) } : {}),
    };
  },
});

export const getSupplierLedger = defineTool({
  name: "get_supplier_ledger", does: "read", agents: ["purchase"], short: "show what we owe a supplier",
  description:
    "Shows the ledger of one supplier: every bill, return and payment of the range, with the balance we owe after each. " +
    "Use it for 'show the account of this supplier' and 'how did this balance come about'; the balance alone is in the answer of find_person. " +
    "Do not use it for customers (the sales specialist). " +
    "Call find_person first. " +
    "It returns the opening balance, the rows and the closing balance; never add up yourself.",
  input: { person_id: personId, ...range },
  show: ["none", "table"], roles: BOOKS, sections: ["suppliers"], step: 4,
  example: { say: "show the account of Example Wholesale for this month", input: { person_id: S, from: "2026-01-01", to: "2026-01-31" } },
  busy: "Reading the ledger",
  async run({ person_id, from, to }, run, show) {
    if (!isDay(from) || !isDay(to) || from > to) return WRONG_DAYS;
    const ledger = await run.shop.supplierLedger(person_id, from, to, 200);
    remember(run, [{ id: ledger.person.id, name: `${ledger.person.name} (supplier)` }]);
    return {
      data: {
        supplier: supplierForModel(ledger.person), we_owed_at_the_start: ledger.opening, we_owe_at_the_end: ledger.closing,
        total_count: ledger.total, complete: ledger.rows.length >= ledger.total,
        rows: ledger.rows.map((row) => ({ day: row.day, what: ledgerWord(SUPPLIER_WORDS, row, row.purchase_no), purchase_no: row.purchase_no, amount: row.amount, we_owe_after: row.balance, note: row.note })),
      },
      ...(show === "table" ? { view: supplierLedgerTable(ledger, run.mine.shop.currency, daysOf(from, to, ledger.rows.map((row) => row.day))) } : {}),
    };
  },
});

const purchaseLine = {
  product_id: Id.nullable().describe("The product from find_product; null when it is a new product."),
  qty: qty.nullable().describe("How many of the unit named beside it, as it was said; never convert it. null when it was not said, or when only the thaans were said: the app adds them up."), unit,
  cost: maybeMoney("The purchase rate as it was said or written, before the discount of the line. null when the person did not say it for this bill: the rate of the records is the one of last time, never fill it in. The app then tells you what to ask."),
  cost_per: per("this purchase rate"),
  discount: maybeMoney("Discount of this line as an amount of money; null when there is none."),
  expiry: Day.nullable().describe("Expiry date of these goods; null when none is written."),
  thaans: z.array(z.object({
    count: z.number().int().positive().max(500).nullable().describe("How many thaans have this length; null when only the length was said: the app works it out from the quantity."),
    length: z.number().positive().max(1_000_000).nullable().describe("How long one of them is, in the unit of the quantity, or in gaz when the quantity is in thaan; null when only their number was said."),
  })).max(60).nullable().describe("Only for cloth: how these goods lie in thaans, one entry per length, exactly as it was said, per colour line. '3 of 100 and 2 of 75' is two entries, 'each thaan is 40' is one entry with count null. null when nothing was said about it: the app then tells you to ask. Goods that are not kept by length have none."),
  no_thaans: z.boolean().nullable().describe("true only when the person said that the cloth is not in thaans or that they do not know; beside thaans it means that the rest lies loose. Otherwise null."),
};
const newProduct = {
  name: z.string().min(1).max(120).describe("Name of the new product."),
  category: z.string().max(60).nullable().describe("Category; null when none was said."),
  retail: maybeMoney("Retail rate per base unit; null when none was said."),
  wholesale: maybeMoney("Wholesale rate per base unit; null when none was said."),
};
const purchaseItems = <S extends z.ZodRawShape>(fresh: z.ZodObject<S>, when: string) =>
  z.array(z.object({ ...purchaseLine, new_product: fresh.nullable().describe(when) })).min(1).max(200).describe("One entry per line of the bill.");

export const preparePurchase = defineTool({
  name: "prepare_purchase", does: "prepare", agents: ["purchase"], short: "enter a supplier bill, also from a photo",
  description:
    `Prepares the card of a supplier bill. It adds the goods to the stock at this purchase rate. ${NOTHING_SAVED}` +
    "Use it when goods come in from a supplier, for cash or on credit. " +
    "Do not use it for rent, electricity or tea; those are expenses. " +
    "Call find_person and find_product first, and check_bill for a photo. One arrival is one card: a supplier who is not in the shop yet goes on it with new_name, a product with new_product, and the thaans with their lengths. Never make cards for them before it. " +
    "It returns the total, what we owe after it, and warns when this bill seems to be entered already.",
  input: {
    person_id: Id.nullable().describe("The supplier from find_person; null for a new one, and when nobody named the supplier."), ...newPersonFields("supplier"),
    bill_no: z.string().max(40).nullable().describe("The number on the supplier's bill; null when there is none."),
    date: Day.describe("The day on the bill; today when there is none."),
    items: purchaseItems(z.object(newProduct), "Only when product_id is null. One of the two is set; both are null when no product was said."),
    extra_cost: maybeMoney("Delivery or loading that the supplier charged; null when there is none."),
    tax: maybeMoney("Tax on the bill; null when there is none."),
    payment: paymentAmount, paid: maybeMoney("Only with payment part: the money paid now. Otherwise null."),
    method: method.exclude(["not_said"]).nullable().describe("How the money was paid; null when nothing was paid, cash when only 'paid' was said."),
    file_id: Id.nullable().describe("The file_id of the photo in the facts; null without a photo."),
  },
  roles: BOOKS, sections: ["purchases"], step: 4,
  example: {
    say: "24 blue mugs came from Example Wholesale at 320, not paid yet", words: { supplier: "Example Wholesale", goods: "24 blue mugs", payment: "not paid yet" },
    input: {
      person_id: S, new_name: null, new_phone: null, bill_no: null, date: "2026-01-15",
      items: [{ product_id: P, new_product: null, qty: 24, unit: "piece", cost: 320, cost_per: null, discount: null, expiry: null, thaans: null, no_thaans: null }],
      extra_cost: null, tax: null, payment: "on_credit", paid: null, method: null, file_id: null,
    },
  },
  busy: "Making the card",
  card: "purchase",
  toInput: (input) => (input.items.some((item) => item.cost === null) ? problem("no_rate", "A line has no purchase rate.", "Send the rate of every line. When it was not said or cannot be read, ask for it.")
    : { ...input, items: input.items.map(({ thaans, no_thaans, ...item }) => ({ ...item, qty: item.qty!, cost: item.cost!, rolls: thaans, loose: no_thaans === true })) }),
  sizes: {
    text: "Every size and colour is a line of its own. When it is in the shop, send its product_id from sizes_and_colours. When this size or colour is new, or the whole product is, send new_product with the name of the whole product and the size and colour: " +
      "it joins the product with this name, or starts it. A line that says only '12 pieces, S to XXL' does not say how many of each size: ask, never split it yourself.",
    input: {
      items: purchaseItems(z.object({
        ...newProduct,
        name: z.string().min(1).max(120).describe("Name of the new product. With a size or colour: the name of the whole product without them, also when that product is in the shop already."),
        size: sizeWord.nullable().describe("The size of this line exactly as it is written, such as XL or 38; null when the goods have no sizes. XL is not XXL."),
        colour: colourWord.nullable().describe("The colour of this line; null when the goods have no colours."),
      }), "Only when product_id is null: a new product, or a size or colour that a product does not have yet. One of the two is set; both are null when no product was said."),
    },
    example: {
      say: "6 example suits in green, size L, came from Example Wholesale at 1200, on credit", words: { supplier: "Example Wholesale", goods: "example suits in green, size L", payment: "on credit" },
      input: {
        person_id: S, new_name: null, new_phone: null, bill_no: null, date: "2026-01-15",
        items: [{ product_id: null, new_product: { name: "Example suit", category: null, retail: null, wholesale: null, size: "L", colour: "Green" }, qty: 6, unit: "piece", cost: 1200, cost_per: null, discount: null, expiry: null, thaans: null, no_thaans: null }],
        extra_cost: null, tax: null, payment: "on_credit", paid: null, method: null, file_id: null,
      },
    },
  },
});

export const preparePurchaseReturn = defineTool({
  name: "prepare_purchase_return", does: "prepare", agents: ["purchase"], short: "send goods back to a supplier",
  description:
    `Prepares a card for goods that go back to a supplier. ${NOTHING_SAVED}` +
    "Use it when some goods of a purchase were broken, wrong or not wanted. " +
    "Do not use it when the bill itself was entered wrong (prepare_purchase_cancel). " +
    "Find the purchase with list_purchases first, and open it with find_record when its products are not clear. " +
    "It returns the stock after it and what we owe then.",
  input: {
    purchase_no: purchaseNo,
    items: z.array(z.object({ product_id: productId, qty, unit, from_stock: fromStock })).min(1).max(200).describe("One entry per product that goes back."),
    note,
  },
  roles: BOOKS, sections: ["purchases"], step: 4,
  example: { say: "send 4 mugs of purchase 88 back", input: { purchase_no: 88, items: [{ product_id: P, qty: 4, unit: "piece", from_stock: null }], note: null } },
  busy: "Making the card",
  card: "purchase_return",
  toInput: (input, run) => ({ ...input, items: input.items.map(({ from_stock, ...item }) => ({ ...item, stock: choiceOf(run, from_stock) })), date: run.today }),
});

export const preparePurchaseCancel = defineTool({
  name: "prepare_purchase_cancel", does: "prepare", agents: ["purchase"], short: "cancel a wrong supplier bill",
  description:
    `Prepares a card that cancels one supplier bill that was entered wrong. It stays in the record. ${NOTHING_SAVED}` +
    "Use it for a mistake or a bill that was entered twice. " +
    "Do not use it for goods that go back (prepare_purchase_return). " +
    "Call list_purchases first and be sure that it is the right one. " +
    "It returns the stock and the balance after it.",
  input: { purchase_no: purchaseNo, reason: z.string().min(1).max(200).describe("Why, in the person's words. Ask when it was not said.") },
  roles: HEADS, sections: ["purchases"], step: 4,
  example: { say: "purchase 88 was entered twice, cancel it", words: { reason: "entered twice" }, input: { purchase_no: 88, reason: "entered twice" } },
  busy: "Making the card",
  card: "purchase_cancel",
  toInput: (input, run) => ({ ...input, date: run.today }),
});

export const prepareSupplier = defineTool({
  name: "prepare_supplier", does: "prepare", agents: ["purchase"], short: "add or change a supplier",
  description:
    `Prepares a card that adds a supplier or changes one. ${NOTHING_SAVED}` +
    "Use it for a firm or person the shop buys from. " +
    "Do not use it for customers (the sales specialist). " +
    "Call find_person first, so that nobody is added twice. " +
    "For a change send null for everything that stays.",
  input: {
    person_id: Id.nullable().describe("null for a new supplier; for a change the person_id from find_person."),
    name: z.string().min(1).max(80).describe("Name of the firm or person as it was said."),
    phone: z.string().max(30).nullable().describe("Phone number; null when none was said."),
    opening_balance: maybeMoney("What we owed a new supplier before the app was used; null when none was said, and always null for a change."),
  },
  roles: BOOKS, sections: ["suppliers"], step: 4,
  example: { say: "add supplier Example Wholesale, we owe 20 thousand", input: { person_id: null, name: "Example Wholesale", phone: null, opening_balance: 20000 } },
  busy: "Making the card",
  card: "supplier",
  toInput: (input, run) => ({ ...input, date: run.today }),
});

export const prepareSupplierPayment = defineTool({
  name: "prepare_supplier_payment", does: "prepare", agents: ["purchase"], short: "record money paid to a supplier",
  description:
    `Prepares a card for money that the shop paid to a supplier on the balance. ${NOTHING_SAVED}` +
    "Use it when money goes out without new goods: the shop gave it to the supplier. " +
    "Do not use it for the money paid together with a bill (the field paid of prepare_purchase) or for money that a customer gave us (the sales specialist). " +
    "Call find_person first. " +
    "It returns what we owe before and after.",
  input: {
    person_id: personId,
    amount: z.number().positive().max(999_999_999).describe("How much was paid."),
    method,
    date: Day.describe("The day it was paid; today unless another day was said."),
    note,
  },
  roles: BOOKS, sections: ["suppliers"], step: 4,
  example: { say: "paid Example Wholesale 10000 from the bank", words: { supplier: "Example Wholesale", amount: "10000", method: "from the bank" }, input: { person_id: S, amount: 10000, method: "bank", date: "2026-01-15", note: null } },
  busy: "Making the card",
  card: "supplier_payment",
});
