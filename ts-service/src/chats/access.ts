import type { FastifyReply, FastifyRequest } from "fastify";
import type { TaskRepository } from "../db/repository.js";
import { checkPin, hashPin } from "./pin.js";
import type { ChatRepository } from "./repository.js";

declare module "fastify" {
  interface FastifyInstance {
    chatAccess: ChatAccess;
  }
}

/** How long a right PIN opens the locked chats, for this sign-in only. */
export const UNLOCK_MS = 15 * 60_000;
/** Wrong tries before a wait; every later round waits longer. */
export const TRIES = 5;
const WAITS_MS = [5 * 60_000, 15 * 60_000, 60 * 60_000, 24 * 60 * 60_000];
/** A new sign-in counts as fresh for this long ("Forgot PIN?"). */
const FRESH_MS = 10 * 60_000;
const CLOCK_SLACK_MS = 2 * 60_000;

export type UnlockResult =
  | { ok: true; unlocked_until: string }
  | { ok: false; reason: "wrong_pin"; tries_left: number }
  | { ok: false; reason: "too_many_tries"; retry_at: string }
  | { ok: false; reason: "no_pin" | "busy" | "sign_in_again" };

/**
 * Locked chats. The server decides, never the page: a locked chat is refused on
 * every route until this sign-in entered the PIN, and only for a short time.
 */
export class ChatAccess {
  constructor(
    private readonly chatRepo: () => ChatRepository,
    private readonly taskRepo: () => TaskRepository,
    private readonly now: () => number = () => Date.now(),
  ) {}

  get chats(): ChatRepository {
    return this.chatRepo();
  }
  get tasks(): TaskRepository {
    return this.taskRepo();
  }

  /** End of the unlock of this sign-in, or null when it has none. */
  async unlockedUntil(request: FastifyRequest): Promise<string | null> {
    const session = request.signIn?.session;
    if (!request.user || session === undefined) return null;
    const until = await this.chats.getUnlock(request.user.id, session);
    return until !== null && Date.parse(until) > this.now() ? until : null;
  }

  /** The conversations this request may not read. */
  async closedChats(request: FastifyRequest): Promise<Set<string>> {
    if (!request.user) return new Set();
    const locks = await this.chats.listLocks(request.user.id);
    if (locks.length === 0 || (await this.unlockedUntil(request)) !== null) return new Set();
    return new Set(locks);
  }

  /** True (and answered with 423) when this chat is locked for the request. */
  async refuse(request: FastifyRequest, reply: FastifyReply, conversationId: string | undefined): Promise<boolean> {
    if (conversationId === undefined || !(await this.closedChats(request)).has(conversationId)) return false;
    void reply.code(423).send({ error: "chat_locked" });
    return true;
  }

  /** The same for something that belongs to a question of the chat. */
  async refuseTask(request: FastifyRequest, reply: FastifyReply, taskId: string): Promise<boolean> {
    if (!request.user) return false;
    const closed = await this.closedChats(request);
    if (closed.size === 0) return false;
    const task = await this.tasks.getTask(taskId, request.user.id);
    if (task === null || task.conversation_id === undefined || !closed.has(task.conversation_id)) return false;
    void reply.code(423).send({ error: "chat_locked" });
    return true;
  }

  /** Tests a list of questions at once, for lists that name chats. */
  async isClosedTask(request: FastifyRequest): Promise<(taskId: string) => boolean> {
    const closed = await this.closedChats(request);
    if (closed.size === 0 || !request.user) return () => false;
    const rows = await this.tasks.listTasks(request.user.id);
    const ids = new Set(
      rows.filter((row) => row.conversation_id !== undefined && closed.has(row.conversation_id)).map((row) => row.id),
    );
    return (taskId) => ids.has(taskId);
  }

  /** Checks a PIN; the try is counted before it is checked, so parallel tries do not help. */
  async unlock(request: FastifyRequest, pin: string): Promise<UnlockResult> {
    const session = request.signIn?.session;
    if (!request.user || session === undefined) return { ok: false, reason: "sign_in_again" };
    const userId = request.user.id;
    const row = await this.chats.getPin(userId);
    if (row === null) return { ok: false, reason: "no_pin" };
    if (row.blocked_until !== null && Date.parse(row.blocked_until) > this.now()) {
      return { ok: false, reason: "too_many_tries", retry_at: row.blocked_until };
    }
    const count = row.failed_attempts + 1;
    const wait = count % TRIES === 0 ? WAITS_MS[Math.min(count / TRIES, WAITS_MS.length) - 1]! : null;
    const blockedUntil = wait === null ? null : new Date(this.now() + wait).toISOString();
    if (!(await this.chats.countAttempt(userId, row.failed_attempts, blockedUntil))) {
      return { ok: false, reason: "busy" };
    }
    if (!(await checkPin(pin, row.pin_hash))) {
      return blockedUntil === null
        ? { ok: false, reason: "wrong_pin", tries_left: TRIES - (count % TRIES) }
        : { ok: false, reason: "too_many_tries", retry_at: blockedUntil };
    }
    await this.chats.updatePin(userId, {
      failed_attempts: 0, blocked_until: null, reset_after: null, reset_session: null,
    });
    const until = new Date(this.now() + UNLOCK_MS).toISOString();
    await this.chats.setUnlock(userId, session, until);
    return { ok: true, unlocked_until: until };
  }

  /**
   * "Forgot PIN?": remembers the time and the sign-in that asked. Both times
   * come from the sign-in service, so the clock of this server does not matter.
   */
  async forgetPin(request: FastifyRequest): Promise<boolean> {
    const signIn = request.signIn;
    if (!request.user || signIn?.session === undefined) return false;
    await this.chats.updatePin(request.user.id, {
      reset_after: new Date(Math.max(signIn.issuedAt, signIn.signedInAt ?? 0) * 1000).toISOString(),
      reset_session: signIn.session,
    });
    return true;
  }

  /** True only for a new sign-in made after "Forgot PIN?", for a few minutes. */
  async mayResetPin(request: FastifyRequest): Promise<boolean> {
    const signIn = request.signIn;
    if (!request.user || signIn?.session === undefined || signIn.signedInAt === undefined) return false;
    const row = await this.chats.getPin(request.user.id);
    if (row === null || row.reset_after === null || row.reset_session === signIn.session) return false;
    const signedIn = signIn.signedInAt * 1000;
    const age = this.now() - signedIn;
    return signedIn >= Date.parse(row.reset_after) && age <= FRESH_MS && age >= -CLOCK_SLACK_MS;
  }

  async resetPin(request: FastifyRequest, pin: string): Promise<boolean> {
    if (!request.user || !(await this.mayResetPin(request))) return false;
    await this.chats.updatePin(request.user.id, {
      pin_hash: await hashPin(pin), failed_attempts: 0, blocked_until: null, reset_after: null, reset_session: null,
    });
    await this.chats.deleteUnlocks(request.user.id);
    return true;
  }
}
