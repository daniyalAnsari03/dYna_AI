import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { drawBill } from "../business/bill.js";
import { Cards } from "../business/drafts.js";
import { METHODS, Money, Qty, type Inputs } from "../business/inputs.js";
import { isProblem } from "../business/problems.js";
import { dayIn, isDay, zoneOf } from "../business/rules/dates.js";
import { ROLES, type Role } from "../business/rules/roles.js";
import type { DraftKind } from "../business/store.js";
import { PDF_MIME } from "../tools/fileSupport.js";
import { line, idSchema, parse, parseStock, parseId, Refused, type Door, type Entry } from "./businessDoor.js";
import { refuse } from "./businessStock.js";

/** Sales and customers on the screens. No model: the checks, the cards and the SQL of the chat. */

const HEADS: readonly Role[] = ["owner", "manager"];
const SELLERS: readonly Role[] = ["owner", "manager", "salesman"];
const BOOKS: readonly Role[] = ["owner", "manager", "accounts"];

const day = z.string().refine(isDay);
const requestId = z.string().uuid();
const note = line(300).nullable();
const unit = line(30);
const lists = { limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).max(1_000_000).default(0) };
const salesSchema = z.strictObject({
  from: day, to: day, person: z.string().uuid().optional(), state: z.enum(["all", "paid", "unpaid", "cancelled"]).default("all"), ...lists,
}).refine(({ from, to }) => from <= to);
const noSchema = z.object({ no: z.coerce.number().int().positive().max(2_000_000_000) });
/** sets on a bill; the card refuses a bill with nothing on it */
export const setsSchema = z.array(z.strictObject({ set_id: z.string().uuid(), colour: line(24).nullable(), qty: Qty, price: Money.nullable() })).max(50);
const saleSchema = z.strictObject({
  request_id: requestId, person_id: z.string().uuid().nullable(), price_kind: z.enum(["retail", "wholesale"]),
  separate: z.boolean().optional(),
  items: z.array(z.strictObject({ product_id: z.string().uuid(), qty: Qty, unit, price: Money.nullable(), discount: Money.nullable() })).max(200),
  sets: setsSchema.optional(),
  bill_discount: Money.nullable(), paid: Money.nullable(), method: z.enum(METHODS).nullable(), due_on: day.nullable(), date: day, note,
});
const returnSchema = z.strictObject({
  request_id: requestId, items: z.array(z.strictObject({ product_id: z.string().uuid(), qty: Qty, unit })).min(1).max(200),
  refund: z.enum(["cash", "bank", "credit"]), note, date: day,
});
const exchangeSchema = z.strictObject({
  request_id: requestId, back: z.array(z.strictObject({ product_id: z.string().uuid(), qty: Qty, unit })).min(1).max(200),
  out: z.array(z.strictObject({ product_id: z.string().uuid(), qty: Qty, unit, price: Money.nullable(), discount: z.null() })).max(200), sets: setsSchema.optional(),
  settle: z.enum(["money", "credit"]), method: z.enum(METHODS), note, date: day,
});
const cancelSchema = z.strictObject({ request_id: requestId, reason: line(200), date: day });
const paymentSchema = z.strictObject({ request_id: requestId, amount: Money, method: z.enum(METHODS), date: day, note });
const customersSchema = z.strictObject({ query: z.string().max(100).default(""), owing: z.enum(["true", "false"]).default("false"), ...lists });
const ledgerSchema = z.strictObject({ from: day.optional(), to: day.optional(), timezone: z.string().max(60).optional() });
const customerSchema = z.strictObject({ request_id: requestId, name: line(80), phone: line(30).nullable(), area: line(60).nullable(), credit_limit: Money.nullable() });
const newCustomerSchema = customerSchema.extend({ opening_balance: Money.nullable(), date: day });
const editSchema = customerSchema.extend({ rev: z.number().int().positive(), date: day });

