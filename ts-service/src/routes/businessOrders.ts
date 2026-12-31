import { shortFor } from "../business/orderWork.js";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { drawOrder } from "../business/bill.js";
import { Cards } from "../business/drafts.js";
import { METHODS, Money, Qty, type Inputs } from "../business/inputs.js";
import { offered, offeredSets, openOffer } from "../business/offer.js";
import { isProblem } from "../business/problems.js";
import { dayIn, isDay, zoneOf } from "../business/rules/dates.js";
import type { Role } from "../business/rules/roles.js";
import type { DraftKind } from "../business/store.js";
import { PDF_MIME } from "../tools/fileSupport.js";
import { idSchema, line, parse, parseStock, parseId, type Door, type Entry } from "./businessDoor.js";
import { setsSchema } from "./businessSales.js";
import { refuse } from "./businessStock.js";

/** Orders, quotations, price lists and areas on the screens. No model: the checks, the cards and the SQL of the chat. */

const HEADS: readonly Role[] = ["owner", "manager"];
const SELLERS: readonly Role[] = ["owner", "manager", "salesman"];

const day = z.string().refine(isDay);
const requestId = z.string().uuid();
const KINDS = z.enum(["order", "quotation"]);
const listSchema = z.strictObject({
  kind: KINDS, state: z.enum(["open", "delivered", "cancelled", "all"]).default("all"), person: z.string().uuid().optional(), timezone: z.string().max(60).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});
const oneSchema = z.object({ kind: KINDS, no: z.coerce.number().int().positive().max(2_000_000_000) });
const items = z.array(z.strictObject({ product_id: z.string().uuid(), qty: Qty, unit: line(30), price: Money.nullable(), discount: Money.nullable() })).max(200);
const newSchema = z.strictObject({
  request_id: requestId, kind: KINDS, person_id: z.string().uuid().nullable(), price_kind: z.enum(["retail", "wholesale"]), items, sets: setsSchema.optional(),
  for_day: day.nullable(), date: day, note: line(300).nullable(),
  /** the customer said yes to this price offer: its lines keep the prices of the offer */
  from_quotation: z.number().int().positive().max(2_000_000_000).optional(),
}).refine(({ kind, person_id }) => kind === "quotation" || person_id !== null);
const statusSchema = z.strictObject({
  request_id: requestId, status: z.enum(["delivered", "cancelled"]), paid: Money.nullable(), method: z.enum(METHODS).nullable(), date: day,
  price_kind: z.enum(["retail","wholesale"]).optional(),
  link_sale_no: z.number().int().positive().max(2_000_000_000).optional(),
});
const rateChange = z.strictObject({
  draft: requestId, hash: z.string().length(64), rate: z.enum(["retail","wholesale"]),
});
const ratesSchema = z.strictObject({
  request_id: requestId, list_id: z.string().uuid().nullable(), rev: z.number().int().positive().nullable(), name: line(60), remove: z.boolean().default(false),
  person_ids: z.array(z.string().uuid()).max(200), items: z.array(z.strictObject({ product_id: z.string().uuid(), price: Money })).max(500),
});
const areaSchema = z.strictObject({ request_id: requestId, from: line(60).nullable(), name: line(60), seller_id: z.string().uuid().nullable() });

