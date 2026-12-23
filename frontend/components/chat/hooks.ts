"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { getTask, listTasks } from "@/lib/api";
import {
  friendlyErrorMessage,
  isApiError,
  taskNotFoundMessage,
} from "@/lib/errors";
import {
  getServerToolPrefsSnapshot,
  getToolPrefsSnapshot,
  subscribeToolPrefs,
  toggleApprovalPref,
  toggleToolPref,
} from "@/lib/toolPrefs";
import type { TaskDetail, TaskListItem } from "@/lib/types";
import { FINAL_STATUSES, type ToolName } from "./constants";

export function useToolState() {
  const prefs = useSyncExternalStore(
    subscribeToolPrefs,
    getToolPrefsSnapshot,
    getServerToolPrefsSnapshot,
  );

  const toggleTool = useCallback((name: ToolName) => {
    toggleToolPref(name);
  }, []);

  const toggleApproval = useCallback(() => {
    toggleApprovalPref();
  }, []);

  return {
    tools: prefs.tools,
    toggleTool,
    requireApproval: prefs.requireApproval,
    toggleApproval,
  };
}

// The last loaded history. Every page has the same sidebar, so moving between
// pages shows it at once and refreshes it quietly. Cleared on log out.
let historyCache: TaskListItem[] | null = null;

export function forgetTaskHistory(): void {
  historyCache = null;
}

// A new chat gets its short name a moment after it was sent. The list is read
// again a few times until the name is there, on whatever page the user is.
const NAME_WAITS_MS = [1_500, 2_000, 3_000, 5_000, 8_000];
const NAME_AGE_MS = 5 * 60_000;
const nameWaits = new Map<string, number>();

/** Milliseconds until the list is worth reading again, or null. */
export function nextNameCheck(tasks: readonly TaskListItem[], now: number): number | null {
  const newest = tasks[0];
  // undefined: this service has no short names; null: not written yet
  if (newest === undefined || newest.title !== null) return null;
  if (Math.abs(now - Date.parse(newest.created_at)) > NAME_AGE_MS) return null;
  const first = tasks.filter((task) => task.conversation_id === newest.conversation_id).length === 1;
  const tries = nameWaits.get(newest.id) ?? 0;
  if (!first || tries >= NAME_WAITS_MS.length) return null;
  nameWaits.set(newest.id, tries + 1);
  return NAME_WAITS_MS[tries];
}

export function useTaskHistory() {
  const [tasks, setTasks] = useState<TaskListItem[]>(() => historyCache ?? []);
  const [loading, setLoading] = useState(() => historyCache === null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const history = await listTasks();
      historyCache = history;
      setTasks(history);
      setError(null);
    } catch (reason) {
      setError(friendlyErrorMessage(reason));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const history = await listTasks();
        if (active) {
          historyCache = history;
          setTasks(history);
          setError(null);
        }
      } catch (reason) {
        if (active) {
          setError(friendlyErrorMessage(reason));
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const wait = nextNameCheck(tasks, Date.now());
    if (wait === null) return;
    const timer = setTimeout(() => void refresh(), wait);
    return () => clearTimeout(timer);
  }, [tasks, refresh]);

  return { tasks, loading, error, refresh };
}

const POLL_INTERVAL_MS = 2000;
const REQUEST_TIMEOUT_MS = 15_000;
// failures before the run is declared "connection lost"
const CONNECTION_LOST_AFTER = 4;
// failures after which polling stops until the user reconnects
const GIVE_UP_AFTER = 10;
const BACKOFF_SCHEDULE_MS = [3000, 6000, 12000, 24000] as const;
const BACKOFF_STEADY_MS = 30_000;

function failureBackoffMs(failures: number) {
  if (failures < 1) return BACKOFF_SCHEDULE_MS[0];
  if (failures <= BACKOFF_SCHEDULE_MS.length) {
    return BACKOFF_SCHEDULE_MS[failures - 1];
  }
  return BACKOFF_STEADY_MS;
}

