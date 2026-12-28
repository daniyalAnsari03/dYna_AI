import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { Cards } from "../business/drafts.js";
import { METHODS, Money, Qty, type Inputs } from "../business/inputs.js";
import { isProblem } from "../business/problems.js";
import { dayIn, isDay, isMonth, monthDays, zoneOf } from "../business/rules/dates.js";
import type { Role } from "../business/rules/roles.js";
import { BusinessProblem, type DraftKind, type Mine } from "../business/store.js";
import { SOON } from "../business/tools/reading.js";
import { idSchema, line, parse, parseStock, parseId, type Door, type Entry } from "./businessDoor.js";
import { refuse } from "./businessStock.js";

/** Places of goods, expiry, staff, attendance, salary and GST on the screens. No model: the checks, the cards and the SQL of the chat. */

const HEADS: readonly Role[] = ["owner", "manager"];
const BOOKS: readonly Role[] = ["owner", "manager", "accounts"];
const SELLERS: readonly Role[] = ["owner", "manager", "salesman"];

const day = z.string().refine(isDay);
const month = z.string().refine(isMonth);
const id = z.string().uuid();
const zone = z.string().max(60).optional();
const page = { limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).max(1_000_000).default(0) };

const movesSchema = z.strictObject(page);
const goodsSchema = z.strictObject({ ...page, query: z.string().max(100).default("") });
const placeSchema = z.strictObject({ request_id: id, warehouse_id: id.nullable(), name: line(60), remove: z.boolean().default(false) });
const transferSchema = z.strictObject({ request_id: id, product_id: id, qty: Qty, unit: line(30), from_id: id, to_id: id });
const expirySchema = z.strictObject({ ...page, days: z.coerce.number().int().min(0).max(1000).default(SOON), timezone: zone });
const staffSchema = z.strictObject({ from: day, to: day, timezone: zone }).refine(({ from, to }) => from <= to);
const personSchema = z.strictObject({
  request_id: id, employee_id: id.nullable(), rev: z.number().int().positive().nullable(), name: line(80), phone: line(30).nullable(), job: line(60).nullable(),
  salary: Money.positive(), started_on: day, left_on: day.nullable(),
}).refine(({ employee_id, rev }) => (employee_id === null) === (rev === null));
const attendanceSchema = z.strictObject({
  request_id: id, date: day, items: z.array(z.strictObject({ employee_id: id, state: z.enum(["present", "absent", "half", "leave"]) })).min(1).max(300),
});
const method = z.enum(METHODS);
const advanceSchema = z.strictObject({ request_id: id, amount: Money.positive(), method, date: day, note: line(200).nullable() });
const monthSchema = z.strictObject({ month, timezone: zone });
const salarySchema = z.strictObject({ request_id: id, month, bonus: Money.nullable(), method, date: day,
  cut: z.strictObject({ how: z.enum(["days", "none", "own"]), amount: Money.nullable() }).refine(({ how, amount }) => (how === "own") === (amount !== null)).optional(),
});
const cancelSchema = z.strictObject({ request_id: id, month, reason: line(200) });
const taxSchema = z.strictObject({ request_id: id, rate: z.number().positive().max(100).nullable(), tax_no: line(40).nullable(), rev: z.number().int().min(0) });

const today = (mine: Mine, timezone: string | undefined) => dayIn(zoneOf(timezone, mine.shop.currency), new Date());

