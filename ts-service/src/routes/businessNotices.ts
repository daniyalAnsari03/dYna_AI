import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { isPushAddress, noticeText } from "../business/notices.js";
import { zoneOf } from "../business/rules/dates.js";
import { ROLES } from "../business/rules/roles.js";
import { NOTICE_KINDS } from "../business/store.js";
import { pageSchema, parse, type BusinessDeps, type Door } from "./businessDoor.js";

/** The bell: what happened, the switches of each person, and the phones that ring. No model. */

const readSchema = z.strictObject({ id: z.string().uuid().nullable() });
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const settingsSchema = z.strictObject({
  timezone: z.string().max(60).optional(),
  off: z.array(z.enum(NOTICE_KINDS)).max(NOTICE_KINDS.length).optional(),
  quiet: z.boolean().optional(), quiet_from: time.optional(), quiet_to: time.optional(), ask_in_quiet: z.boolean().optional(), summary_at: time.optional(),
});
const endpoint = z.string().max(1000).refine(isPushAddress);
const key = (min: number, max: number) => z.string().min(min).max(max).regex(/^[A-Za-z0-9_-]+=*$/);
const deviceSchema = z.strictObject({ endpoint, p256dh: key(20, 200), auth: key(8, 100) });
const offSchema = z.strictObject({ endpoint });

export function noticeRoutes(app: FastifyInstance, door: Door): void {
  const { deps, enter } = door;

  app.get("/business/notices", async (request) => {
    const { shop, mine } = await enter(request, ROLES);
    const { limit, offset } = parse(pageSchema, request.query);
    const { rows, ...counts } = await shop.notices(limit, offset);
    return { ...counts, rows: rows.map(({ id, kind, details, at, read }) => ({ id, kind, at, read, ...noticeText(kind, details, mine.shop.currency) })) };
  });

  app.post("/business/notices/read", async (request) =>
    (await enter(request, ROLES)).shop.readNotice(parse(readSchema, request.body).id));

  // the first look makes the settings of this person, with the clock of the browser
  app.put("/business/notices/settings", async (request) => {
    const { shop, mine } = await enter(request, ROLES);
    const { timezone, ...changes } = parse(settingsSchema, request.body ?? {});
    return { ...(await shop.noticeSettings(zoneOf(timezone, mine.shop.currency), changes)), push_key: deps.pushKey };
  });

  app.post("/business/notices/devices", async (request) => {
    const { shop } = await enter(request, ROLES);
    const device = parse(deviceSchema, request.body);
    const added = await shop.addDevice(device);
    // the first message comes at once, so the person sees that it works
    if (added.new && deps.push !== null) {
      deps.keepAlive(deps.push(device, { title: "Notifications are on", body: "dYna Business will tell you here.", link: "/business", tag: "hello" }, { seconds: 600, urgent: true })
        .catch(() => undefined));
    }
    return { ok: true };
  });

  app.post("/business/notices/devices/off", async (request) =>
    (await enter(request, ROLES)).shop.removeDevice(parse(offSchema, request.body).endpoint));
}

/**
 * The clock of the database calls this when something may ring. It needs no
 * login: it takes nothing in, tells nothing, and only sends what is due anyway.
 */
export const noticeRunRoute: FastifyPluginAsync<{ deps: Pick<BusinessDeps, "ring"> }> = async (app, { deps }) => {
  let running: Promise<void> | null = null;
  app.post("/business/notices/run", { config: { public: true } }, async (_request, reply) => {
    // many calls at once are one round
    running ??= deps.ring().finally(() => {
      running = null;
    });
    await running;
    return reply.header("cache-control", "no-store").send({ ok: true });
  });
};
