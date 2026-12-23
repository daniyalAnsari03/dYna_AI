import type { JsonValue } from "../db/repository.js";
import type { SupabaseClient } from "../db/client.js";

/** Tables behind Share and Lock. Every method is bound to one user. */

export type ShareRow = {
  token: string;
  user_id: string;
  conversation_id: string;
  task_id: string;
  snapshot: JsonValue;
  created_at: string;
};

export type PinRow = {
  user_id: string;
  pin_hash: string;
  failed_attempts: number;
  blocked_until: string | null;
  reset_after: string | null;
  reset_session: string | null;
};

export interface ChatRepository {
  getShare(userId: string, conversationId: string): Promise<ShareRow | null>;
  /** False when this chat already has a link. */
  addShare(row: Omit<ShareRow, "created_at">): Promise<boolean>;
  deleteShares(userId: string, conversationIds: readonly string[]): Promise<void>;
  /** The only read without a user: the token itself is the permission. */
  findShare(token: string): Promise<ShareRow | null>;

  listLocks(userId: string): Promise<string[]>;
  addLock(userId: string, conversationId: string, taskId: string): Promise<void>;
  deleteLocks(userId: string, conversationIds: readonly string[]): Promise<void>;

  getPin(userId: string): Promise<PinRow | null>;
  /** False when the account already has a PIN. */
  addPin(userId: string, hash: string): Promise<boolean>;
  /** Counts one try before it is checked; false when another try was faster. */
  countAttempt(userId: string, seen: number, blockedUntil: string | null): Promise<boolean>;
  updatePin(userId: string, patch: Partial<Omit<PinRow, "user_id">>): Promise<void>;

  getUnlock(userId: string, sessionId: string): Promise<string | null>;
  setUnlock(userId: string, sessionId: string, expiresAt: string): Promise<void>;
  /** Without a session every unlock of the user ends. */
  deleteUnlocks(userId: string, sessionId?: string): Promise<void>;
}

const key = (userId: string, id: string) => `${userId}/${id}`;

export class MemoryChatRepository implements ChatRepository {
  private readonly shares = new Map<string, ShareRow>();
  private readonly locks = new Map<string, { user: string; conversation: string }>();
  private readonly pins = new Map<string, PinRow>();
  private readonly unlocks = new Map<string, string>();

  async getShare(userId: string, conversationId: string) {
    return this.shares.get(key(userId, conversationId)) ?? null;
  }
  async addShare(row: Omit<ShareRow, "created_at">) {
    const id = key(row.user_id, row.conversation_id);
    if (this.shares.has(id)) return false;
    this.shares.set(id, { ...row, created_at: new Date().toISOString() });
    return true;
  }
  async deleteShares(userId: string, ids: readonly string[]) {
    for (const id of ids) this.shares.delete(key(userId, id));
  }
  async findShare(token: string) {
    return [...this.shares.values()].find((row) => row.token === token) ?? null;
  }
  async listLocks(userId: string) {
    return [...this.locks.values()].filter((row) => row.user === userId).map((row) => row.conversation);
  }
  async addLock(userId: string, conversationId: string) {
    this.locks.set(key(userId, conversationId), { user: userId, conversation: conversationId });
  }
  async deleteLocks(userId: string, ids: readonly string[]) {
    for (const id of ids) this.locks.delete(key(userId, id));
  }
  async getPin(userId: string) {
    const row = this.pins.get(userId);
    return row === undefined ? null : { ...row };
  }
  async addPin(userId: string, hash: string) {
    if (this.pins.has(userId)) return false;
    this.pins.set(userId, {
      user_id: userId, pin_hash: hash, failed_attempts: 0, blocked_until: null, reset_after: null, reset_session: null,
    });
    return true;
  }
  async countAttempt(userId: string, seen: number, blockedUntil: string | null) {
    const row = this.pins.get(userId);
    if (row === undefined || row.failed_attempts !== seen) return false;
    row.failed_attempts = seen + 1;
    row.blocked_until = blockedUntil;
    return true;
  }
  async updatePin(userId: string, patch: Partial<Omit<PinRow, "user_id">>) {
    const row = this.pins.get(userId);
    if (row !== undefined) Object.assign(row, patch);
  }
  async getUnlock(userId: string, sessionId: string) {
    return this.unlocks.get(key(userId, sessionId)) ?? null;
  }
  async setUnlock(userId: string, sessionId: string, expiresAt: string) {
    this.unlocks.set(key(userId, sessionId), expiresAt);
  }
  async deleteUnlocks(userId: string, sessionId?: string) {
    for (const id of [...this.unlocks.keys()]) {
      if (sessionId === undefined ? id.startsWith(`${userId}/`) : id === key(userId, sessionId)) this.unlocks.delete(id);
    }
  }
}