export function staffRoutes(app: FastifyInstance, door: Door): void {
  const { deps, enter } = door;

  /** Only the card with its figures and warnings: the person looks at it and presses Save, which is its Allow. */
  async function card<K extends DraftKind>({ shop, mine }: Entry, reply: FastifyReply, kind: K, request: string, input: Inputs[K]) {
    const made = await new Cards(shop, mine, deps.files()).prepare(kind, input, { chatId: null, answerId: null, id: request });
    return isProblem(made) ? refuse(reply, made) : { card: made.draft };
  }
  async function save<K extends DraftKind>({ shop, mine }: Entry, reply: FastifyReply, kind: K, request: string, input: Inputs[K]) {
    const saved = await new Cards(shop, mine, deps.files()).saveForm(kind, input, request);
    return isProblem(saved) ? refuse(reply, saved) : saved;
  }

  // --------------------------------------------------------- places of goods

  app.get("/business/places", async (request) => (await enter(request, SELLERS)).shop.places());

  app.get("/business/places/moves", async (request) => {
    const { shop } = await enter(request, HEADS);
    const { limit, offset } = parse(movesSchema, request.query);
    return shop.placeMoves(limit, offset);
  });

  app.get("/business/places/:id", async (request) => {
    const { shop } = await enter(request, SELLERS);
    const place = parseId(idSchema, request.params).id;
    const { query, limit, offset } = parse(goodsSchema, request.query);
    return shop.placeStock(place, query.trim() || null, limit, offset);
  });

  app.get("/business/products/:id/places", async (request) => {
    const { shop } = await enter(request, SELLERS);
    const product = parseId(idSchema, request.params).id;
    const rows = (await shop.productPlaces([product]))[product];
    // the shop itself is always in the list of a product that is there
    if (rows === undefined) throw new BusinessProblem("not_found");
    return { rows };
  });

  app.post("/business/places", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { request_id, ...input } = parse(placeSchema, request.body);
    return save(entry, reply, "warehouse", request_id, input);
  });

  app.post("/business/places/move", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { body: { request_id, ...input }, chosen } = parseStock(transferSchema, request.body);
    return card(entry, reply, "transfer", request_id, chosen(input));
  });

  app.get("/business/expiry", async (request) => {
    const { shop, mine } = await enter(request, SELLERS);
    const { timezone, ...list } = parse(expirySchema, request.query);
    return shop.expiring({ ...list, today: today(mine, timezone), category: null });
  });

  // ------------------------------------------------------------------- staff

  app.get("/business/staff", async (request) => {
    const { shop, mine } = await enter(request, BOOKS);
    const { from, to, timezone } = parse(staffSchema, request.query);
    return shop.staff({ employee: null, from, to, today: today(mine, timezone) });
  });

  app.post("/business/staff", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { request_id, ...input } = parse(personSchema, request.body);
    return save(entry, reply, "employee", request_id, input);
  });

  app.post("/business/staff/attendance", async (request, reply) => {
    const entry = await enter(request, BOOKS);
    const { request_id, ...input } = parse(attendanceSchema, request.body);
    return save(entry, reply, "attendance", request_id, input);
  });

  app.post("/business/staff/:id/advance", async (request, reply) => {
    const entry = await enter(request, BOOKS);
    const employee_id = parseId(idSchema, request.params).id;
    const { request_id, ...input } = parse(advanceSchema, request.body);
    return card(entry, reply, "staff_advance", request_id, { employee_id, ...input });
  });

  app.get("/business/salaries", async (request) => {
    const { shop, mine } = await enter(request, BOOKS);
    const query = parse(monthSchema, request.query);
    return shop.salaries(`${query.month}-01`, today(mine, query.timezone));
  });

  app.post("/business/staff/:id/salary", async (request, reply) => {
    const entry = await enter(request, BOOKS);
    const employee_id = parseId(idSchema, request.params).id;
    const { request_id, ...input } = parse(salarySchema, request.body);
    return card(entry, reply, "salary", request_id, { employee_id, ...input });
  });

  app.post("/business/staff/:id/salary/cancel", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const employee_id = parseId(idSchema, request.params).id;
    const { request_id, ...input } = parse(cancelSchema, request.body);
    return card(entry, reply, "salary_cancel", request_id, { employee_id, ...input });
  });

  // --------------------------------------------------------------------- GST

  app.get("/business/tax", async (request) => {
    const { shop } = await enter(request, BOOKS);
    const { from, to } = monthDays(parse(monthSchema, request.query).month);
    return shop.gstReport(from, to);
  });

  app.put("/business/tax", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { request_id, ...input } = parse(taxSchema, request.body);
    return save(entry, reply, "gst", request_id, input);
  });
}
