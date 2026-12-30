import type { Model } from "@openai/agents";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import type { AuthenticatedUser } from "../auth.js";
import { Money } from "../business/inputs.js";
import { MAX_QTY } from "../business/rules/money.js";
import type { Push } from "../business/notices.js";
import type { Role } from "../business/rules/roles.js";
import type { BusinessStore, Mine, ProblemCode, ShopDoor } from "../business/store.js";
import type { FileStorage } from "../storage/fileStorage.js";

/** The one way into a shop that all routes of dYna Business share. */

export type BusinessDeps = {
  store: () => BusinessStore;
  files: () => Pick<FileStorage, "upload"> & Required<Pick<FileStorage, "download">>;
  /** the configured model, or a scripted one in tests */
  model: string | Model;
  /** keeps a call alive on the host until the work is done, also without a reader */
  keepAlive: (work: Promise<unknown>) => void;
  /** empty without keys: the bell works, nothing rings */
  push: Push | null;
  /** the public key that a browser needs to turn notifications on */
  pushKey: string | null;
  /** sends what may ring now; never throws */
  ring: () => Promise<void>;
};

/** Plain text of one line: control characters could fake another line. */
export const line = (max: number) =>
  z.string().transform((text) => text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim()).pipe(z.string().min(1).max(max));

export const idSchema = z.object({ id: z.string().uuid() });
export const pageSchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

export const STATUS: Record<ProblemCode, number> = {
  not_found: 404,
  not_allowed: 403,
  has_business: 409,
  already_member: 409,
  link_invalid: 404,
  owner_fixed: 409,
  busy: 409,
  already_sent: 409,
  changed: 409,
  name_taken: 409,
  too_little: 409,
  unit_fixed: 409,
  card_differs: 409,
  over_limit: 409,
  with_others: 409,
  choose_thaan: 409,
  check_order: 409, check_bill: 409, bad_link: 409,
};

export class Refused extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new Refused(400, "invalid_request");
  return result.data;
}

const choiceSchema = z.strictObject({
  product_id: z.string().uuid(), which: z.enum(["old", "new"]).nullable(), rate: Money.nullable(), thaan_gaz: z.number().min(0).max(MAX_QTY).nullable(),
  thaans: z.array(z.string().uuid()).max(500).nullable(),
});
export type Choice = z.output<typeof choiceSchema>;
/** Every form where goods leave: beside its own fields it can say in `stock` which thaans the person pressed. */
export function parseStock<T extends z.ZodType>(schema: T, value: unknown) {
  const { stock, ...body } = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const choices = stock === undefined ? [] : parse(z.array(choiceSchema).max(200), stock);
  return {
    body: parse(schema, body), choices,
    chosen: <I extends { product_id: string }>(item: I): I & { stock: Choice | null } => ({ ...item, stock: choices.find((one) => one.product_id === item.product_id) ?? null }),
  };
}

/** An id that is no id is the same as an id that does not exist. */
export function parseId<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new Refused(404, "not_found");
  return result.data;
}

export type Entry = { mine: Mine; shop: ShopDoor; userId: string };
export type Door = {
  deps: BusinessDeps;
  user: (request: FastifyRequest) => AuthenticatedUser;
  enter: (request: FastifyRequest, roles: readonly Role[]) => Promise<Entry>;
};

export function doorOf(deps: BusinessDeps): Door {
  const user = (request: FastifyRequest): AuthenticatedUser => {
    if (!request.user) throw new Refused(401, "unauthorized");
    return request.user;
  };
  return {
    deps, user,
    /** The shop of the signed-in user, looked up again for every request. */
    async enter(request, roles) {
      const userId = user(request).id;
      const mine = await deps.store().mine(userId);
      if (mine === null) throw new Refused(404, "no_business");
      if (!roles.includes(mine.me.role)) throw new Refused(403, "not_allowed");
      return { mine, userId, shop: deps.store().forShop({ shopId: mine.shop_id, userId, role: mine.me.role }) };
    },
  };
}
