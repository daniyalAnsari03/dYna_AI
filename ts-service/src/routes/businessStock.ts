import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { Cards } from "../business/drafts.js";
import { exportProducts } from "../business/export.js";
import { Money, Qty, REASONS, type Inputs } from "../business/inputs.js";
import { isProblem, type Problem } from "../business/problems.js";
import { shownSet } from "../business/setWork.js";
import { dayIn, isDay, zoneOf } from "../business/rules/dates.js";
import { ROLES, type Role } from "../business/rules/roles.js";
import type { DraftKind, Style } from "../business/store.js";
import type { Extra } from "../business/workOut.js";
import { salesToday } from "../business/tools/reading.js";
import { stylePrices } from "../business/styleWork.js";
import { attention, historyTable, overviewTiles, styleHistoryTable } from "../business/views.js";
import { XLSX_MIME } from "../tools/fileSupport.js";
import { idSchema, line, parse, parseStock, parseId, Refused, type Door, type Entry } from "./businessDoor.js";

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
const thaansSchema = z.strictObject({
  request_id: requestId, again: z.boolean(), items: z.array(z.strictObject({
    product_id: z.string().uuid(), which: z.enum(["old", "new"]).nullable(), rate: Money.nullable(), each: Qty.nullable(), thaans: z.array(Qty).max(500).nullable(),
  })).min(1).max(100),
});
const buyPriceSchema = z.strictObject({
  request_id: requestId, items: z.array(z.strictObject({ product_id: z.string().uuid(), price: Money, which: z.enum(["old", "new", "all"]).nullable(), rate: Money.nullable() })).min(1).max(100),
});
/** missing: as it is; empty: take it away */
const description = z.string().max(500).optional();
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
  description,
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
const setSchema = z.strictObject({
  request_id: requestId, name: line(80), retail: Money.nullable(), wholesale: Money.nullable(),
  items: z.array(z.strictObject({
    style_id: z.string().uuid().nullable(), product_id: z.string().uuid().nullable(), size: line(12).nullable(), colour: line(24).nullable(), qty: Qty, unit: unitName,
  }).refine((item) => (item.style_id === null) !== (item.product_id === null))).min(1).max(60),
});
const editSetSchema = setSchema.extend({ rev: z.number().int().positive() });
const heading = z.string().min(1).max(80);
const importSchema = z.strictObject({
  request_id: requestId,
  file_id: z.string().uuid(),
  columns: z.strictObject({
    name: heading, category: heading.nullable(), unit: heading.nullable(), qty: heading.nullable(),
    cost: heading.nullable(), retail: heading.nullable(), wholesale: heading.nullable(),
    size: heading.nullable().optional(), colour: heading.nullable().optional(),
  }),
});
const day = z.string().refine(isDay);
const historySchema = z.strictObject({ from: day.optional(), to: day.optional(), timezone: z.string().max(60).optional() });
const zoneSchema = z.strictObject({ timezone: z.string().max(60).optional() });

const part = { size: line(12).nullable(), colour: line(24).nullable() };
const styleSchema = z.strictObject({
  request_id: requestId,
  name: line(80),
  category: line(60).nullable(),
  base_unit: unitName,
  units: z.array(z.strictObject({ name: unitName, contains: Qty })).max(10),
  sizes: z.array(line(12)).max(20),
  colours: z.array(line(24)).max(30),
  retail: Money.nullable(),
  wholesale: Money.nullable(),
  size_prices: z.array(z.strictObject({ size: line(12), retail: Money.nullable(), wholesale: Money.nullable() })).max(20),
  low_stock_at: z.number().min(0).max(1_000_000).nullable(),
  description,
});
const newStyleSchema = styleSchema.extend({
  opening: z.strictObject({ cells: z.array(z.strictObject({ ...part, qty: Qty })).min(1).max(200), unit: unitName, cost: Money.nullable() }).nullable(),
});
const editStyleSchema = styleSchema.extend({ rev: z.number().int().positive() });
const cells = <T extends z.ZodType>(amount: T) => z.array(z.strictObject({ product_id: z.string().uuid(), amount })).min(1).max(200);
const styleStockSchema = z.strictObject({
  request_id: requestId, items: cells(Qty), unit: unitName, reason: z.enum(REASONS), cost: Money.nullable(), note: line(300).nullable(),
});
const styleCountSchema = z.strictObject({ request_id: requestId, items: cells(z.number().min(0).max(1_000_000)), unit: unitName });

/** A style as the page gets it: with its one price and the sizes that cost something else. */
export const shownStyle = (style: Style) => ({ ...style, ...stylePrices(style) });

