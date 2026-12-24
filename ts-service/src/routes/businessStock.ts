import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { Cards } from "../business/drafts.js";
import { exportProducts } from "../business/export.js";
import { Money, Qty, REASONS, type Inputs } from "../business/inputs.js";
import { isProblem, type Problem } from "../business/problems.js";
import { dayIn, isDay, zoneOf } from "../business/rules/dates.js";
import { ROLES, type Role } from "../business/rules/roles.js";
import type { DraftKind } from "../business/store.js";
import type { Extra } from "../business/workOut.js";
import { salesToday } from "../business/tools/reading.js";
import { attention, historyTable, overviewTiles } from "../business/views.js";
import { XLSX_MIME } from "../tools/fileSupport.js";
import { idSchema, line, parse, parseId, type Door, type Entry } from "./businessDoor.js";

/** Products and stock on the screens. No model: the checks and the SQL of the cards. */

const HEADS: readonly Role[] = ["owner", "manager"];
const SELLERS: readonly Role[] = ["owner", "manager", "salesman"];

const listSchema = z.strictObject({
  filter: z.enum(["all", "low", "out"]).default("all"),
  query: z.string().max(100).default(""),
  category: z.string().max(60).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});
const unitName = line(30);
/** The id is made when the form opens: pressing Save twice saves once. */
const requestId = z.string().uuid();
const productSchema = z.strictObject({
  request_id: requestId,
  name: line(120),
  category: line(60).nullable(),
  base_unit: unitName,
  units: z.array(z.strictObject({ name: unitName, contains: Qty })).max(10),
  nicknames: z.array(line(80)).max(20),
  low_stock_at: z.number().min(0).max(1_000_000).nullable(),
  retail: Money.nullable(),
  wholesale: Money.nullable(),
});
const newProductSchema = productSchema.extend({
  opening: z.strictObject({ qty: Qty, unit: unitName, cost: Money.nullable() }).nullable(),
});
const editSchema = productSchema.extend({ rev: z.number().int().positive() });
const stockSchema = z.strictObject({
  request_id: requestId, change: Qty, unit: unitName, reason: z.enum(REASONS), cost: Money.nullable(), note: line(300).nullable(),
});
const countSchema = z.strictObject({ request_id: requestId, counted: z.number().min(0).max(1_000_000), unit: unitName });
const archiveSchema = z.strictObject({ request_id: requestId });
const heading = z.string().min(1).max(80);
const importSchema = z.strictObject({
  request_id: requestId,
  file_id: z.string().uuid(),
  columns: z.strictObject({
    name: heading, category: heading.nullable(), unit: heading.nullable(), qty: heading.nullable(),
    cost: heading.nullable(), retail: heading.nullable(), wholesale: heading.nullable(),
  }),
});
const day = z.string().refine(isDay);
const historySchema = z.strictObject({ from: day.optional(), to: day.optional(), timezone: z.string().max(60).optional() });
const zoneSchema = z.strictObject({ timezone: z.string().max(60).optional() });

/** The sentence is for the person at the form; `next` was only for the model. */
export const refuse = (reply: FastifyReply, { problem, say }: Problem) =>
  reply.code(problem === "not_found" ? 404 : problem === "not_allowed" ? 403 : 409).send({ error: problem, say });

export function stockRoutes(app: FastifyInstance, door: Door): void {
  const { deps, enter } = door;

  async function save<K extends DraftKind>(entry: Entry, reply: FastifyReply, kind: K, id: string, input: Inputs[K], extra: Extra = {}) {
    const saved = await new Cards(entry.shop, entry.mine, deps.files()).saveForm(kind, input, id, extra);
    return isProblem(saved) ? refuse(reply, saved) : saved;
  }

  app.get("/business/overview", async (request) => {
    const { shop, mine } = await enter(request, ROLES);
    const { timezone } = parse(zoneSchema, request.query);
    const [{ stock }, sold] = await Promise.all([shop.overview(), salesToday({ shop, mine }, dayIn(zoneOf(timezone, mine.shop.currency), new Date()))]);
    if (stock === null) return { tiles: sold.tiles, attention: [], products: null, low: 0 };
    return { tiles: [...sold.tiles, ...overviewTiles(stock, mine.shop.currency)], attention: attention(stock), products: stock.products, low: stock.low };
  });

  app.get("/business/products", async (request) => {
    const { shop } = await enter(request, SELLERS);
    const { filter, query, category, limit, offset } = parse(listSchema, request.query);
    return shop.listProducts({ filter, query: query.trim() || null, category: category ?? null, limit, offset });
  });

  app.get("/business/products/export", async (request, reply) => {
    const { shop, mine } = await enter(request, SELLERS);
    const { timezone } = parse(zoneSchema, request.query);
    const { rows } = await shop.listProducts({ filter: "all", query: null, category: null, limit: 5000, offset: 0 });
    const today = dayIn(zoneOf(timezone, mine.shop.currency), new Date());
    return reply.header("content-type", XLSX_MIME)
      .header("content-disposition", `attachment; filename="products-${today}.xlsx"`)
      .send(await exportProducts(mine.shop, rows, today));
  });

  app.get("/business/products/:id/history", async (request) => {
    const { shop, mine } = await enter(request, HEADS);
    const { id } = parseId(idSchema, request.params);
    const query = parse(historySchema, request.query);
    const zone = zoneOf(query.timezone, mine.shop.currency);
    const to = query.to ?? dayIn(zone, new Date());
    const from = query.from ?? dayIn(zone, new Date(Date.now() - 90 * 86_400_000));
    return historyTable(await shop.stockHistory(id, from, to, zone, 50), zone, "");
  });

  app.post("/business/products", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { request_id, ...body } = parse(newProductSchema, request.body);
    return save(entry, reply, "product", request_id, { product_id: null, ...body }, { full: true });
  });

  app.put("/business/products/:id", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { id } = parseId(idSchema, request.params);
    const { request_id, rev, ...body } = parse(editSchema, request.body);
    return save(entry, reply, "product", request_id, { product_id: id, opening: null, ...body }, { full: true, rev });
  });

  app.post("/business/products/:id/stock", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { id } = parseId(idSchema, request.params);
    const { request_id, ...body } = parse(stockSchema, request.body);
    return save(entry, reply, "adjust", request_id, { product_id: id, ...body });
  });

  app.post("/business/products/:id/count", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { id } = parseId(idSchema, request.params);
    const { request_id, counted, unit } = parse(countSchema, request.body);
    return save(entry, reply, "count", request_id, { items: [{ product_id: id, counted, unit }] });
  });

  app.post("/business/products/:id/archive", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { id } = parseId(idSchema, request.params);
    return save(entry, reply, "archive", parse(archiveSchema, request.body).request_id, { product_id: id });
  });

  /** Only the card: the person looks at it and presses Save, which is its Allow. */
  app.post("/business/products/import", async (request, reply) => {
    const { shop, mine } = await enter(request, HEADS);
    const { request_id, ...input } = parse(importSchema, request.body);
    const card = await new Cards(shop, mine, deps.files()).prepare("import", input, { chatId: null, answerId: null, id: request_id });
    return isProblem(card) ? refuse(reply, card) : { card: card.draft };
  });
}
