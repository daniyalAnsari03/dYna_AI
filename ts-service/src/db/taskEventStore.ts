import type { SupabaseClient } from "./client.js";
import type { TaskEvent } from "../engine/events.js";
import {
  APPROVAL_TAKEN,
  parseStoredEvent,
  RUN_RELEASED,
  type StoredEvent,
  type TaskEventStore,
} from "../engine/sharedRuns.js";

const TABLE = "task_events";
const PAGE = 500;
const KEEP_MS = 24 * 60 * 60_000;
const UNIQUE_VIOLATION = "23505";

function failed(what: string, error: { code?: string }): Error {
  return new Error(`${what} failed (${error.code ?? "unknown"})`);
}

/** `task_events` (migration 20261223010000), read and written with the service key only. */
export class SupabaseTaskEventStore implements TaskEventStore {
  constructor(private readonly client: SupabaseClient) {}

  async append(taskId: string, events: readonly TaskEvent[]): Promise<void> {
    const { error } = await this.client
      .from(TABLE)
      .insert(events.map((event) => ({ task_id: taskId, name: event.name, data: event.data })));
    if (error !== null) throw failed("append events", error);
  }

  async after(taskId: string, afterId: number): Promise<StoredEvent[]> {
    const { data, error } = await this.client
      .from(TABLE)
      .select("id,name,data")
      .eq("task_id", taskId)
      .gt("id", afterId)
      .not("name", "in", `(${APPROVAL_TAKEN},${RUN_RELEASED})`)
      .order("id", { ascending: true })
      .limit(PAGE);
    if (error !== null) throw failed("read events", error);
    return (data as Array<{ id: number; name: string; data: unknown }>)
      .map(parseStoredEvent)
      .filter((row) => row !== null);
  }

  async latest(taskId: string, name: TaskEvent["name"]): Promise<TaskEvent | null> {
    const { data, error } = await this.client
      .from(TABLE)
      .select("id,name,data")
      .eq("task_id", taskId)
      .eq("name", name)
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error !== null) throw failed("read event", error);
    return data === null ? null : (parseStoredEvent(data as { id: number; name: string; data: unknown })?.event ?? null);
  }

  async takeApproval(taskId: string, approvalId: string): Promise<boolean> {
    // a unique index lets one insert per approval through
    const { error } = await this.client
      .from(TABLE)
      .insert({ task_id: taskId, name: APPROVAL_TAKEN, data: { approval_id: approvalId } });
    if (error === null) return true;
    if (error.code === UNIQUE_VIOLATION) return false;
    throw failed("take approval", error);
  }

  private async has(taskId: string, name: string, approvalId?: string): Promise<boolean> {
    let query = this.client.from(TABLE).select("id").eq("task_id", taskId).eq("name", name);
    if (approvalId !== undefined) query = query.eq("data->>approval_id", approvalId);
    const { data, error } = await query.limit(1);
    if (error !== null) throw failed("read event", error);
    return data.length > 0;
  }

  isTaken(taskId: string, approvalId: string): Promise<boolean> {
    return this.has(taskId, APPROVAL_TAKEN, approvalId);
  }

  async release(taskId: string): Promise<void> {
    const { error } = await this.client.from(TABLE).insert({ task_id: taskId, name: RUN_RELEASED, data: {} });
    if (error !== null) throw failed("release run", error);
  }

  isReleased(taskId: string): Promise<boolean> {
    return this.has(taskId, RUN_RELEASED);
  }

  async prune(): Promise<void> {
    const { error } = await this.client
      .from(TABLE)
      .delete()
      .lt("created_at", new Date(Date.now() - KEEP_MS).toISOString());
    if (error !== null) throw failed("prune events", error);
  }
}
