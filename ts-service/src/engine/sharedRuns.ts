import type { ApprovalRow, TaskDetail, TaskRepository, TaskRow } from "../db/repository.js";
import { effectiveApprovalStatus, asApprovalStatus } from "../db/approvalView.js";
import { taskEventSchema, TaskEventBus, type TaskEvent } from "./events.js";

/**
 * Runs on a host without shared memory (Vercel; specs/vercel-only.md).
 *
 * There a request can reach another copy of the service than the one that
 * works on the task, and one call lives 300 seconds at most. Events and
 * approval hand-overs therefore go through the table `task_events`. On a
 * normal server none of this is used.
 */

export type StoredEvent = { id: number; event: TaskEvent };

export interface TaskEventStore {
  /** Saves events of one task in this order. */
  append(taskId: string, events: readonly TaskEvent[]): Promise<void>;
  /** Events saved after `afterId`, oldest first. */
  after(taskId: string, afterId: number): Promise<StoredEvent[]>;
  /** The newest event of one name, or null. */
  latest(taskId: string, name: TaskEvent["name"]): Promise<TaskEvent | null>;
  /** One caller only gets true: it alone may act on the decided approval. */
  takeApproval(taskId: string, approvalId: string): Promise<boolean>;
  isTaken(taskId: string, approvalId: string): Promise<boolean>;
  /** The run stopped waiting; the next decision is carried out by its own request. */
  release(taskId: string): Promise<void>;
  isReleased(taskId: string): Promise<boolean>;
  /** Removes events older than a day. */
  prune(): Promise<void>;
}

/** Row names that are not events and never reach the page. */
export const APPROVAL_TAKEN = "approval_taken";
export const RUN_RELEASED = "run_released";

export function parseStoredEvent(row: { id: number; name: string; data: unknown }): StoredEvent | null {
  const parsed = taskEventSchema.safeParse({ name: row.name, data: row.data });
  return parsed.success ? { id: row.id, event: parsed.data } : null;
}

export class MemoryTaskEventStore implements TaskEventStore {
  readonly rows: Array<{ id: number; task_id: string; name: string; data: unknown }> = [];
  private nextId = 1;

  private add(taskId: string, name: string, data: unknown): void {
    this.rows.push({ id: this.nextId++, task_id: taskId, name, data: structuredClone(data) });
  }
  async append(taskId: string, events: readonly TaskEvent[]) {
    for (const event of events) this.add(taskId, event.name, event.data);
  }
  async after(taskId: string, afterId: number) {
    return this.rows
      .filter((row) => row.task_id === taskId && row.id > afterId)
      .map(parseStoredEvent)
      .filter((row) => row !== null);
  }
  async latest(taskId: string, name: TaskEvent["name"]) {
    const row = this.rows.filter((entry) => entry.task_id === taskId && entry.name === name).at(-1);
    return row === undefined ? null : (parseStoredEvent(row)?.event ?? null);
  }
  async takeApproval(taskId: string, approvalId: string) {
    if (await this.isTaken(taskId, approvalId)) return false;
    this.add(taskId, APPROVAL_TAKEN, { approval_id: approvalId });
    return true;
  }
  async isTaken(taskId: string, approvalId: string) {
    return this.rows.some(
      (row) =>
        row.task_id === taskId &&
        row.name === APPROVAL_TAKEN &&
        (row.data as { approval_id: string }).approval_id === approvalId,
    );
  }
  async release(taskId: string) {
    this.add(taskId, RUN_RELEASED, {});
  }
  async isReleased(taskId: string) {
    return this.rows.some((row) => row.task_id === taskId && row.name === RUN_RELEASED);
  }
  async prune() {}
}

export type SharedRuns = {
  store: TaskEventStore;
  /** Keeps the call alive until the promise ends (Vercel's waitUntil). */
  keepAlive: (work: Promise<unknown>) => void;
  /** A run that is not finished by then ends with a clear message. */
  runLimitMs: number;
  /** Until then a run waits for an approval itself, so it can write its answer after it. */
  waitLimitMs: number;
  /** The host ends every call after this time. */
  callLimitMs: number;
  /** How often waiting parts look at the database. */
  pollMs: number;
  /** How long a decision waits for its run before it is carried out without it. */
  handOverMs: number;
};

export const VERCEL_LIMITS = {
  runLimitMs: 280_000,
  waitLimitMs: 210_000,
  callLimitMs: 300_000,
  pollMs: 400,
  handOverMs: 20_000,
} as const;