export function useRunLifecycle(
  runId: string | null,
  onFinished: () => void,
) {
  const [result, setResult] = useState<{
    runId: string;
    task: TaskDetail;
    at: number;
  } | null>(null);
  const [errorResult, setErrorResult] = useState<{
    runId: string;
    error: string;
    notFound: boolean;
    /** the chat needs the PIN first */
    locked?: boolean;
  } | null>(null);
  // the poll attempt that stopped polling for good; keyed by run and attempt so
  // a new run or a reconnect is never reported as given up
  const [gaveUpAttempt, setGaveUpAttempt] = useState<{
    runId: string;
    attempt: number;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);

  const reconnect = useCallback(() => {
    setAttempt((current) => current + 1);
  }, []);

  useEffect(() => {
    if (!runId) {
      return;
    }

    let active = true;
    let nextTimer: ReturnType<typeof setTimeout> | null = null;
    let currentController: AbortController | null = null;
    let consecutiveFailures = 0;
    let wasFinished = false;

    const schedulePoll = (delayMs: number) => {
      if (!active) {
        return;
      }

      if (nextTimer) {
        clearTimeout(nextTimer);
      }

      nextTimer = setTimeout(() => {
        nextTimer = null;
        void poll();
      }, delayMs);
    };

    const poll = async () => {
      if (!active) {
        return;
      }

      currentController = new AbortController();
      const requestTimeout = setTimeout(() => {
        if (active) {
          currentController?.abort();
        }
      }, REQUEST_TIMEOUT_MS);

      try {
        const detail = await getTask(runId, currentController.signal);
        if (!active) {
          return;
        }

        consecutiveFailures = 0;
        setResult({ runId, task: detail, at: Date.now() });
        setErrorResult(null);

        if (
          FINAL_STATUSES.includes(detail.status as (typeof FINAL_STATUSES)[number])
        ) {
          if (!wasFinished) {
            wasFinished = true;
            onFinished();
          }
          return;
        }

        schedulePoll(POLL_INTERVAL_MS);
      } catch (reason) {
        if (!active) {
          return;
        }

        // a deleted task will never come back: stop polling for good
        if (isApiError(reason) && reason.status === 404) {
          setErrorResult({
            runId,
            error: taskNotFoundMessage,
            notFound: true,
          });
          return;
        }

        // locked: the page asks for the PIN and starts again after it
        if (isApiError(reason) && reason.status === 423) {
          setErrorResult({ runId, error: "", notFound: false, locked: true });
          return;
        }

        consecutiveFailures += 1;
        const message = friendlyErrorMessage(reason);

        if (consecutiveFailures >= CONNECTION_LOST_AFTER) {
          setErrorResult({ runId, error: message, notFound: false });
        } else {
          setErrorResult(null);
        }

        // the server is unreachable: stop retrying and let the user decide
        if (consecutiveFailures >= GIVE_UP_AFTER) {
          setGaveUpAttempt({ runId, attempt });
          return;
        }

        schedulePoll(failureBackoffMs(consecutiveFailures));
      } finally {
        clearTimeout(requestTimeout);
        currentController = null;
      }
    };

    void poll();

    return () => {
      active = false;
      if (nextTimer) {
        clearTimeout(nextTimer);
      }
      currentController?.abort();
    };
  }, [runId, onFinished, attempt]);

  const task = runId && result?.runId === runId ? result.task : null;
  const error =
    runId && errorResult?.runId === runId && !errorResult.locked ? errorResult.error : null;
  const notFound = Boolean(
    runId !== null && errorResult?.runId === runId && errorResult.notFound,
  );
  const locked = Boolean(
    runId !== null && errorResult?.runId === runId && errorResult.locked,
  );
  const connectionLost = error !== null && !notFound;
  const gaveUp = Boolean(
    runId !== null &&
      gaveUpAttempt !== null &&
      gaveUpAttempt.runId === runId &&
      gaveUpAttempt.attempt === attempt,
  );
  const loading = runId !== null && task === null && error === null;
  const updatedAt = runId && result?.runId === runId ? result.at : null;

  return {
    task,
    error,
    notFound,
    locked,
    loading,
    updatedAt,
    connectionLost,
    gaveUp,
    attempt,
    reconnect,
  };
}
