import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { Cards } from "../business/drafts.js";
import { METHODS, Money, Qty, type Inputs } from "../business/inputs.js";
import { isProblem } from "../business/problems.js";
import { isDay } from "../business/rules/dates.js";
import type { Role } from "../business/rules/roles.js";
import type { DraftKind } from "../business/store.js";
import { line, parse, parseStock, type Choice, type Door, type Entry } from "./businessDoor.js";
import { refuse } from "./businessStock.js";

/** Goods given to show, on the screen. No model: the checks, the cards and the SQL of the chat. */

const HEADS: readonly Role[] = ["owner", "manager"];
const day = z.string().refine(isDay);
const id = z.string().uuid();
const listSchema = z.strictObject({
  state: z.enum(["open", "done", "all"]).default("open"), person: id.optional(), product: id.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});
const common = { request_id: id, date: day, note: line(300).nullable() };
const outSchema = z.strictObject({
  ...common, person_id: id.nullable(), new_name: line(80).nullable(),
  items: z.array(z.strictObject({ product_id: id, qty: Qty, unit: line(30) })).min(1).max(50),
}).refine(({ person_id, new_name }) => (person_id === null) !== (new_name === null));
const item = { given_id: id, qty: Qty.nullable(), unit: line(30).nullable() };
const backSchema = z.strictObject({ ...common, items: z.array(z.strictObject(item)).min(1).max(50) });
const soldSchema = z.strictObject({
  ...common, items: z.array(z.strictObject({ ...item, price: Money.nullable() })).min(1).max(50),
  price_kind: z.enum(["retail", "wholesale"]), bill_discount: Money.nullable(), paid: Money.nullable(), method: z.enum(METHODS).nullable(), due_on: day.nullable(),
});

export function givenRoutes(app: FastifyInstance, door: Door): void {
  const { deps, enter } = door;

  /** Only the card with its figures and warnings: the person looks at it and presses Save, which is its Allow. */
  async function card<K extends DraftKind>({ shop, mine }: Entry, reply: FastifyReply, kind: K, draft: string, input: Inputs[K]) {
    const made = await new Cards(shop, mine, deps.files()).prepare(kind, input, { chatId: null, answerId: null, id: draft });
    return isProblem(made) ? refuse(reply, made) : { card: made.draft };
  }

  /** The form knows its rows by given_id, the pressed thaans belong to a product. */
  async function withProduct<I extends { given_id: string }>({ shop }: Entry, items: I[], choices: readonly Choice[]): Promise<(I & { stock: Choice | null })[]> {
    if (choices.length === 0) return items.map((one) => ({ ...one, stock: null }));
    const { rows } = await shop.given({ state: "open", person: null, product: null, limit: 1000, offset: 0 });
    return items.map((one) => ({ ...one, stock: choices.find((choice) => choice.product_id === rows.find((row) => row.id === one.given_id)?.product_id) ?? null }));
  }

  app.get("/business/given", async (request) => {
    const { shop } = await enter(request, HEADS);
    return shop.given(parse(listSchema, request.query));
  });

  app.post("/business/given", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { body: { request_id, ...input }, chosen } = parseStock(outSchema, request.body);
    return card(entry, reply, "given_out", request_id, { ...input, items: input.items.map(chosen) });
  });

  app.post("/business/given/sold", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { body: { request_id, ...input }, choices } = parseStock(soldSchema, request.body);
    return card(entry, reply, "given_sold", request_id, { ...input, items: await withProduct(entry, input.items, choices) });
  });

  app.post("/business/given/back", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { body: { request_id, ...input }, choices } = parseStock(backSchema, request.body);
    return card(entry, reply, "given_back", request_id, { ...input, items: await withProduct(entry, input.items, choices) });
  });
}
