import { randomBytes } from "node:crypto";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { hashPin } from "../chats/pin.js";
import { chatSnapshot } from "../chats/snapshot.js";
import type { JsonValue } from "../db/repository.js";

/** Share and Lock of the chat menu (docs/chat-features, part 3). */

const pinSchema = z.string().regex(/^[0-9]{4}$/);
const chatSchema = z.object({ conversation_id: z.string().uuid() });
const lockSchema = chatSchema.extend({ pin: pinSchema.optional() });
const shareSchema = chatSchema.extend({
  /** the name the user sees, which may be their own */
  title: z.string().trim().max(200).optional(),
});
const pinBodySchema = z.object({ pin: pinSchema });
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

function answer(reply: FastifyReply, code: number, error: string) {
  return reply.code(code).send({ error });
}

export const chatsRoutes: FastifyPluginAsync = async (app) => {
  const access = app.chatAccess;

  /** The user's own chat, or null after a 404 or 423 was sent. */
  async function ownChat(request: FastifyRequest, reply: FastifyReply, conversationId: string) {
    const turns = await access.tasks.listConversation(request.user!.id, conversationId);
    if (turns.length === 0) {
      void answer(reply, 404, "not_found");
      return null;
    }
    return (await access.refuse(request, reply, conversationId)) ? null : turns;
  }

  // ------------------------------------------------------------------ share

  app.get("/shares/:conversation_id", async (request, reply) => {
    if (!request.user) return answer(reply, 401, "unauthorized");
    const params = chatSchema.safeParse(request.params);
    if (!params.success) return answer(reply, 404, "not_found");
    if ((await ownChat(request, reply, params.data.conversation_id)) === null) return reply;
    const share = await access.chats.getShare(request.user.id, params.data.conversation_id);
    return { token: share?.token ?? null };
  });

  app.post("/shares", async (request, reply) => {
    if (!request.user) return answer(reply, 401, "unauthorized");
    const body = shareSchema.safeParse(request.body);
    if (!body.success) return answer(reply, 400, "invalid_request");
    const userId = request.user.id;
    const id = body.data.conversation_id;
    const turns = await ownChat(request, reply, id);
    if (turns === null) return reply;
    // unlocked with the PIN is still locked: it must be taken out first
    if ((await access.chats.listLocks(userId)).includes(id)) return answer(reply, 409, "chat_is_locked");
    const existing = await access.chats.getShare(userId, id);
    if (existing !== null) return { token: existing.token };

    const details = [];
    for (const turn of turns) {
      const detail = await access.tasks.getTaskDetail(turn.id, userId);
      if (detail !== null) details.push(detail);
    }
    const first = turns[0]!;
    const snapshot = chatSnapshot(body.data.title || first.title || first.goal, details);
    if (snapshot === null) return answer(reply, 409, "nothing_to_share");
    const token = randomBytes(32).toString("base64url");
    const added = await access.chats.addShare({
      token, user_id: userId, conversation_id: id, task_id: first.id, snapshot: snapshot as unknown as JsonValue,
    });
    // two clicks at once: both get the one link
    const share = added ? { token } : await access.chats.getShare(userId, id);
    return share === null ? answer(reply, 409, "try_again") : { token: share.token };
  });

  app.delete("/shares/:conversation_id", async (request, reply) => {
    if (!request.user) return answer(reply, 401, "unauthorized");
    const params = chatSchema.safeParse(request.params);
    if (!params.success) return answer(reply, 404, "not_found");
    await access.chats.deleteShares(request.user.id, [params.data.conversation_id]);
    return { ok: true };
  });

  // The page of a link. The address is the secret, so it is not logged.
  app.get("/shared/:token", { config: { public: true }, logLevel: "error" }, async (request, reply) => {
    void reply.header("cache-control", "no-store").header("x-robots-tag", "noindex, nofollow");
    const { token } = request.params as { token: string };
    const share = TOKEN.test(token) ? await access.chats.findShare(token) : null;
    if (share === null) return answer(reply, 404, "not_found");
    // deleted or locked in the meantime, whatever the reason: nothing is shown
    const [turns, locks] = await Promise.all([
      access.tasks.listConversation(share.user_id, share.conversation_id),
      access.chats.listLocks(share.user_id),
    ]);
    if (turns.length === 0 || locks.includes(share.conversation_id)) return answer(reply, 404, "not_found");
    return share.snapshot;
  });

  // ------------------------------------------------------------------- lock

  app.get("/locks", async (request, reply) => {
    if (!request.user) return answer(reply, 401, "unauthorized");
    const [locks, pin, until, mayReset] = await Promise.all([
      access.chats.listLocks(request.user.id),
      access.chats.getPin(request.user.id),
      access.unlockedUntil(request),
      access.mayResetPin(request),
    ]);
    return { count: locks.length, has_pin: pin !== null, unlocked_until: until, may_set_new_pin: mayReset };
  });

  app.get("/locks/chats", async (request, reply) => {
    if (!request.user) return answer(reply, 401, "unauthorized");
    if ((await access.unlockedUntil(request)) === null) return answer(reply, 423, "chat_locked");
    const locks = new Set(await access.chats.listLocks(request.user.id));
    if (locks.size === 0) return [];
    const rows = await access.tasks.listTasks(request.user.id);
    return rows.filter((row) => row.conversation_id !== undefined && locks.has(row.conversation_id));
  });

  app.post("/locks", async (request, reply) => {
    if (!request.user) return answer(reply, 401, "unauthorized");
    const body = lockSchema.safeParse(request.body);
    if (!body.success) return answer(reply, 400, "invalid_request");
    const userId = request.user.id;
    const turns = await access.tasks.listConversation(userId, body.data.conversation_id);
    if (turns.length === 0) return answer(reply, 404, "not_found");
    const hasPin = (await access.chats.getPin(userId)) !== null;
    if (!hasPin) {
      if (body.data.pin === undefined) return answer(reply, 409, "pin_needed");
      if (!(await access.chats.addPin(userId, await hashPin(body.data.pin)))) return answer(reply, 409, "pin_exists");
    } else if (body.data.pin !== undefined) {
      // never let somebody believe that a second PIN was saved
      return answer(reply, 409, "pin_exists");
    }
    await access.chats.addLock(userId, body.data.conversation_id, turns[0]!.id);
    await access.chats.deleteShares(userId, [body.data.conversation_id]);
    return { ok: true };
  });

  app.post("/locks/remove", async (request, reply) => {
    if (!request.user) return answer(reply, 401, "unauthorized");
    const body = chatSchema.safeParse(request.body);
    if (!body.success) return answer(reply, 400, "invalid_request");
    if (await access.refuse(request, reply, body.data.conversation_id)) return reply;
    await access.chats.deleteLocks(request.user.id, [body.data.conversation_id]);
    return { ok: true };
  });

  app.post("/locks/open", async (request, reply) => {
    if (!request.user) return answer(reply, 401, "unauthorized");
    const body = pinBodySchema.safeParse(request.body);
    if (!body.success) return answer(reply, 400, "invalid_request");
    const result = await access.unlock(request, body.data.pin);
    if (result.ok) return { unlocked_until: result.unlocked_until };
    switch (result.reason) {
      case "wrong_pin":
        return reply.code(403).send({ error: "wrong_pin", tries_left: result.tries_left });
      case "too_many_tries":
        return reply.code(429).send({ error: "too_many_tries", retry_at: result.retry_at });
      default:
        return answer(reply, 409, result.reason);
    }
  });

  /** Log out: the unlock of this sign-in ends at once. */
  app.post("/locks/close", async (request, reply) => {
    if (!request.user) return answer(reply, 401, "unauthorized");
    if (request.signIn?.session !== undefined) {
      await access.chats.deleteUnlocks(request.user.id, request.signIn.session);
    }
    return { ok: true };
  });

  app.post("/locks/pin/forgot", async (request, reply) => {
    if (!request.user) return answer(reply, 401, "unauthorized");
    return (await access.forgetPin(request)) ? { ok: true } : answer(reply, 409, "sign_in_again");
  });

  app.post("/locks/pin", async (request, reply) => {
    if (!request.user) return answer(reply, 401, "unauthorized");
    const body = pinBodySchema.safeParse(request.body);
    if (!body.success) return answer(reply, 400, "invalid_request");
    return (await access.resetPin(request, body.data.pin)) ? { ok: true } : answer(reply, 403, "sign_in_again");
  });
};