type DbError = { code?: string; message: string };

/** The tables are not there yet: nothing is shared and nothing is locked. */
const isMissingTable = (error: DbError) => error.code === "PGRST205" || error.code === "42P01";
const isDuplicate = (error: DbError) => error.code === "23505";

function fail(what: string, error: DbError): Error {
  return new Error(`${what} failed: ${error.message}`);
}

export class SupabaseChatRepository implements ChatRepository {
  constructor(private readonly client: SupabaseClient) {}

  async getShare(userId: string, conversationId: string) {
    const { data, error } = await this.client.from("chat_shares").select("*")
      .eq("user_id", userId).eq("conversation_id", conversationId).maybeSingle();
    if (error !== null && !isMissingTable(error)) throw fail("getShare", error);
    return (data ?? null) as ShareRow | null;
  }
  async addShare(row: Omit<ShareRow, "created_at">) {
    const { error } = await this.client.from("chat_shares").insert(row);
    if (error !== null && !isDuplicate(error)) throw fail("addShare", error);
    return error === null;
  }
  async deleteShares(userId: string, ids: readonly string[]) {
    const { error } = await this.client.from("chat_shares").delete()
      .eq("user_id", userId).in("conversation_id", [...ids]);
    if (error !== null && !isMissingTable(error)) throw fail("deleteShares", error);
  }
  async findShare(token: string) {
    const { data, error } = await this.client.from("chat_shares").select("*").eq("token", token).maybeSingle();
    if (error !== null && !isMissingTable(error)) throw fail("findShare", error);
    return (data ?? null) as ShareRow | null;
  }

  async listLocks(userId: string) {
    const { data, error } = await this.client.from("chat_locks").select("conversation_id").eq("user_id", userId);
    if (error !== null && !isMissingTable(error)) throw fail("listLocks", error);
    return ((data ?? []) as { conversation_id: string }[]).map((row) => row.conversation_id);
  }
  async addLock(userId: string, conversationId: string, taskId: string) {
    const { error } = await this.client.from("chat_locks")
      .insert({ user_id: userId, conversation_id: conversationId, task_id: taskId });
    if (error !== null && !isDuplicate(error)) throw fail("addLock", error);
  }
  async deleteLocks(userId: string, ids: readonly string[]) {
    const { error } = await this.client.from("chat_locks").delete()
      .eq("user_id", userId).in("conversation_id", [...ids]);
    if (error !== null && !isMissingTable(error)) throw fail("deleteLocks", error);
  }

  async getPin(userId: string) {
    const { data, error } = await this.client.from("chat_pins").select("*").eq("user_id", userId).maybeSingle();
    if (error !== null && !isMissingTable(error)) throw fail("getPin", error);
    return (data ?? null) as PinRow | null;
  }
  async addPin(userId: string, hash: string) {
    const { error } = await this.client.from("chat_pins").insert({ user_id: userId, pin_hash: hash });
    if (error !== null && !isDuplicate(error)) throw fail("addPin", error);
    return error === null;
  }
  async countAttempt(userId: string, seen: number, blockedUntil: string | null) {
    const { data, error } = await this.client.from("chat_pins")
      .update({ failed_attempts: seen + 1, blocked_until: blockedUntil })
      .eq("user_id", userId).eq("failed_attempts", seen).select("user_id");
    if (error !== null) throw fail("countAttempt", error);
    return (data ?? []).length === 1;
  }
  async updatePin(userId: string, patch: Partial<Omit<PinRow, "user_id">>) {
    const { error } = await this.client.from("chat_pins")
      .update({ ...patch, updated_at: new Date().toISOString() }).eq("user_id", userId);
    if (error !== null) throw fail("updatePin", error);
  }

  async getUnlock(userId: string, sessionId: string) {
    const { data, error } = await this.client.from("chat_unlocks").select("expires_at")
      .eq("user_id", userId).eq("session_id", sessionId).maybeSingle();
    if (error !== null && !isMissingTable(error)) throw fail("getUnlock", error);
    return (data as { expires_at: string } | null)?.expires_at ?? null;
  }
  async setUnlock(userId: string, sessionId: string, expiresAt: string) {
    const { error } = await this.client.from("chat_unlocks")
      .upsert({ user_id: userId, session_id: sessionId, expires_at: expiresAt });
    if (error !== null) throw fail("setUnlock", error);
  }
  async deleteUnlocks(userId: string, sessionId?: string) {
    const query = this.client.from("chat_unlocks").delete().eq("user_id", userId);
    const { error } = await (sessionId === undefined ? query : query.eq("session_id", sessionId));
    if (error !== null && !isMissingTable(error)) throw fail("deleteUnlocks", error);
  }
}
