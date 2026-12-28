import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { Cards } from "../business/drafts.js";
import { METHODS, Money, Qty, type Inputs } from "../business/inputs.js";
import { isProblem } from "../business/problems.js";
import { dayIn, isDay, zoneOf } from "../business/rules/dates.js";
import type { Role } from "../business/rules/roles.js";
import type { DraftKind } from "../business/store.js";
import { idSchema, line, parse, parseStock, parseId, type Door, type Entry } from "./businessDoor.js";
import { refuse, shownStyle } from "./businessStock.js";

/** Supplier bills and suppliers on the screens. No model: the checks, the cards and the SQL of the chat. */

const HEADS: readonly Role[] = ["owner", "manager"];
const BOOKS: readonly Role[] = ["owner", "manager", "accounts"];

const day = z.string().refine(isDay);
const requestId = z.string().uuid();
const note = line(300).nullable();
const unit = line(30);
const lists = { limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).max(1_000_000).default(0) };
const purchasesSchema = z.strictObject({
  from: day, to: day, person: z.string().uuid().optional(), state: z.enum(["all", "paid", "unpaid", "cancelled"]).default("all"), ...lists,
}).refine(({ from, to }) => from <= to);
const findSchema = z.strictObject({ query: z.string().trim().min(1).max(100) });
const noSchema = z.object({ no: z.coerce.number().int().positive().max(2_000_000_000) });
const newProduct = z.strictObject({ name: line(120), category: line(60).nullable(), retail: Money.nullable(), wholesale: Money.nullable(),
  size: line(12).nullable().optional(), colour: line(24).nullable().optional(),
});
const purchaseSchema = z.strictObject({
  request_id: requestId, person_id: z.string().uuid(), bill_no: line(40).nullable(), date: day,
  items: z.array(z.strictObject({
    product_id: z.string().uuid().nullable(), new_product: newProduct.nullable(), qty: Qty, unit, cost: Money, discount: Money.nullable(), expiry: day.nullable(),
  })).min(1).max(200),
  extra_cost: Money.nullable(), tax: Money.nullable(), paid: Money.nullable(), method: z.enum(METHODS).nullable(), file_id: z.string().uuid().nullable(),
});
const returnSchema = z.strictObject({
  request_id: requestId, items: z.array(z.strictObject({ product_id: z.string().uuid(), qty: Qty, unit })).min(1).max(200), note, date: day,
});
const cancelSchema = z.strictObject({ request_id: requestId, reason: line(200), date: day });
const paymentSchema = z.strictObject({ request_id: requestId, amount: Money, method: z.enum(METHODS), date: day, note });
const suppliersSchema = z.strictObject({ query: z.string().max(100).default(""), owing: z.enum(["true", "false"]).default("false"), ...lists });
const ledgerSchema = z.strictObject({ from: day.optional(), to: day.optional(), timezone: z.string().max(60).optional() });
const supplierSchema = z.strictObject({ request_id: requestId, name: line(80), phone: line(30).nullable(), date: day });
const newSupplierSchema = supplierSchema.extend({ opening_balance: Money.nullable() });
const editSchema = supplierSchema.extend({ rev: z.number().int().positive() });

