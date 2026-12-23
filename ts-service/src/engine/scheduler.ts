import type { ValidatedSubtask } from "../agents/teamPlan.js";
import {
  DEFAULT_SUBTASK_TIMEOUT_MS,
  TEAM_SUBTASK_CONCURRENCY,
} from "../config.js";
import {
  elapsedMs,
  type SubtaskRow,
  type SubtaskStatus,
  type TaskRepository,
} from "../db/repository.js";
import type { TaskEventBus } from "./events.js";

/**
 * Wave scheduler for validated subtasks.
 *
 * Each subtask runs with its own AbortController; production passes that
 * signal into a fresh `run()`/RunState. Only the subtask's own row is written.
 */

export const MAX_DEPENDENCY_OUTPUT_CHARS = 8000;
export const MAX_REVIEWER_DEPENDENCY_OUTPUT_CHARS = 20000;
const MAX_ERROR_CHARS = 300;
const OPENAI_KEY_PATTERN = /\b(?:sk|rk)-[A-Za-z0-9_-]{8,}\b/g;

/**
 * A subtask failure that a second attempt cannot fix (for example the handoff
 * check already gave its one retry). The scheduler marks it failed at once.
 */
export class NonRetryableSubtaskError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NonRetryableSubtaskError";
  }
}

export type SubtaskRunnerInput = {
  subtask: ValidatedSubtask;
  inputText: string;
  signal: AbortSignal;
  attempt: 1 | 2;
  revision?: boolean;
  revisionItems?: readonly string[];
};

export type SubtaskRunner = (input: SubtaskRunnerInput) => Promise<string>;

export type SubtaskSchedulerDeps = {
  taskId: string;
  goal: string;
  startedAt: string;
  planned: readonly ValidatedSubtask[];
  rows: readonly SubtaskRow[];
  repo: TaskRepository;
  bus: TaskEventBus;
  runSubtask: SubtaskRunner;
  timeoutMs?: number;
  concurrency?: number;
  /** Reviewer instance ids get a larger dependency-output window. */
  reviewerInstanceIds?: ReadonlySet<string>;
  revision?: boolean;
  revisionItems?: readonly string[];
};

export type FailedSubtask = {
  subtask: ValidatedSubtask;
  error: string;
  attempt: 2;
};

export type SkippedSubtask = {
  subtask: ValidatedSubtask;
  reason: string;
};

export type SubtaskRunOutcome = {
  outputs: Map<string, string>;
  done: string[];
  failed: FailedSubtask[];
  skipped: SkippedSubtask[];
};

function nowIso(): string {
  return new Date().toISOString();
}

function safeErrorText(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const text = raw.replace(OPENAI_KEY_PATTERN, "[redacted]");
  return text.length <= MAX_ERROR_CHARS
    ? text
    : `${text.slice(0, MAX_ERROR_CHARS)}...`;
}

function shortOutput(text: string): string {
  const value = text.replace(/\s+/g, " ").trim();
  return value.length <= MAX_ERROR_CHARS
    ? value
    : `${value.slice(0, MAX_ERROR_CHARS)}...`;
}

function boundedDependencyOutput(text: string, limit: number): string {
  const value = text.trim();
  return value.length <= limit ? value : `${value.slice(0, limit)}...`;
}

export function buildSubtaskInput(
  goal: string,
  subtask: ValidatedSubtask,
  outputs: ReadonlyMap<string, string>,
  reviewerInstanceIds: ReadonlySet<string> = new Set(),
): string {
  const limit = reviewerInstanceIds.has(subtask.agent_instance_id)
    ? MAX_REVIEWER_DEPENDENCY_OUTPUT_CHARS
    : MAX_DEPENDENCY_OUTPUT_CHARS;
  const lines = [`Original goal: ${goal}`, `Subtask: ${subtask.title}`];
  if (subtask.depends_on.length > 0) {
    lines.push("Dependency outputs:");
    for (const dependency of subtask.depends_on) {
      const output = outputs.get(dependency);
      lines.push(
        `- ${dependency}: ${output === undefined ? "(no output)" : boundedDependencyOutput(output, limit)}`,
      );
    }
  }
  return lines.join("\n");
}