/** The sentence is for the person at the form; `next` was only for the model. */
/** Sales below the normal price and open questions, for whoever looks after them. */
async function toCheck({ shop, mine }: Pick<Entry, "shop" | "mine">): Promise<{ checks?: number; asks?: number }> {
  if (!HEADS.includes(mine.me.role)) return {};
  // without the price check only udhaar above a limit can wait for an OK
  if (!mine.shop.sections.includes("watch")) {
    const { rows } = await shop.asks();
    return rows.length === 0 ? {} : { asks: rows.length };
  }
  const [{ open }, { rows }] = await Promise.all([shop.checks({ state: "open", member: null, from: null, to: null, no: null, zone: "UTC", limit: 1, offset: 0 }), shop.asks()]);
  return { checks: open, asks: rows.length };
}

export const refuse = (reply: FastifyReply, { problem, say, about }: Problem) =>
  reply.code(problem === "not_found" ? 404 : problem === "not_allowed" ? 403 : 409).send({ error: problem, say, ...(about === undefined ? {} : { about }) });

export function stockRoutes(app: FastifyInstance, door: Door): void {
  const { deps, enter } = door;

  async function save<K extends DraftKind>(entry: Entry, reply: FastifyReply, kind: K, id: string, input: Inputs[K], extra: Extra = {}) {
    const saved = await new Cards(entry.shop, entry.mine, deps.files()).saveForm(kind, input, id, extra);
    return isProblem(saved) ? refuse(reply, saved) : saved;
  }

  app.get("/business/overview", async (request) => {
    const { shop, mine } = await enter(request, ROLES);
    const { timezone } = parse(zoneSchema, request.query);
    const [{ stock }, sold, watch] = await Promise.all([shop.overview(), salesToday({ shop, mine }, dayIn(zoneOf(timezone, mine.shop.currency), new Date())), toCheck({ shop, mine })]);
    if (stock === null) return { tiles: sold.tiles, attention: [], products: null, low: 0, ...watch };
    return { tiles: [...sold.tiles, ...overviewTiles(stock, mine.shop.currency)], attention: attention(stock), products: stock.products, low: stock.low, ...watch };
  });

  app.get("/business/products", async (request) => {
    const { shop } = await enter(request, SELLERS);
    const { filter, query, category, limit, offset } = parse(listSchema, request.query);
    return shop.listProducts({ filter, query: query.trim() || null, category: category ?? null, limit, offset });
  });

  async function card<K extends DraftKind>({ shop, mine }: Entry, reply: FastifyReply, kind: K, id: string, input: Inputs[K]) {
    const made = await new Cards(shop, mine, deps.files()).prepare(kind, input, { chatId: null, answerId: null, id });
    return isProblem(made) ? refuse(reply, made) : { card: made.draft };
  }

  /** Every purchase rate in stock with its thaans, and what open orders hold; of one product or of all its colours. */
  app.get("/business/stock/:id", async (request) => {
    const { shop, mine } = await enter(request, SELLERS);
    const { id } = parseId(idSchema, request.params);
    const [style] = mine.shop.sections.includes("variants") ? await shop.styles([id]) : [];
    const parts = await shop.parts(style === undefined ? [id] : style.rows.map((row) => row.id));
    if (Object.keys(parts).length === 0) throw new Refused(404, "not_found");
    return { parts };
  });

  /** Only the card: today's stock is never divided or priced without the Save of the person. */
  app.post("/business/thaans", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { request_id, ...input } = parse(thaansSchema, request.body);
    return card(entry, reply, "thaans", request_id, input);
  });

  app.post("/business/purchase-rates", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { request_id, ...input } = parse(buyPriceSchema, request.body);
    return card(entry, reply, "buy_price", request_id, input);
  });

  // ---- one product in sizes and colours

  /** Only a shop that uses sizes and colours has them; everything else stays as it was. */
  const styled = async (request: Parameters<typeof enter>[0], roles: readonly Role[]): Promise<Entry> => {
    const entry = await enter(request, roles);
    if (!entry.mine.shop.sections.includes("variants")) throw new Refused(409, "not_in_use");
    return entry;
  };
  /** Only rows of this one style may be written through its address. */
  const rowsOf = async ({ shop }: Entry, id: string, items: readonly { product_id: string }[]): Promise<Style> => {
    const [style] = await shop.styles([id]);
    if (style === undefined || !items.every((item) => style.rows.some((row) => row.id === item.product_id))) throw new Refused(404, "not_found");
    return style;
  };

  app.get("/business/goods", async (request) => {
    const { shop } = await styled(request, SELLERS);
    const { filter, query, category, limit, offset } = parse(listSchema, request.query);
    const page = await shop.goods({ filter, query: query.trim() || null, category: category ?? null, limit, offset });
    return { ...page, rows: (await shop.withRates(page.rows)).map((row) => ("rows" in row ? shownStyle(row) : row)) };
  });

  app.get("/business/sets", async (request) => ({ rows: (await (await styled(request, SELLERS)).shop.sets()).map(shownSet) }));

  app.post("/business/sets", async (request, reply) => {
    const entry = await styled(request, HEADS);
    const { request_id, ...body } = parse(setSchema, request.body);
    return save(entry, reply, "set", request_id, { set_id: null, ...body });
  });

  app.put("/business/sets/:id", async (request, reply) => {
    const entry = await styled(request, HEADS);
    const { id } = parseId(idSchema, request.params);
    const { request_id, rev, ...body } = parse(editSetSchema, request.body);
    return save(entry, reply, "set", request_id, { set_id: id, ...body }, { rev });
  });

  app.post("/business/sets/:id/archive", async (request, reply) => {
    const entry = await styled(request, HEADS);
    const { id } = parseId(idSchema, request.params);
    const { request_id } = parse(archiveSchema, request.body);
    return save(entry, reply, "set", request_id, { set_id: id, name: "", retail: null, wholesale: null, items: [], remove: true });
  });

  app.get("/business/styles/words", async (request) => (await styled(request, ROLES)).shop.styleWords());

  app.get("/business/styles/:id", async (request) => {
    const { shop } = await styled(request, SELLERS);
    const [style] = await shop.styles([parseId(idSchema, request.params).id]);
    if (style === undefined) throw new Refused(404, "not_found");
    return shownStyle(style);
  });

  app.get("/business/styles/:id/history", async (request) => {
    const { shop, mine } = await styled(request, HEADS);
    const { id } = parseId(idSchema, request.params);
    const { timezone } = parse(zoneSchema, request.query);
    const zone = zoneOf(timezone, mine.shop.currency);
    return styleHistoryTable(await shop.styleHistory(id, dayIn(zone, new Date(Date.now() - 90 * 86_400_000)), dayIn(zone, new Date()), zone, 50), zone);
  });

  app.post("/business/styles", async (request, reply) => {
    const entry = await styled(request, HEADS);
    const { request_id, opening, ...body } = parse(newStyleSchema, request.body);
    return save(entry, reply, "style", request_id, { style_id: null, ...body, opening: opening === null ? null : { each: null, ...opening } }, { full: true });
  });

  app.put("/business/styles/:id", async (request, reply) => {
    const entry = await styled(request, HEADS);
    const { id } = parseId(idSchema, request.params);
    const { request_id, rev, ...body } = parse(editStyleSchema, request.body);
    return save(entry, reply, "style", request_id, { style_id: id, ...body, opening: null }, { full: true, rev });
  });

  app.post("/business/styles/:id/stock", async (request, reply) => {
    const entry = await styled(request, HEADS);
    const { id } = parseId(idSchema, request.params);
    const { body: { request_id, items, unit, ...body }, chosen } = parseStock(styleStockSchema, request.body);
    await rowsOf(entry, id, items);
    const list = items.map(({ product_id, amount }) => chosen({ product_id, change: amount, unit }));
    return save(entry, reply, "adjust", request_id, { ...list[0]!, ...body, items: list });
  });

  app.post("/business/styles/:id/count", async (request, reply) => {
    const entry = await styled(request, HEADS);
    const { id } = parseId(idSchema, request.params);
    const { body: { request_id, items, unit }, chosen } = parseStock(styleCountSchema, request.body);
    await rowsOf(entry, id, items);
    return save(entry, reply, "count", request_id, { items: items.map(({ product_id, amount }) => chosen({ product_id, counted: amount, unit })) });
  });

  app.post("/business/styles/:id/archive", async (request, reply) => {
    const entry = await styled(request, HEADS);
    const { id } = parseId(idSchema, request.params);
    return save(entry, reply, "archive", parse(archiveSchema, request.body).request_id, { product_id: id, style: true });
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
    const { body: { request_id, ...body }, chosen } = parseStock(stockSchema, request.body);
    return save(entry, reply, "adjust", request_id, chosen({ product_id: id, ...body }));
  });

  app.post("/business/products/:id/count", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { id } = parseId(idSchema, request.params);
    const { body: { request_id, counted, unit }, chosen } = parseStock(countSchema, request.body);
    return save(entry, reply, "count", request_id, { items: [chosen({ product_id: id, counted, unit })] });
  });

  app.post("/business/products/:id/archive", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { id } = parseId(idSchema, request.params);
    return save(entry, reply, "archive", parse(archiveSchema, request.body).request_id, { product_id: id });
  });

  /** Only the card: the person looks at it and presses Save, which is its Allow. */
  app.post("/business/products/import", async (request, reply) => {
    const { shop, mine } = await enter(request, HEADS);
    const { request_id, file_id, columns: { size, colour, ...plain } } = parse(importSchema, request.body);
    const input = { file_id, columns: mine.shop.sections.includes("variants") ? { ...plain, size, colour } : plain };
    const card = await new Cards(shop, mine, deps.files()).prepare("import", input, { chatId: null, answerId: null, id: request_id });
    return isProblem(card) ? refuse(reply, card) : { card: card.draft };
  });
}
