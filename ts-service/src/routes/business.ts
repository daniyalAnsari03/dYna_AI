import { createHash, randomBytes } from "node:crypto";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AuthenticatedUser } from "../auth.js";
import {
  cleanSections, CURRENCIES, KINDS, SECTIONS, STAFF_ROLES, type Role,
} from "../business/rules/roles.js";
import { BusinessNotReady, BusinessProblem, type BusinessStore, type Mine, type ProblemCode } from "../business/store.js";

/**
 * dYna Business, step 1: the shop, its setup, its team and the invite links.
 * The shop always comes from the login. A shop id in a request is refused by
 * the strict schemas and is never read.
 */

export type BusinessDeps = { store: () => BusinessStore };

/** Plain text of one line: control characters could fake another line. */
const line = (max: number) =>
  z.string().transform((text) => text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim()).pipe(z.string().min(1).max(max));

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
const idSchema = z.object({ id: z.string().uuid() });
const memberSchema = z.object({ userId: z.string().uuid() });
const pageSchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

const STATUS: Record<ProblemCode, number> = {
  not_found: 404,
  not_allowed: 403,
  has_business: 409,
  already_member: 409,
  link_invalid: 404,
  owner_fixed: 409,
};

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

class Refused extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new Refused(400, "invalid_request");
  return result.data;
}

/** An id that is no id is the same as an id that does not exist. */
function parseId<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new Refused(404, "not_found");
  return result.data;
}

export const businessRoutes: FastifyPluginAsync<{ deps: BusinessDeps }> = async (app, { deps }) => {
  function user(request: FastifyRequest): AuthenticatedUser {
    if (!request.user) throw new Refused(401, "unauthorized");
    return request.user;
  }

  /** The shop of the signed-in user, looked up again for every request. */
  async function shopOf(request: FastifyRequest, roles: readonly Role[]) {
    const userId = user(request).id;
    const mine = await deps.store().mine(userId);
    if (mine === null) throw new Refused(404, "no_business");
    if (!roles.includes(mine.me.role)) throw new Refused(403, "not_allowed");
    return deps.store().forShop({ shopId: mine.shop_id, userId, role: mine.me.role });
  }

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
};