export const RUN_LIMIT_MESSAGE =
  "This task took longer than the time limit of about 5 minutes and was stopped. Please ask for a smaller part of it.";

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Text pieces are joined for this long, so a long answer needs few writes. */
const FLUSH_MS = 200;
/** These are saved at once: somebody waits for them. */
const URGENT: ReadonlySet<string> = new Set([
  "task_started", "approval_required", "approval_decided", "text_done", "task_completed", "task_failed",
]);

/** The event bus of a shared run: local listeners as before, and every event saved in order. */
export class SharedTaskEventBus extends TaskEventBus {
  private readonly waiting = new Map<string, TaskEvent[]>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly writes = new Map<string, Promise<void>>();

  constructor(private readonly store: TaskEventStore) {
    super();
  }

  override publish(taskId: string, event: TaskEvent): void {
    super.publish(taskId, event);
    const list = this.waiting.get(taskId) ?? [];
    this.waiting.set(taskId, list);
    const last = list.at(-1);
    if (
      event.name === "text_delta" && last?.name === "text_delta" &&
      last.data.agent === event.data.agent && last.data.step_index === event.data.step_index
    ) {
      last.data.delta += event.data.delta;
    } else {
      list.push(structuredClone(event));
    }
    if (URGENT.has(event.name)) this.flush(taskId);
    else if (!this.timers.has(taskId)) {
      this.timers.set(taskId, setTimeout(() => this.flush(taskId), FLUSH_MS));
    }
  }

  private flush(taskId: string): void {
    clearTimeout(this.timers.get(taskId));
    this.timers.delete(taskId);
    const events = this.waiting.get(taskId);
    this.waiting.delete(taskId);
    if (events === undefined || events.length === 0) return;
    const before = this.writes.get(taskId) ?? Promise.resolve();
    const write = before.then(async () => {
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
          return await this.store.append(taskId, events);
        } catch {
          if (attempt === 3) console.warn("live events were not saved");
          else await sleep(200 * attempt);
        }
      }
    });
    this.writes.set(taskId, write);
    void write.then(() => {
      if (this.writes.get(taskId) === write) this.writes.delete(taskId);
    });
  }

  /** Resolves when every event of the task published so far is saved. */
  async drain(taskId: string): Promise<void> {
    this.flush(taskId);
    await this.writes.get(taskId);
  }
}

/**
 * After a decision was saved: does the run itself go on with it? True when the
 * run took it. False when the run is gone; then the caller took it and must act.
 */
export async function runTakesDecision(shared: SharedRuns, task: TaskRow, approvalId: string): Promise<boolean> {
  const started = Date.parse(task.started_at ?? task.created_at);
  const until = Math.min(Date.now() + shared.handOverMs, started + shared.callLimitMs);
  while (Date.now() < until) {
    if (await shared.store.isTaken(task.id, approvalId)) return true;
    if (await shared.store.isReleased(task.id)) break;
    await sleep(shared.pollMs);
  }
  return !(await shared.store.takeApproval(task.id, approvalId));
}

/** A little longer than the host lets a call live. */
const STALE_EXTRA_MS = 20_000;
/** A decision made without the run may still be carried out for this long. */
const DECISION_WORK_MS = 60_000;

/**
 * A run whose call has ended can no longer change its own row. True when the
 * row was brought to its end here, so nothing shows as working for ever.
 */
export async function settleStaleRun(repo: TaskRepository, shared: SharedRuns, detail: TaskDetail): Promise<boolean> {
  if (detail.status === "completed" || detail.status === "failed") return false;
  const now = Date.now();
  if (now - Date.parse(detail.started_at ?? detail.created_at) < shared.callLimitMs + STALE_EXTRA_MS) return false;
  const finished = { finished_at: new Date(now).toISOString() };
  const approvals = detail.approvals.map((row) => ({
    decided: row.decided_at === null ? null : Date.parse(row.decided_at),
    status: row.effective_status ?? effectiveApprovalStatus(
      { status: asApprovalStatus(row.status), created_at: row.created_at ?? detail.created_at, payload: row.payload ?? null } as Pick<ApprovalRow, "status" | "created_at" | "payload">,
      detail.status,
      now,
    ),
  }));
  if (approvals.some((row) => row.status === "pending")) return false;
  if (approvals.some((row) => row.decided !== null && row.status !== "expired" && now - row.decided < DECISION_WORK_MS)) return false;
  if (detail.status === "waiting_approval" && approvals.some((row) => row.status === "expired")) {
    await repo.setTaskSummary(detail.id, "The approval timed out, so nothing was sent or changed.");
    await repo.setTaskStatus(detail.id, "completed", finished);
  } else {
    await repo.setTaskError(detail.id, "The task stopped before it was finished. Please try again.");
    await repo.setTaskStatus(detail.id, "failed", finished);
  }
  return true;
}