export function orderRoutes(app: FastifyInstance, door: Door): void {
  const { deps, enter } = door;

  /** Only the card with its figures and warnings: the person looks at it and presses Save, which is its Allow. */
  async function card<K extends DraftKind>({ shop, mine }: Entry, reply: FastifyReply, kind: K, id: string, input: Inputs[K]) {
    const made = await new Cards(shop, mine, deps.files()).prepare(kind, input, { chatId: null, answerId: null, id });
    return isProblem(made) ? refuse(reply, made) : { card: made.draft };
  }

  app.get("/business/orders", async (request) => {
    const { shop, mine } = await enter(request, SELLERS);
    const { person, timezone, ...query } = parse(listSchema, request.query);
    return shop.orders({ ...query, person: person ?? null, today: dayIn(zoneOf(timezone, mine.shop.currency), new Date()) });
  });

  app.get("/business/orders/:kind/:no", async (request) => {
    const { shop, mine } = await enter(request, SELLERS);
    const { kind, no } = parseId(oneSchema, request.params);
    const order = await shop.order(kind, no);
    // who can deliver it sees before pressing anything what is not there
    if (kind !== "order" || order.state !== "open" || !HEADS.includes(mine.me.role)) return order;
    return { ...order, short: shortFor(order.items, await shop.products([...new Set(order.items.map((line) => line.product_id))])) };
  });

  app.get("/business/orders/:kind/:no/paper", async (request, reply) => {
    const { shop, mine } = await enter(request, SELLERS);
    const { kind, no } = parseId(oneSchema, request.params);
    const order = await shop.order(kind, no);
    return reply.header("content-type", PDF_MIME)
      .header("content-disposition", `attachment; filename="${kind}-${order.no}.pdf"`)
      .send(await drawOrder(mine.shop, order));
  });

  app.post("/business/orders", async (request, reply) => {
    const entry = await enter(request, SELLERS);
    const { request_id, kind, person_id, for_day, from_quotation, ...input } = parse(newSchema, request.body);
    if (from_quotation !== undefined) {
      const old = await openOffer(entry.shop, from_quotation, person_id);
      if (isProblem(old)) return refuse(reply, old);
      // the other rate was chosen: then the rates of today count
      if (old.price_kind === input.price_kind) Object.assign(input, { items: offered(old, input.items), ...(input.sets === undefined ? {} : { sets: offeredSets(old, input.sets) }) });
    }
    return kind === "order"
      ? card(entry, reply, "order", request_id, { ...input, person_id: person_id!, deliver_on: for_day })
      : card(entry, reply, "quotation", request_id, { ...input, person_id, valid_until: for_day });
  });

  app.post("/business/orders/order/:no/status", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { no } = parseId(oneSchema, { kind: "order", ...(request.params as object) });
    // A rate click replaces an open card. Never accept products, money or a chat id from this request.
    const edit = rateChange.safeParse(request.body);
    if (edit.success) {
      const { draft, hash, rate } = edit.data;
      const old = await entry.shop.draft(draft);
      const data = old.input as Inputs["order_status"];
      if (old.kind !== "order_status" || old.state !== "open" || old.hash !== hash ||
          data.status !== "delivered" || data.order_no !== no || data.link_sale_no != null) {
        return reply.code(409).send({ error: "card_differs", say: "This card is no longer current. Check the order again." });
      }
      const made = await new Cards(entry.shop, entry.mine, deps.files()).prepare("order_status",
        { ...data, price_kind: rate }, { chatId: old.chat_id, answerId: old.message_id, replaces: old.id });
      return isProblem(made) ? refuse(reply, made) : { card: made.draft };
    }
    const { body: { request_id, ...input }, choices } = parseStock(statusSchema, request.body);
    if (input.link_sale_no != null && (input.status !== "delivered" || input.paid !== 0 || input.price_kind || input.method || choices.length)) {
      return reply.code(400).send({ error: "invalid_request", say: "Linking a bill cannot take a payment or change goods." });
    }
    return card(entry, reply, "order_status", request_id, { order_no: no, ...input, stock: choices });
  });

  app.get("/business/rates", async (request) => {
    const { shop } = await enter(request, SELLERS);
    return shop.rateLists();
  });

  app.get("/business/rates/:id", async (request) => {
    const { shop } = await enter(request, SELLERS);
    return shop.rateList(parseId(idSchema, request.params).id);
  });

  app.post("/business/rates", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { request_id, ...input } = parse(ratesSchema, request.body);
    return card(entry, reply, "rate_list", request_id, { ...input, full: true });
  });

  app.get("/business/areas", async (request) => {
    const { shop } = await enter(request, HEADS);
    return shop.areas();
  });

  app.post("/business/areas", async (request, reply) => {
    const { shop, mine } = await enter(request, HEADS);
    const { request_id, ...input } = parse(areaSchema, request.body);
    const saved = await new Cards(shop, mine, deps.files()).saveForm("area", input, request_id);
    return isProblem(saved) ? refuse(reply, saved) : saved;
  });
}
