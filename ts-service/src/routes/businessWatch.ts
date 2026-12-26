import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { Cards, shownCard } from "../business/drafts.js";
import { isDay, zoneOf } from "../business/rules/dates.js";
import type { Role } from "../business/rules/roles.js";
import type { Mine, OpenAsk } from "../business/store.js";
import { idSchema, line, parse, parseId, type Door } from "./businessDoor.js";

/** "Malik ki nazar": sales to look at, limits, and the OK for a price above a limit. No model. */

const HEADS: readonly Role[] = ["owner", "manager"];
const SELLERS: readonly Role[] = ["owner", "manager", "salesman"];

const day = z.string().refine(isDay);
const listSchema = z.strictObject({
  state: z.enum(["open", "seen", "all"]).default("open"), member: z.string().uuid().optional(), from: day.optional(), to: day.optional(), no: z.coerce.number().int().positive().max(2_000_000_000).optional(), timezone: z.string().max(60).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});
const noSchema = z.object({ no: z.coerce.number().int().positive().max(2_000_000_000) });
const seenSchema = z.strictObject({ note: line(300).nullable().default(null) });
const hashSchema = z.strictObject({ hash: z.string().regex(/^[0-9a-f]{64}$/) });
const answerSchema = z.strictObject({ allow: z.boolean() });
const memberSchema = z.object({ userId: z.string().uuid() });
/** two decimals at most, like the column */
const limitSchema = z.strictObject({ limit: z.number().min(0).max(100).multipleOf(0.01).nullable() });

/** The seller gets the card, whoever may answer gets the question. */
export const shownAsk = (found: OpenAsk, mine: Mine) => (found.mine
  ? { mine: true as const, ask: found.ask, card: shownCard(found.draft, mine) }
  : found);

export function watchRoutes(app: FastifyInstance, door: Door): void {
  const { deps, enter } = door;

  app.get("/business/checks", async (request) => {
    const { shop, mine } = await enter(request, HEADS);
    const { member, from, to, no, timezone, ...query } = parse(listSchema, request.query);
    return shop.checks({ ...query, member: member ?? null, from: from ?? null, to: to ?? null, no: no ?? null, zone: zoneOf(timezone, mine.shop.currency) });
  });

  app.post("/business/checks/:no/seen", async (request) => {
    const { shop } = await enter(request, HEADS);
    return shop.closeCheck(parseId(noSchema, request.params).no, parse(seenSchema, request.body ?? {}).note);
  });

  app.put("/business/members/:userId/limit", async (request) => {
    const { shop } = await enter(request, ["owner"]);
    const { userId } = parseId(memberSchema, request.params);
    return shop.setLimit(userId, parse(limitSchema, request.body).limit);
  });

  app.post("/business/drafts/:id/ask", async (request) => {
    const { shop, mine } = await enter(request, SELLERS);
    const { id } = parseId(idSchema, request.params);
    const card = await new Cards(shop, mine, deps.files()).askFor(id, parse(hashSchema, request.body).hash);
    deps.keepAlive(deps.ring());
    return { card };
  });

  app.get("/business/asks", async (request) => (await enter(request, HEADS)).shop.asks());

  app.get("/business/asks/:id", async (request) => {
    const { shop, mine } = await enter(request, SELLERS);
    return shownAsk(await shop.openAsk(parseId(idSchema, request.params).id), mine);
  });

  app.post("/business/asks/:id/answer", async (request) => {
    const { shop, mine } = await enter(request, HEADS);
    const answered = await shop.answerAsk(parseId(idSchema, request.params).id, parse(answerSchema, request.body).allow);
    deps.keepAlive(deps.ring());
    return shownAsk(answered, mine);
  });
}