export async function runSubtaskPlan(
  deps: SubtaskSchedulerDeps,
): Promise<SubtaskRunOutcome> {
  const { planned, rows, repo, bus, taskId, goal, startedAt } = deps;
  if (rows.length !== planned.length) {
    throw new Error("The subtask plan could not be persisted.");
  }

  const rowById = new Map<string, SubtaskRow>();
  for (const [index, subtask] of planned.entries()) {
    const row = rows[index];
    if (row === undefined || row.subtask_key !== subtask.id) {
      throw new Error("The subtask plan could not be persisted.");
    }
    rowById.set(subtask.id, row);
  }

  const timeoutMs = deps.timeoutMs ?? DEFAULT_SUBTASK_TIMEOUT_MS;
  const concurrency = Math.min(
    Math.max(1, deps.concurrency ?? TEAM_SUBTASK_CONCURRENCY),
    TEAM_SUBTASK_CONCURRENCY,
  );

  const statusById = new Map<string, SubtaskStatus>(
    planned.map((subtask) => [subtask.id, "waiting"]),
  );
  const outputs = new Map<string, string>();
  const done: string[] = [];
  const failed: FailedSubtask[] = [];
  const skipped: SkippedSubtask[] = [];
  const pending = new Set(planned.map((subtask) => subtask.id));

  const publishProgress = (): void => {
    const finished = [...statusById.values()].filter(
      (status) =>
        status === "done" || status === "failed" || status === "skipped",
    ).length;
    bus.publish(taskId, {
      name: "progress",
      data: {
        step: finished,
        total: planned.length,
        elapsed_ms: elapsedMs(startedAt, nowIso()),
      },
    });
  };

  const markSkipped = async (
    subtask: ValidatedSubtask,
    reason: string,
  ): Promise<void> => {
    const row = rowById.get(subtask.id);
    if (row === undefined) {
      return;
    }
    await repo.setSubtaskStatus(row.id, {
      status: "skipped",
      error: reason,
      finished_at: nowIso(),
    });
    statusById.set(subtask.id, "skipped");
    pending.delete(subtask.id);
    skipped.push({ subtask, reason });
    bus.publish(taskId, {
      name: "subtask_skipped",
      data: {
        task_id: taskId,
        subtask_id: row.id,
        title: subtask.title,
        reason,
      },
    });
    publishProgress();
  };

  const runOne = async (subtask: ValidatedSubtask): Promise<void> => {
    const row = rowById.get(subtask.id);
    if (row === undefined) {
      throw new Error("The subtask plan could not be persisted.");
    }
    let failedNow = false;
    for (const attempt of [1, 2] as const) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      timer.unref();
      await repo.setSubtaskStatus(row.id, {
        status: "working",
        attempt,
        started_at: nowIso(),
        error: null,
        output: null,
      });
      bus.publish(taskId, {
        name: "subtask_started",
        data: {
          task_id: taskId,
          subtask_id: row.id,
          title: subtask.title,
          agent_instance_id: subtask.agent_instance_id,
          attempt,
        },
      });
      try {
        const output = await deps.runSubtask({
          subtask,
          inputText: buildSubtaskInput(
            goal,
            subtask,
            outputs,
            deps.reviewerInstanceIds,
          ),
          signal: controller.signal,
          attempt,
          revision: deps.revision === true,
          revisionItems: deps.revisionItems,
        });
        await repo.setSubtaskStatus(row.id, {
          status: "done",
          output,
          error: null,
          finished_at: nowIso(),
        });
        statusById.set(subtask.id, "done");
        outputs.set(subtask.id, output);
        done.push(subtask.id);
        bus.publish(taskId, {
          name: "subtask_done",
          data: {
            task_id: taskId,
            subtask_id: row.id,
            title: subtask.title,
            output: shortOutput(output),
          },
        });
        publishProgress();
        break;
      } catch (error) {
        if (attempt === 1 && !(error instanceof NonRetryableSubtaskError)) {
          continue;
        }
        const message = safeErrorText(error);
        await repo.setSubtaskStatus(row.id, {
          status: "failed",
          error: message,
          finished_at: nowIso(),
        });
        statusById.set(subtask.id, "failed");
        failed.push({ subtask, error: message, attempt: 2 });
        // A non-retryable failure can end on attempt 1; never start attempt 2.
        failedNow = true;
        bus.publish(taskId, {
          name: "subtask_failed",
          data: {
            task_id: taskId,
            subtask_id: row.id,
            title: subtask.title,
            error: message,
            attempt,
          },
        });
        publishProgress();
      } finally {
        clearTimeout(timer);
      }
      if (failedNow) {
        break;
      }
    }
    pending.delete(subtask.id);
  };

  while (pending.size > 0) {
    let changed = true;
    while (changed) {
      changed = false;
      for (const subtask of planned) {
        if (
          !pending.has(subtask.id) ||
          statusById.get(subtask.id) !== "waiting"
        ) {
          continue;
        }
        const blocker = subtask.depends_on.find(
          (dependency) =>
            statusById.get(dependency) === "failed" ||
            statusById.get(dependency) === "skipped",
        );
        if (blocker !== undefined) {
          await markSkipped(
            subtask,
            `Dependency "${blocker}" did not finish successfully.`,
          );
          changed = true;
        }
      }
    }
    if (pending.size === 0) {
      break;
    }

    const wave = planned
      .filter(
        (subtask) =>
          pending.has(subtask.id) &&
          subtask.depends_on.every(
            (dependency) => statusById.get(dependency) === "done",
          ),
      )
      .slice(0, concurrency);
    if (wave.length === 0) {
      throw new Error(
        "The team could not build a final report: no subtask can make progress.",
      );
    }
    await Promise.all(wave.map(runOne));
  }

  return { outputs, done, failed, skipped };
}