export function salesRoutes(app: FastifyInstance, door: Door): void {
  const { deps, enter } = door;

  /** Only the card with its figures and warnings: the person looks at it and presses Save, which is its Allow. */
  async function card<K extends DraftKind>({ shop, mine }: Entry, reply: FastifyReply, kind: K, id: string, input: Inputs[K]) {
    const made = await new Cards(shop, mine, deps.files()).prepare(kind, input, { chatId: null, answerId: null, id });
    return isProblem(made) ? refuse(reply, made) : { card: made.draft };
  }

  app.get("/business/sales", async (request) => {
    const { shop } = await enter(request, ROLES);
    const { person, ...query } = parse(salesSchema, request.query);
    return shop.sales({ ...query, person: person ?? null });
  });

  app.get("/business/sales/:no", async (request) => {
    const { shop } = await enter(request, ROLES);
    return shop.sale(parseId(noSchema, request.params).no);
  });

  app.get("/business/sales/:no/bill", async (request, reply) => {
    const { shop, mine } = await enter(request, ROLES);
    const sale = await shop.sale(parseId(noSchema, request.params).no);
    return reply.header("content-type", PDF_MIME)
      .header("content-disposition", `attachment; filename="${sale.kind === "return" ? "return" : "bill"}-${sale.no}.pdf"`)
      .send(await drawBill(mine.shop, sale));
  });

  app.post("/business/sales", async (request, reply) => {
    const entry = await enter(request, SELLERS);
    const { body: { request_id, ...input }, chosen } = parseStock(saleSchema, request.body);
    return card(entry, reply, "sale", request_id, { ...input, items: input.items.map(chosen) });
  });

  app.post("/business/sales/:no/return", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { no } = parseId(noSchema, request.params);
    const { request_id, ...input } = parse(returnSchema, request.body);
    return card(entry, reply, "sale_return", request_id, { sale_no: no, ...input });
  });

  app.post("/business/sales/:no/exchange", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { no } = parseId(noSchema, request.params);
    if (!entry.mine.shop.sections.includes("variants")) throw new Refused(409, "not_in_use");
    const { body: { request_id, ...input }, chosen } = parseStock(exchangeSchema, request.body);
    return card(entry, reply, "exchange", request_id, { sale_no: no, ...input, out: input.out.map(chosen) });
  });

  app.post("/business/sales/:no/cancel", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { no } = parseId(noSchema, request.params);
    const { request_id, ...input } = parse(cancelSchema, request.body);
    return card(entry, reply, "sale_cancel", request_id, { sale_no: no, ...input });
  });

  app.get("/business/customers", async (request) => {
    const { shop } = await enter(request, ROLES);
    const { query, owing, limit, offset } = parse(customersSchema, request.query);
    return shop.customers(query.trim() || null, owing === "true", limit, offset);
  });

  app.get("/business/customers/:id/ledger", async (request) => {
    const { shop, mine } = await enter(request, BOOKS);
    const { id } = parseId(idSchema, request.params);
    const { from, to, timezone } = parse(ledgerSchema, request.query);
    const zone = zoneOf(timezone, mine.shop.currency);
    return shop.ledger(id, from ?? dayIn(zone, new Date(Date.now() - 90 * 86_400_000)), to ?? dayIn(zone, new Date()), 200);
  });

  app.post("/business/customers", async (request, reply) => {
    const { shop, mine } = await enter(request, SELLERS);
    const { request_id, ...input } = parse(newCustomerSchema, request.body);
    const saved = await new Cards(shop, mine, deps.files()).saveForm("customer", { person_id: null, ...input }, request_id);
    return isProblem(saved) ? refuse(reply, saved) : saved;
  });

  app.put("/business/customers/:id", async (request, reply) => {
    const { shop, mine } = await enter(request, HEADS);
    const { id } = parseId(idSchema, request.params);
    const { request_id, rev, ...input } = parse(editSchema, request.body);
    const saved = await new Cards(shop, mine, deps.files()).saveForm("customer", { person_id: id, opening_balance: null, ...input }, request_id, { full: true, rev });
    return isProblem(saved) ? refuse(reply, saved) : saved;
  });

  app.post("/business/customers/:id/payment", async (request, reply) => {
    const entry = await enter(request, BOOKS);
    const { id } = parseId(idSchema, request.params);
    const { request_id, ...input } = parse(paymentSchema, request.body);
    return card(entry, reply, "customer_payment", request_id, { person_id: id, ...input });
  });
}
