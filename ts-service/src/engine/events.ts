import { z } from "zod";
import { teamToolSchema } from "../agents/templates.js";

/**
 * TaskForce engine events. The names and payload fields match the Python
 * SSE engine (backend/app/api/stream.py) so the frontend keeps working
 * unchanged; see specs/engine-core.md.
 */

export const taskStatusSchema = z.enum([
  "queued",
  "running",
  "waiting_approval",
  "completed",
  "failed",
]);

export const stepStatusSchema = z.enum([
  "waiting",
  "working",
  "done",
  "failed",
]);

export const toolCallStatusSchema = z.enum(["running", "ok", "failed"]);

export const snapshotPayloadSchema = z.object({
  task_id: z.string(),
  status: taskStatusSchema,
  agents: z.array(z.string()),
  steps: z.array(
    z.object({
      agent: z.string(),
      step_index: z.number().int(),
      status: stepStatusSchema,
      message: z.string().nullable(),
    }),
  ),
  tools: z.array(
    z.object({
      agent: z.string(),
      tool_name: z.string(),
      status: toolCallStatusSchema,
      input: z.string(),
    }),
  ),
  started_at: z.string().nullable(),
  finished_at: z.string().nullable(),
  elapsed_ms: z.number().int().nullable(),
  texts: z.array(
    z.object({
      agent: z.string(),
      step_index: z.number().int(),
      text: z.string(),
      done: z.boolean(),
    }),
  ),
  approvals: z.array(
    z.object({
      id: z.string(),
      action: z.string(),
      status: z.string(),
      decided_at: z.string().nullable(),
      payload: z.unknown().optional(),
    }),
  ),
});

export const taskStartedPayloadSchema = z.object({
  task_id: z.string(),
  agents: z.array(z.string()),
  status: z.literal("running"),
});

export const memoryUsedPayloadSchema = z.object({
  count: z.number().int().nonnegative(),
  ids: z.array(z.string()),
  categories: z.array(z.string()),
});

export const memorySuggestedPayloadSchema = z.object({
  count: z.number().int().nonnegative(),
});

export const stepStartedPayloadSchema = z.object({
  agent: z.string(),
  step_index: z.number().int(),
});

export const stepDonePayloadSchema = z.object({
  agent: z.string(),
  status: z.enum(["done", "failed"]),
  message: z.string(),
});

export const toolStartedPayloadSchema = z.object({
  agent: z.string(),
  tool_name: z.string(),
  input: z.string(),
});

export const toolFinishedPayloadSchema = z.object({
  agent: z.string(),
  tool_name: z.string(),
  status: z.enum(["ok", "failed"]),
});

export const progressPayloadSchema = z.object({
  step: z.number().int(),
  total: z.number().int(),
  elapsed_ms: z.number().int().nullable(),
});

export const textDeltaPayloadSchema = z.object({
  agent: z.string(),
  step_index: z.number().int(),
  delta: z.string(),
});

export const textDonePayloadSchema = z.object({
  agent: z.string(),
  step_index: z.number().int(),
  text: z.string(),
});

export const taskCompletedPayloadSchema = z.object({
  task_id: z.string(),
});

export const taskFailedPayloadSchema = z.object({
  task_id: z.string(),
  error: z.string().optional(),
});

export const approvalRequiredPayloadSchema = z.object({
  approval_id: z.string(),
  action: z.string(),
  payload: z.unknown(),
});

export const approvalDecidedPayloadSchema = z.object({
  approval_id: z.string(),
  decision: z.enum(["approved", "rejected", "request_changes"]),
  comment_present: z.boolean().optional(),
});

export const teamPlannedPayloadSchema = z.object({
  task_id: z.string(),
  source: z.enum(["planned", "fallback"]),
  attempts: z.union([z.literal(1), z.literal(2)]),
  agents: z.array(
    z.object({
      template: z.string(),
      name: z.string(),
      position: z.number().int(),
      tools: z.array(teamToolSchema),
      instance_id: z.string().optional(),
    }),
  ),
});

export const agentStartedPayloadSchema = z.object({
  task_id: z.string(),
  template: z.string(),
  agent: z.string(),
  position: z.number().int(),
  instance_id: z.string().optional(),
});

export const agentDonePayloadSchema = z.object({
  task_id: z.string(),
  template: z.string(),
  agent: z.string(),
  position: z.number().int(),
  output: z.string(),
  instance_id: z.string().optional(),
});