export function purchaseRoutes(app: FastifyInstance, door: Door): void {
  const { deps, enter } = door;

  /** Only the card with its figures and warnings: the person looks at it and presses Save, which is its Allow. */
  async function card<K extends DraftKind>({ shop, mine }: Entry, reply: FastifyReply, kind: K, id: string, input: Inputs[K]) {
    const made = await new Cards(shop, mine, deps.files()).prepare(kind, input, { chatId: null, answerId: null, id });
    return isProblem(made) ? refuse(reply, made) : { card: made.draft };
  }

  app.get("/business/purchases", async (request) => {
    const { shop } = await enter(request, BOOKS);
    const { person, ...query } = parse(purchasesSchema, request.query);
    return shop.purchases({ ...query, person: person ?? null });
  });

  /** Accounts have no page of products, but they pick products for a bill. */
  app.get("/business/purchases/products", async (request) => {
    const { shop, mine } = await enter(request, BOOKS);
    const { query } = parse(findSchema, request.query);
    const { rows } = await shop.findProducts(query.trim(), 6);
    if (!mine.shop.sections.includes("variants")) return { rows };
    // one row for all sizes and colours of a product
    const ids = rows.flatMap((row) => row.style_id ?? []);
    const styles = new Map((ids.length === 0 ? [] : await shop.styles(ids)).map((style) => [style.id, shownStyle(style)]));
    return { rows: rows.map((row) => (row.style_id === undefined ? row : (styles.get(row.style_id) ?? row))) };
  });

  app.get("/business/purchases/:no", async (request) => {
    const { shop } = await enter(request, BOOKS);
    return shop.purchase(parseId(noSchema, request.params).no);
  });

  app.get("/business/purchases/:no/photo", async (request, reply) => {
    const { shop } = await enter(request, BOOKS);
    const photo = await shop.purchasePhoto(parseId(noSchema, request.params).no);
    return reply.header("content-type", photo.mime).header("x-content-type-options", "nosniff").send(await deps.files().download(photo.path));
  });

  app.post("/business/purchases", async (request, reply) => {
    const entry = await enter(request, BOOKS);
    const { request_id, ...input } = parse(purchaseSchema, request.body);
    return card(entry, reply, "purchase", request_id, input);
  });

  app.post("/business/purchases/:no/return", async (request, reply) => {
    const entry = await enter(request, BOOKS);
    const { no } = parseId(noSchema, request.params);
    const { body: { request_id, ...input }, chosen } = parseStock(returnSchema, request.body);
    return card(entry, reply, "purchase_return", request_id, { purchase_no: no, ...input, items: input.items.map(chosen) });
  });

  app.post("/business/purchases/:no/cancel", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { no } = parseId(noSchema, request.params);
    const { request_id, ...input } = parse(cancelSchema, request.body);
    return card(entry, reply, "purchase_cancel", request_id, { purchase_no: no, ...input });
  });

  app.get("/business/suppliers", async (request) => {
    const { shop } = await enter(request, BOOKS);
    const { query, owing, limit, offset } = parse(suppliersSchema, request.query);
    return shop.suppliers(query.trim() || null, owing === "true", limit, offset);
  });

  app.get("/business/suppliers/:id/ledger", async (request) => {
    const { shop, mine } = await enter(request, BOOKS);
    const { id } = parseId(idSchema, request.params);
    const { from, to, timezone } = parse(ledgerSchema, request.query);
    const zone = zoneOf(timezone, mine.shop.currency);
    return shop.supplierLedger(id, from ?? dayIn(zone, new Date(Date.now() - 90 * 86_400_000)), to ?? dayIn(zone, new Date()), 200);
  });

  app.post("/business/suppliers", async (request, reply) => {
    const { shop, mine } = await enter(request, BOOKS);
    const { request_id, ...input } = parse(newSupplierSchema, request.body);
    const saved = await new Cards(shop, mine, deps.files()).saveForm("supplier", { person_id: null, ...input }, request_id);
    return isProblem(saved) ? refuse(reply, saved) : saved;
  });

  app.put("/business/suppliers/:id", async (request, reply) => {
    const { shop, mine } = await enter(request, BOOKS);
    const { id } = parseId(idSchema, request.params);
    const { request_id, rev, ...input } = parse(editSchema, request.body);
    const saved = await new Cards(shop, mine, deps.files()).saveForm("supplier", { person_id: id, opening_balance: null, ...input }, request_id, { full: true, rev });
    return isProblem(saved) ? refuse(reply, saved) : saved;
  });

  app.post("/business/suppliers/:id/payment", async (request, reply) => {
    const entry = await enter(request, BOOKS);
    const { id } = parseId(idSchema, request.params);
    const { request_id, ...input } = parse(paymentSchema, request.body);
    return card(entry, reply, "supplier_payment", request_id, { person_id: id, ...input });
  });
}
