import { createHash, randomBytes } from "node:crypto";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AuthenticatedUser } from "../auth.js";
import {
  cleanSections, CURRENCIES, KINDS, SECTIONS, STAFF_ROLES, type Role,
} from "../business/rules/roles.js";
import { BusinessNotReady, BusinessProblem, type Mine } from "../business/store.js";
import { checkRegistry } from "../business/registry.js";
import { TOOLS } from "../business/tools/index.js";
import { chatRoutes } from "./businessChat.js";
import { doorOf, idSchema, line, pageSchema, parse, parseId, Refused, STATUS, type BusinessDeps } from "./businessDoor.js";
import { moneyRoutes } from "./businessMoney.js";
import { noticeRoutes } from "./businessNotices.js";
import { givenRoutes } from "./businessGiven.js";
import { orderRoutes } from "./businessOrders.js";
import { purchaseRoutes } from "./businessPurchases.js";
import { salesRoutes } from "./businessSales.js";
import { staffRoutes } from "./businessStaff.js";
import { stockRoutes } from "./businessStock.js";
import { watchRoutes } from "./businessWatch.js";

/**
 * dYna Business. Here: the shop, its setup, its team and the invite links. The
 * chat and the products have their own files and the same door.
 * The shop always comes from the login. A shop id in a request is refused by
 * the strict schemas and is never read.
 */

const shopSchema = z.strictObject({
  name: line(80),
  kind: z.enum(KINDS),
  city: line(80).nullable(),
  currency: z.enum(CURRENCIES),
  sections: z.array(z.enum(SECTIONS)).max(SECTIONS.length).transform(cleanSections),
});
const changesSchema = shopSchema.partial().refine((body) => Object.keys(body).length > 0);
const staffRole = z.enum(STAFF_ROLES);
const inviteSchema = z.strictObject({ name: line(60), role: staffRole });
const renewSchema = z.strictObject({ role: staffRole.optional() });
const roleSchema = z.strictObject({ role: staffRole });
const tokenSchema = z.strictObject({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
const memberSchema = z.object({ userId: z.string().uuid() });
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

function newToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hash(token) };
}

/** The name from the login, or the first part of the email. */
function personName(user: AuthenticatedUser): string {
  const parsed = line(60).safeParse((user.name ?? "").slice(0, 60));
  if (parsed.success) return parsed.data;
  const first = (user.email ?? "").split("@")[0]!.replace(/[._+-]+/g, " ").trim().slice(0, 60).trim();
  return first === "" ? "Owner" : first[0]!.toUpperCase() + first.slice(1);
}

/** What the browser gets; the id of the shop stays here. */
const shown = ({ shop, me }: Mine) => ({ shop, me });

export const businessRoutes: FastifyPluginAsync<{ deps: BusinessDeps }> = async (app, { deps }) => {
  // an agent without its skill or with a broken tool must not go online
  checkRegistry(TOOLS);
  const door = doorOf(deps);
  const { user } = door;
  const shopOf = async (request: FastifyRequest, roles: readonly Role[]) => (await door.enter(request, roles)).shop;

  app.addHook("onSend", async (_request, reply) => {
    void reply.header("cache-control", "no-store");
  });

  app.setErrorHandler((error, request, reply: FastifyReply) => {
    if (error instanceof Refused) return reply.code(error.status).send({ error: error.code });
    if (error instanceof BusinessProblem) return reply.code(STATUS[error.code]).send({ error: error.code });
    if (error instanceof BusinessNotReady) return reply.code(503).send({ error: "business_not_ready" });
    const status = (error as { statusCode?: number }).statusCode;
    if (status !== undefined && status < 500) return reply.code(status).send({ error: "invalid_request" });
    request.log.error({ reason: error instanceof Error ? error.message : "unknown" }, "business request failed");
    return reply.code(500).send({ error: "server_error" });
  });

  // -------------------------------------------------------------- the shop

  app.get("/business", async (request) => {
    const mine = await deps.store().mine(user(request).id);
    return mine === null ? { shop: null, me: null } : shown(mine);
  });

  app.post("/business", async (request, reply) => {
    const owner = user(request);
    const body = parse(shopSchema, request.body);
    const mine = await deps.store().create({ userId: owner.id, name: personName(owner), email: owner.email }, body);
    return reply.code(201).send(shown(mine));
  });

  app.patch("/business", async (request) => {
    const shop = await shopOf(request, ["owner"]);
    return shown(await shop.update(parse(changesSchema, request.body)));
  });

  // -------------------------------------------------------------- the team

  app.get("/business/members", async (request) => (await shopOf(request, ["owner", "manager"])).team());

  app.patch("/business/members/:userId", async (request) => {
    const shop = await shopOf(request, ["owner"]);
    const { userId } = parseId(memberSchema, request.params);
    return shop.changeRole(userId, parse(roleSchema, request.body).role);
  });

  app.delete("/business/members/:userId", async (request) => {
    const shop = await shopOf(request, ["owner"]);
    return shop.removeMember(parseId(memberSchema, request.params).userId);
  });

  app.get("/business/changes", async (request) => {
    const shop = await shopOf(request, ["owner", "manager"]);
    const { limit, offset } = parse(pageSchema, request.query);
    return shop.changes(limit, offset);
  });

  // --------------------------------------------------------- invite links
  // The secret of a link is answered once, when it is made. Only its hash is
  // stored, so "Copy link" later makes a new one and the old one stops.

  app.post("/business/invites", async (request, reply) => {
    const shop = await shopOf(request, ["owner"]);
    const { name, role } = parse(inviteSchema, request.body);
    const { token, tokenHash } = newToken();
    return reply.code(201).send({ invite: await shop.addInvite(name, role, tokenHash), token });
  });

  app.post("/business/invites/:id/link", async (request) => {
    const shop = await shopOf(request, ["owner"]);
    const { id } = parseId(idSchema, request.params);
    const { role } = parse(renewSchema, request.body ?? {});
    const { token, tokenHash } = newToken();
    return { invite: await shop.renewInvite(id, role ?? null, tokenHash), token };
  });

  app.delete("/business/invites/:id", async (request) => {
    const shop = await shopOf(request, ["owner"]);
    return shop.cancelInvite(parseId(idSchema, request.params).id);
  });

  // The secret travels in the body, so it is in no log of addresses.

  const secret = (body: unknown): string => {
    const result = tokenSchema.safeParse(body);
    if (!result.success) throw new BusinessProblem("link_invalid");
    return hash(result.data.token);
  };

  app.post("/business/join/preview", async (request) =>
    deps.store().previewInvite(user(request).id, secret(request.body)));

  app.post("/business/join", async (request) => {
    const person = user(request);
    return shown(await deps.store().join({ userId: person.id, email: person.email }, secret(request.body)));
  });

  chatRoutes(app, door);
  stockRoutes(app, door);
  salesRoutes(app, door);
  purchaseRoutes(app, door);
  moneyRoutes(app, door);
  orderRoutes(app, door);
  givenRoutes(app, door);
  staffRoutes(app, door);
  watchRoutes(app, door);
  noticeRoutes(app, door);
};