export const agentFailedPayloadSchema = z.object({
  task_id: z.string(),
  template: z.string(),
  agent: z.string(),
  position: z.number().int(),
  error: z.string(),
  instance_id: z.string().optional(),
});

export const subtaskStartedPayloadSchema = z.object({
  task_id: z.string(),
  subtask_id: z.string(),
  title: z.string(),
  agent_instance_id: z.string(),
  attempt: z.number().int(),
});

export const subtaskDonePayloadSchema = z.object({
  task_id: z.string(),
  subtask_id: z.string(),
  title: z.string(),
  output: z.string(),
});

export const subtaskFailedPayloadSchema = z.object({
  task_id: z.string(),
  subtask_id: z.string(),
  title: z.string(),
  error: z.string(),
  attempt: z.number().int(),
});

export const subtaskSkippedPayloadSchema = z.object({
  task_id: z.string(),
  subtask_id: z.string(),
  title: z.string(),
  reason: z.string(),
});

export const reviewStartedPayloadSchema = z.object({
  task_id: z.string(),
  attempt: z.number().int().positive(),
});

export const reviewCheckFinishedPayloadSchema = z.object({
  task_id: z.string(),
  attempt: z.number().int().positive(),
  id: z.string(),
  label: z.string(),
  status: z.enum(["passed", "failed", "skipped"]),
});

export const reviewDonePayloadSchema = z.object({
  task_id: z.string(),
  attempt: z.number().int().positive(),
  status: z.enum(["passed", "failed"]),
  revision_requested: z.boolean().optional(),
});

export const taskEventSchema = z.discriminatedUnion("name", [
  z.object({ name: z.literal("snapshot"), data: snapshotPayloadSchema }),
  z.object({ name: z.literal("task_started"), data: taskStartedPayloadSchema }),
  z.object({ name: z.literal("memory_used"), data: memoryUsedPayloadSchema }),
  z.object({
    name: z.literal("memory_suggested"),
    data: memorySuggestedPayloadSchema,
  }),
  z.object({ name: z.literal("step_started"), data: stepStartedPayloadSchema }),
  z.object({ name: z.literal("step_done"), data: stepDonePayloadSchema }),
  z.object({ name: z.literal("tool_started"), data: toolStartedPayloadSchema }),
  z.object({
    name: z.literal("tool_finished"),
    data: toolFinishedPayloadSchema,
  }),
  z.object({ name: z.literal("progress"), data: progressPayloadSchema }),
  z.object({ name: z.literal("text_delta"), data: textDeltaPayloadSchema }),
  z.object({ name: z.literal("text_done"), data: textDonePayloadSchema }),
  z.object({
    name: z.literal("task_completed"),
    data: taskCompletedPayloadSchema,
  }),
  z.object({ name: z.literal("task_failed"), data: taskFailedPayloadSchema }),
  z.object({
    name: z.literal("approval_required"),
    data: approvalRequiredPayloadSchema,
  }),
  z.object({
    name: z.literal("approval_decided"),
    data: approvalDecidedPayloadSchema,
  }),
  z.object({ name: z.literal("team_planned"), data: teamPlannedPayloadSchema }),
  z.object({ name: z.literal("agent_started"), data: agentStartedPayloadSchema }),
  z.object({ name: z.literal("agent_done"), data: agentDonePayloadSchema }),
  z.object({ name: z.literal("agent_failed"), data: agentFailedPayloadSchema }),
  z.object({
    name: z.literal("subtask_started"),
    data: subtaskStartedPayloadSchema,
  }),
  z.object({ name: z.literal("subtask_done"), data: subtaskDonePayloadSchema }),
  z.object({
    name: z.literal("subtask_failed"),
    data: subtaskFailedPayloadSchema,
  }),
  z.object({
    name: z.literal("subtask_skipped"),
    data: subtaskSkippedPayloadSchema,
  }),
  z.object({
    name: z.literal("review_started"),
    data: reviewStartedPayloadSchema,
  }),
  z.object({
    name: z.literal("review_check_finished"),
    data: reviewCheckFinishedPayloadSchema,
  }),
  z.object({ name: z.literal("review_done"), data: reviewDonePayloadSchema }),
]);

export type TaskEvent = z.infer<typeof taskEventSchema>;
export type TaskEventName = TaskEvent["name"];
export type TaskEventListener = (event: TaskEvent) => void;

/** Replay buffer size for late subscribers. */
const REPLAY_BUFFER_LIMIT = 200;

/** Delay before a finished task's replay buffer is dropped. */
const BUFFER_CLEANUP_DELAY_MS = 5 * 60_000;

const TERMINAL_EVENT_NAMES: ReadonlySet<TaskEventName> = new Set([
  "task_completed",
  "task_failed",
]);

/**
 * Per-task in-memory pub/sub for TaskForce events.
 *
 * `publish` validates every event against the schema, appends it to the
 * task's replay buffer (last REPLAY_BUFFER_LIMIT events so a late subscriber
 * can catch up via `replay`) and fans it out to the task's subscribers.
 * Listener errors never break the publisher. Once a task_completed /
 * task_failed event went through, the buffer is dropped a few minutes later
 * so finished tasks do not leak memory.
 */
export class TaskEventBus {
  private readonly listeners = new Map<string, Set<TaskEventListener>>();
  private readonly buffers = new Map<string, TaskEvent[]>();
  private readonly cleanupTimers = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();

  /** Registers a listener for one task; returns its unsubscribe function. */
  subscribe(taskId: string, listener: TaskEventListener): () => void {
    let set = this.listeners.get(taskId);
    if (set === undefined) {
      set = new Set();
      this.listeners.set(taskId, set);
    }
    set.add(listener);
    return () => {
      this.unsubscribe(taskId, listener);
    };
  }

  unsubscribe(taskId: string, listener: TaskEventListener): void {
    const set = this.listeners.get(taskId);
    if (set === undefined) {
      return;
    }
    set.delete(listener);
    if (set.size === 0) {
      this.listeners.delete(taskId);
    }
  }

  /** Buffered events for a late subscriber (up to REPLAY_BUFFER_LIMIT). */
  replay(taskId: string): TaskEvent[] {
    const buffer = this.buffers.get(taskId);
    return buffer === undefined ? [] : [...buffer];
  }

  /** Validates the event, buffers it, then fans it out to the subscribers. */
  publish(taskId: string, event: TaskEvent): void {
    const parsed = taskEventSchema.safeParse(event);
    if (!parsed.success) {
      const name = typeof event?.name === "string" ? event.name : "(unknown)";
      throw new Error(
        `Invalid task event "${name}" for task ${taskId}: ${parsed.error.message}`,
      );
    }

    const validEvent = parsed.data;
    if (!TERMINAL_EVENT_NAMES.has(validEvent.name)) {
      // The task is still active: a pending buffer cleanup must not drop it.
      this.cancelBufferCleanup(taskId);
    }

    let buffer = this.buffers.get(taskId);
    if (buffer === undefined) {
      buffer = [];
      this.buffers.set(taskId, buffer);
    }
    buffer.push(validEvent);
    if (buffer.length > REPLAY_BUFFER_LIMIT) {
      buffer.splice(0, buffer.length - REPLAY_BUFFER_LIMIT);
    }

    const subscribers = this.listeners.get(taskId);
    if (subscribers !== undefined) {
      for (const listener of [...subscribers]) {
        try {
          listener(validEvent);
        } catch {
          // A broken subscriber must not break the publisher or the others.
        }
      }
    }

    if (TERMINAL_EVENT_NAMES.has(validEvent.name)) {
      this.scheduleBufferCleanup(taskId);
    }
  }

  /** Drops every buffer, listener set and pending cleanup timer. */
  clear(): void {
    for (const timer of this.cleanupTimers.values()) {
      clearTimeout(timer);
    }
    this.cleanupTimers.clear();
    this.buffers.clear();
    this.listeners.clear();
  }

  private scheduleBufferCleanup(taskId: string): void {
    this.cancelBufferCleanup(taskId);
    const timer = setTimeout(() => {
      this.buffers.delete(taskId);
      this.cleanupTimers.delete(taskId);
    }, BUFFER_CLEANUP_DELAY_MS);
    timer.unref();
    this.cleanupTimers.set(taskId, timer);
  }

  private cancelBufferCleanup(taskId: string): void {
    const timer = this.cleanupTimers.get(taskId);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.cleanupTimers.delete(taskId);
    }
  }
}
