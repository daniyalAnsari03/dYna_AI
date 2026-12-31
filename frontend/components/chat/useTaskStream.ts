"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  authHeaders,
  getTask,
  refreshSessionToken,
} from "@/lib/api";
import { getEngine, getEngineBaseUrl } from "@/lib/engine";
import {
  applyReviewEvent,
  EMPTY_REVIEW_STATE,
  mergeReviewState,
  type ReviewEventName,
} from "@/lib/reviewState";
import {
  applyTeamEvent,
  EMPTY_TEAM_STATE,
  mergeTeamState,
} from "@/lib/teamState";
import type {
  AgentTextBlock,
  ApprovalRecord,
  DatabaseApprovalPayload,
  McpApprovalPayload,
  EmailApprovalPayload,
  EmailAttachment,
  MemorySuggestedEvent,
  PendingApproval,
  ReviewState,
  TaskDetail,
  TeamState,
} from "@/lib/types";
import { FINAL_STATUSES } from "./constants";
import { useRunLifecycle } from "./hooks";

type StreamStatus = "connecting" | "live" | "reconnecting";

type StreamEntry = {
  runId: string;
  detail: TaskDetail;
  at: number;
};

/** A closable stream; the fetch reader replaces EventSource 1:1. */
type StreamHandle = { close: () => void };

const THROTTLE_MS = 400;

// Reconnect backoff for the fetch-based stream (EventSource used to retry on
// its own at roughly this cadence). Polling keeps the data flowing meanwhile.
const STREAM_RETRY_MIN_MS = 1_000;
const STREAM_RETRY_MAX_MS = 15_000;
// SSE frame boundary; sse-starlette separates lines with CRLF.
const SSE_FRAME_SEPARATOR = /\r\n\r\n|\n\n|\r\r/;

const STREAM_EVENTS = [
  "task_started",
  "step_started",
  "tool_started",
  "tool_finished",
  "step_done",
  "progress",
  "task_completed",
  "task_failed",
] as const;

const TEXT_EVENTS = ["snapshot", "text_delta", "text_done"] as const;

const APPROVAL_EVENTS = ["approval_required", "approval_decided"] as const;

const TEAM_EVENTS = [
  "team_planned",
  "agent_started",
  "agent_done",
  "agent_failed",
  "subtask_started",
  "subtask_done",
  "subtask_failed",
  "subtask_skipped",
] as const;

const REVIEW_EVENTS = [
  "review_started",
  "review_check_finished",
  "review_done",
] as const;

const MEMORY_EVENTS = ["memory_suggested"] as const;

type ApprovalEventName = (typeof APPROVAL_EVENTS)[number];
type TeamEventName = (typeof TEAM_EVENTS)[number];
type MemoryEventName = (typeof MEMORY_EVENTS)[number];

function isMemorySuggestedEvent(value: unknown): value is MemorySuggestedEvent {
  if (value === null || typeof value !== "object") return false;
  const count = (value as { count?: unknown }).count;
  return typeof count === "number" && Number.isInteger(count) && count > 0;
}

function isFinalStatus(status: string) {
  return FINAL_STATUSES.includes(status as (typeof FINAL_STATUSES)[number]);
}

function normalizeAttachments(value: unknown): EmailAttachment[] {
  if (!Array.isArray(value)) return [];
  const list: EmailAttachment[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const entry = item as { id?: unknown; name?: unknown };
    if (typeof entry.id !== "string" || typeof entry.name !== "string") continue;
    list.push({ id: entry.id, name: entry.name });
  }
  return list;
}

function normalizeAttachmentNames(value: unknown): EmailAttachment[] {
  if (!Array.isArray(value)) return [];
  const list: EmailAttachment[] = [];
  for (const name of value) {
    if (typeof name === "string") {
      list.push({ id: "", name });
    }
  }
  return list;
}

function normalizePayload(value: unknown): EmailApprovalPayload | null {
  if (!value || typeof value !== "object") return null;
  const entry = value as Record<string, unknown>;
  const to = Array.isArray(entry.to)
    ? entry.to.filter((item): item is string => typeof item === "string")
    : [];
  const subject = typeof entry.subject === "string" ? entry.subject : "";
  const body = typeof entry.body === "string" ? entry.body : "";
  let attachments = normalizeAttachments(entry.attachments);
  if (!attachments.length) {
    attachments = normalizeAttachmentNames(entry.attachment_names);
  }
  if (!to.length && !subject && !body && attachments.length === 0) return null;
  return { to, subject, body, attachments };
}

const DATABASE_TOOLS = new Set([
  "list_tables",
  "describe_table",
  "show_rows",
  "count_rows",
  "sum_and_group",
  "add_row",
  "update_row",
  "delete_row",
]);

/** True for an approval of one of the 8 database tools (Part B). */
export function isDatabaseAction(action: string): boolean {
  return DATABASE_TOOLS.has(action);
}

function plainRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function normalizeDatabasePayload(value: unknown): DatabaseApprovalPayload | null {
  const entry = plainRecord(value);
  if (entry === null || entry.kind !== "database" || typeof entry.tool !== "string") {
    return null;
  }
  const text = (item: unknown): string | null => (typeof item === "string" ? item : null);
  return {
    connection_id: text(entry.connection_id),
    request: plainRecord(entry.request),
    connection_name: text(entry.connection_name) ?? "Database",
    tool: entry.tool,
    title: text(entry.title) ?? entry.tool,
    table: text(entry.table),
    row_key: text(entry.row_key),
    summary: text(entry.summary) ?? "",
    old_values: plainRecord(entry.old_values),
    new_values: plainRecord(entry.new_values),
  };
}

export function normalizeMcpPayload(value: unknown): McpApprovalPayload | null {
  const entry = plainRecord(value);
  if (entry === null || entry.kind !== "mcp" || typeof entry.tool !== "string") return null;
  return {
    connection_name: typeof entry.connection_name === "string" ? entry.connection_name : "Connector",
    tool: entry.tool,
    title: typeof entry.title === "string" ? entry.title : null,
    arguments: plainRecord(entry.arguments) ?? {},
  };
}

function normalizePendingApproval(row: unknown): PendingApproval | null {
  if (!row || typeof row !== "object") return null;
  const entry = row as { id?: unknown; action?: unknown; status?: unknown; payload?: unknown };
  if (typeof entry.id !== "string") return null;
  const database = normalizeDatabasePayload(entry.payload);
  const mcp = normalizeMcpPayload(entry.payload);
  return {
    id: entry.id,
    action: typeof entry.action === "string" ? entry.action : "",
    payload: database === null && mcp === null ? normalizePayload(entry.payload) : null,
    database,
    mcp,
    status: typeof entry.status === "string" ? entry.status : "pending",
  };
}

function normalizeApprovalRecord(row: unknown): ApprovalRecord | null {
  if (!row || typeof row !== "object") return null;
  const entry = row as {
    id?: unknown;
    action?: unknown;
    status?: unknown;
    effective_status?: unknown;
    execution_status?: unknown;
    execution_error?: unknown;
    decided_at?: unknown;
    message?: unknown;
  };
  if (typeof entry.id !== "string") return null;
  return {
    id: entry.id,
    action: typeof entry.action === "string" ? entry.action : "",
    status: typeof entry.status === "string" ? entry.status : "pending",
    effective_status:
      typeof entry.effective_status === "string" ? entry.effective_status : null,
    execution_status:
      entry.execution_status === "ok" || entry.execution_status === "failed"
        ? entry.execution_status
        : null,
    execution_error:
      typeof entry.execution_error === "string" ? entry.execution_error : null,
    decided_at: typeof entry.decided_at === "string" ? entry.decided_at : null,
    message: typeof entry.message === "string" ? entry.message : null,
  };
}

function normalizeApprovalList(value: unknown): ApprovalRecord[] {
  if (!Array.isArray(value)) return [];
  const list: ApprovalRecord[] = [];
  for (const row of value) {
    const record = normalizeApprovalRecord(row);
    if (record) list.push(record);
  }
  return list;
}

function sortedBlocks(blocks: AgentTextBlock[]): AgentTextBlock[] {
  return [...blocks].sort(
    (left, right) => left.step_index - right.step_index || left.agent.localeCompare(right.agent),
  );
}

function isAbortError(reason: unknown): boolean {
  return reason instanceof DOMException && reason.name === "AbortError";
}

/** Sleep that resolves early when the stream is closed. */
function sleepUntilAborted(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const done = () => {
      if (timer !== null) clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}

/** Dispatch one complete SSE frame to the event handler (ignores comments). */
function dispatchSseFrame(
  raw: string,
  onEvent: (name: string, data: string) => void,
): void {
  let eventName = "message";
  const dataLines: string[] = [];
  for (const line of raw.split(/\r\n|\r|\n/)) {
    if (!line || line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") {
      eventName = value || "message";
    } else if (field === "data") {
      dataLines.push(value);
    }
  }
  if (dataLines.length > 0) onEvent(eventName, dataLines.join("\n"));
}

/** Read an SSE response body and hand each frame to `onEvent`. */
async function readEventStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (name: string, data: string) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let separator = SSE_FRAME_SEPARATOR.exec(buffer);
      while (separator) {
        const raw = buffer.slice(0, separator.index);
        buffer = buffer.slice(separator.index + separator[0].length);
        dispatchSseFrame(raw, onEvent);
        separator = SSE_FRAME_SEPARATOR.exec(buffer);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export function useTaskStream(runId: string | null, onFinished: () => void) {
  const polled = useRunLifecycle(runId, onFinished);
  const [status, setStatus] = useState<StreamStatus>("connecting");
  const [streamEntry, setStreamEntry] = useState<StreamEntry | null>(null);
  const [textBlocks, setTextBlocks] = useState<AgentTextBlock[]>([]);
  const [approvalLog, setApprovalLog] = useState<ApprovalRecord[]>([]);
  const [pendingApproval, setPendingApproval] = useState<PendingApproval | null>(
    null,
  );
  const [eventTeamState, setEventTeamState] = useState<TeamState>(EMPTY_TEAM_STATE);
  const [eventReviewState, setEventReviewState] =
    useState<ReviewState>(EMPTY_REVIEW_STATE);
  const [memorySuggestions, setMemorySuggestions] = useState(0);

  // approval ids already proven decided in this session; a stale detail
  // response must never reopen a settled approval
  const settledRef = useRef(new Map<string, string>());
  const applyDetailRef = useRef<((detail: TaskDetail) => void) | null>(null);
  // the live stream, so the polling hook's verdicts can close it from outside
  const sourceRef = useRef<StreamHandle | null>(null);

  // reset the stream state per run while rendering (adjusted state, no effect)
  const [adjustedRunId, setAdjustedRunId] = useState(runId);
  if (adjustedRunId !== runId) {
    setAdjustedRunId(runId);
    setStatus("connecting");
    setTextBlocks([]);
    setApprovalLog([]);
    setPendingApproval(null);
    setEventTeamState(EMPTY_TEAM_STATE);
    setEventReviewState(EMPTY_REVIEW_STATE);
    setMemorySuggestions(0);
  }

  useEffect(() => {
    settledRef.current.clear();
    applyDetailRef.current = null;
  }, [runId]);

  const mergeApprovalRecord = useCallback(
    (record: ApprovalRecord) => {
      setApprovalLog((current) => {
        const existing = current.findIndex((item) => item.id === record.id);
        if (existing < 0) return [...current, record];
        const next = [...current];
        next[existing] = {
          ...next[existing],
          ...record,
          action: record.action || next[existing].action,
          message: record.message ?? next[existing].message ?? null,
        };
        return next;
      });
    },
    [],
  );

  const settleApproval = useCallback(
    (approvalId: string, decisionStatus: string, message?: string | null) => {
      settledRef.current.set(approvalId, decisionStatus);
      mergeApprovalRecord({
        id: approvalId,
        action: "",
        status: decisionStatus,
        decided_at: null,
        message: message ?? null,
      });
      setPendingApproval((current) =>
        current && current.id === approvalId ? null : current,
      );
    },
    [mergeApprovalRecord],
  );

  const noteApproval = useCallback(
    (approvalId: string, action: string, message: string) => {
      mergeApprovalRecord({
        id: approvalId,
        action,
        status: "pending",
        decided_at: null,
        message,
      });
    },
    [mergeApprovalRecord],
  );

  const rebuildApprovals = useCallback(
    (detail: TaskDetail) => {
      const settled = settledRef.current;
      if (Array.isArray(detail.approvals)) {
        const records = normalizeApprovalList(detail.approvals).map((record) => {
          if (record.status === "pending") {
            const settledStatus = settled.get(record.id);
            if (settledStatus) {
              return { ...record, status: settledStatus };
            }
          }
          return record;
        });
        setApprovalLog((current) => {
          const messages = new Map(
            current.map((record) => [record.id, record.message]),
          );
          return records.map((record) => ({
            ...record,
            message: record.message ?? messages.get(record.id) ?? null,
          }));
        });
      }
      const pending = normalizePendingApproval(detail.pending_approval);
      if (pending && !settled.has(pending.id)) {
        setPendingApproval((current) =>
          current && current.id === pending.id && current.payload
            ? { ...pending, payload: current.payload }
            : pending,
        );
      } else {
        // the authoritative detail has no pending approval: anything local
        // left over from an event is stale now
        setPendingApproval(null);
      }
    },
    [],
  );

  // Stream-delivered detail rebuilds event state; polling detail is merged
  // below without mutating an effect.
  const rebuildTeam = useCallback((detail: TaskDetail) => {
    setEventTeamState((current) => mergeTeamState(current, detail));
  }, []);

  const rebuildReview = useCallback((detail: TaskDetail) => {
    setEventReviewState((current) => mergeReviewState(current, detail));
  }, []);

  const refreshTask = useCallback(() => {
    if (!runId) return;
    void getTask(runId)
      .then((detail) => {
        applyDetailRef.current?.(detail);
      })
      .catch(() => {
        // keep the polling fallback working on its own
      });
  }, [runId]);

  useEffect(() => {
    if (!runId || typeof window === "undefined") {
      return;
    }

    let active = true;
    let final = false;
    let snapshotReceived = false;
    // the server ends the stream right after task_completed/task_failed: that is
    // a normal close, not a dropped connection
    let terminalSeen = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const lastFetch = { at: 0 };
    // One controller for the whole fetch-based stream: abort() cancels the
    // in-flight request (or the reconnect wait) and stops the reader loop.
    const lifetime = new AbortController();
    const closeSource = () => {
      if (!lifetime.signal.aborted) lifetime.abort();
      sourceRef.current = null;
    };
    const handleDetail = (detail: TaskDetail) => {
      if (!active) return;
      rebuildApprovals(detail);
      rebuildTeam(detail);
      rebuildReview(detail);
      setStreamEntry({ runId, detail, at: Date.now() });
      if (isFinalStatus(detail.status)) {
        final = true;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        if (snapshotReceived) {
          closeSource();
        }
      }
    };
    applyDetailRef.current = handleDetail;

    const applyApprovalSnapshot = (raw: unknown) => {
      if (!active || getEngine() === "ts") return;
      const records = normalizeApprovalList(raw);
      if (records.length === 0) return;
      const settled = settledRef.current;
      let pending: PendingApproval | null = null;
      if (Array.isArray(raw)) {
        for (const item of raw) {
          if (!item || typeof item !== "object") continue;
          const entry = item as { id?: unknown; status?: unknown };
          if (typeof entry.id !== "string" || entry.status !== "pending") continue;
          if (settled.has(entry.id)) continue;
          const normalized = normalizePendingApproval(item);
          if (normalized) pending = normalized;
        }
      }
      const currentPending = pending;
      const resolved = records.map((record) => {
        if (record.status === "pending") {
          const settledStatus = settled.get(record.id);
          if (settledStatus) {
            return { ...record, status: settledStatus };
          }
        }
        return record;
      });
      setApprovalLog((current) => {
        const messages = new Map(
          current.map((record) => [record.id, record.message]),
        );
        return resolved.map((record) => ({
          ...record,
          message: record.message ?? messages.get(record.id) ?? null,
        }));
      });
      if (currentPending) {
        setPendingApproval((current) =>
          current && current.id === currentPending.id && current.payload
            ? { ...currentPending, payload: current.payload }
            : currentPending,
        );
      } else {
        setPendingApproval(null);
      }
    };

    const findBlock = (
      blocks: AgentTextBlock[],
      agent: string,
      stepIndex: number,
    ) =>
      blocks.find(
        (block) => block.agent === agent && block.step_index === stepIndex,
      );

    const handleApprovalEvent = (name: ApprovalEventName, data: unknown) => {
      if (!active) return;
      const payload = data as {
        approval_id?: unknown;
        action?: unknown;
        payload?: unknown;
        decision?: unknown;
      } | null;
      const approvalId =
        typeof payload?.approval_id === "string" ? payload.approval_id : null;
      if (!approvalId) return;
      if (name === "approval_required") {
        if (settledRef.current.has(approvalId)) return;
        const action = typeof payload?.action === "string" ? payload.action : "";
        const normalized = normalizePendingApproval({
          id: approvalId,
          action,
          payload: payload?.payload ?? null,
          status: "pending",
        });
        mergeApprovalRecord({
          id: approvalId,
          action,
          status: "pending",
          decided_at: null,
          message: null,
        });
        if (normalized) {
          setPendingApproval((current) =>
            current && current.id === normalized.id && current.payload
              ? { ...normalized, payload: current.payload }
              : normalized,
          );
        }
        return;
      }
      if (name === "approval_decided") {
        const decision =
          payload?.decision === "approved"
            ? "approved"
            : payload?.decision === "request_changes"
              ? "changes_requested"
              : "rejected";
        settleApproval(approvalId, decision);
      }
    };

    const applyTextPayload = (name: string, data: unknown) => {
      if (!active || (final && name !== "snapshot")) return;
      if (name === "snapshot") {
        const snapshot = data as { texts?: unknown; approvals?: unknown } | null;
        if (Array.isArray(snapshot?.texts)) {
          const blocks: AgentTextBlock[] = [];
          for (const item of snapshot.texts) {
            const entry = item as {
              agent?: unknown;
              step_index?: unknown;
              text?: unknown;
              done?: unknown;
            };
            if (typeof entry.agent !== "string" || typeof entry.text !== "string") {
              continue;
            }
            blocks.push({
              agent: entry.agent,
              step_index:
                typeof entry.step_index === "number" ? entry.step_index : 0,
              text: entry.text,
              done: entry.done === true,
            });
          }
          setTextBlocks(sortedBlocks(blocks));
        }
        if (Array.isArray(snapshot?.approvals)) {
          applyApprovalSnapshot(snapshot?.approvals);
        }
        return;
      }
      const payload = data as {
        agent?: unknown;
        step_index?: unknown;
        delta?: unknown;
        text?: unknown;
      } | null;
      if (typeof payload?.agent !== "string") return;
      const agentName: string = payload.agent;
      const stepIndex: number =
        typeof payload.step_index === "number" ? payload.step_index : 0;
      if (name === "text_delta") {
        if (typeof payload.delta !== "string") return;
        const delta = payload.delta;
        setTextBlocks((current) => {
          const existing = findBlock(current, agentName, stepIndex);
          return existing
            ? current.map((block) =>
                block === existing ? { ...block, text: block.text + delta } : block,
              )
            : [
                ...current,
                { agent: agentName, step_index: stepIndex, text: delta, done: false },
              ];
        });
        return;
      }
      if (name !== "text_done" || typeof payload.text !== "string") return;
      const finalText = payload.text;
      setTextBlocks((current) => {
        const existing = findBlock(current, agentName, stepIndex);
        return existing
          ? current.map((block) =>
              block === existing ? { ...block, text: finalText, done: true } : block,
            )
          : [
              ...current,
              {
                agent: agentName,
                step_index: stepIndex,
                text: finalText,
                done: true,
              },
            ];
      });
    };

    const fetchDetail = () => {
      if (!active || final) return;
      lastFetch.at = Date.now();
      void getTask(runId)
        .then(handleDetail)
        .catch(() => {
          // streaming problems fall back to the existing 2 s polling
        });
    };

    const scheduleFetch = () => {
      if (!active || final) return;
      if (timer) return;
      const since = Date.now() - lastFetch.at;
      if (since >= THROTTLE_MS) {
        fetchDetail();
      } else {
        timer = setTimeout(() => {
          timer = null;
          fetchDetail();
        }, THROTTLE_MS - since);
      }
    };

    // one immediate fetch: a late open or a reload must rebuild the state
    lastFetch.at = Date.now();
    void getTask(runId)
      .then(handleDetail)
      .catch(() => {});

    // Same events as before, now delivered by a fetch reader so the
    // Authorization header can be sent (EventSource cannot send headers).
    const dispatch = (name: string, rawData: string) => {
      let data: unknown = null;
      try {
        data = JSON.parse(rawData) as unknown;
      } catch {
        data = null;
      }
      if (TEXT_EVENTS.includes(name as (typeof TEXT_EVENTS)[number])) {
        applyTextPayload(name, data);
        if (name === "snapshot") {
          snapshotReceived = true;
          if (final) {
            closeSource();
          }
        }
        return;
      }
      if (APPROVAL_EVENTS.includes(name as ApprovalEventName)) {
        handleApprovalEvent(name as ApprovalEventName, data);
        scheduleFetch();
        return;
      }
      if (TEAM_EVENTS.includes(name as TeamEventName)) {
        // Apply immediately, then let the detail fetch confirm the persisted
        // status. Polling keeps working if the stream drops.
        setEventTeamState((current) => applyTeamEvent(current, name, data));
        scheduleFetch();
        return;
      }
      if (REVIEW_EVENTS.includes(name as ReviewEventName)) {
        setEventReviewState((current) =>
          applyReviewEvent(current, name as ReviewEventName, data),
        );
        scheduleFetch();
        return;
      }
      if (MEMORY_EVENTS.includes(name as MemoryEventName)) {
        if (isMemorySuggestedEvent(data)) {
          setMemorySuggestions(data.count);
        }
        return;
      }
      if (name === "task_completed" || name === "task_failed") {
        terminalSeen = true;
        // fetch the finished run now instead of waiting out the throttle
        fetchDetail();
        return;
      }
      if (
        name === "message" ||
        STREAM_EVENTS.includes(name as (typeof STREAM_EVENTS)[number])
      ) {
        scheduleFetch();
      }
    };

    const connect = async () => {
      let retryDelay = STREAM_RETRY_MIN_MS;
      while (active && !final && !lifetime.signal.aborted) {
        try {
          const headers = await authHeaders();
          if (!active || final || lifetime.signal.aborted) return;
          const response = await fetch(
            `${getEngineBaseUrl()}/tasks/${runId}/stream`,
            {
              headers: { Accept: "text/event-stream", ...headers },
              signal: lifetime.signal,
              cache: "no-store",
            },
          );
          if (!active || final || lifetime.signal.aborted) return;
          if (!response.ok || !response.body) {
            if (response.status === 401 || response.status === 503) {
              // Expired browser session or a cold backend JWKS: refresh once
              // now, then the reconnect below fetches with the new token.
              await refreshSessionToken();
            }
            // A rejected stream falls back to the polling below, then retries.
            throw new Error(`Stream unavailable (HTTP ${response.status})`);
          }
          setStatus("live");
          retryDelay = STREAM_RETRY_MIN_MS;
          await readEventStream(response.body, dispatch);
          if (!active || final || lifetime.signal.aborted) return;
          if (terminalSeen) return;
        } catch (reason) {
          if (!active || final || isAbortError(reason)) return;
          // The old EventSource retried on its own; polling keeps the data
          // flowing in the meantime, exactly as before.
          setStatus("reconnecting");
        }
        if (!active || final || lifetime.signal.aborted) return;
        setStatus("reconnecting");
        await sleepUntilAborted(retryDelay, lifetime.signal);
        retryDelay = Math.min(retryDelay * 2, STREAM_RETRY_MAX_MS);
      }
    };

    if (final) {
      // task already reached final state before the stream opened
      closeSource();
    } else {
      sourceRef.current = { close: closeSource };
      void connect();
    }

    return () => {
      active = false;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      // the run changed or the view unmounted: never leave a stream behind
      closeSource();
    };
  }, [
    runId,
    rebuildApprovals,
    rebuildTeam,
    rebuildReview,
    mergeApprovalRecord,
    settleApproval,
    polled.attempt,
  ]);

  // a deleted task and a run we gave up on are both unreachable server-side;
  // the self-retrying stream must not keep hammering it. a reconnect restarts
  // the stream effect above, which opens a fresh one.
  useEffect(() => {
    if (!polled.notFound && !polled.gaveUp && !polled.locked) return;
    sourceRef.current?.close();
    sourceRef.current = null;
  }, [polled.notFound, polled.gaveUp, polled.locked]);

  // SSE can fail entirely; the 2 s polling must keep approvals fresh too.
  useEffect(() => {
    if (runId && polled.task) {
      rebuildApprovals(polled.task);
    }
  }, [runId, polled.task, rebuildApprovals]);

  // the caption only stands in for a stream that is still being retried; once
  // the outage is declared the connection-lost card says it instead
  const reconnecting =
    status === "reconnecting" && !polled.connectionLost;

  // Polling detail rebuilds the team without an effect or animation replay.
  // A stream-delivered detail with a newer timestamp wins over a stale poll.
  const teamState = useMemo(() => {
    const polledEntry =
      polled.updatedAt !== null && polled.task
        ? { detail: polled.task, at: polled.updatedAt }
        : null;
    const streamEntryForRun =
      status !== "reconnecting" && streamEntry?.runId === runId
        ? streamEntry
        : null;
    if (streamEntryForRun && (!polledEntry || streamEntryForRun.at >= polledEntry.at)) {
      return eventTeamState;
    }
    if (polledEntry) return mergeTeamState(eventTeamState, polledEntry.detail);
    return eventTeamState;
  }, [eventTeamState, polled.task, polled.updatedAt, runId, status, streamEntry]);

  const reviewState = useMemo(() => {
    const polledEntry =
      polled.updatedAt !== null && polled.task
        ? { detail: polled.task, at: polled.updatedAt }
        : null;
    const streamEntryForRun =
      status !== "reconnecting" && streamEntry?.runId === runId
        ? streamEntry
        : null;
    if (streamEntryForRun && (!polledEntry || streamEntryForRun.at >= polledEntry.at)) {
      return eventReviewState;
    }
    if (polledEntry) return mergeReviewState(eventReviewState, polledEntry.detail);
    return eventReviewState;
  }, [eventReviewState, polled.task, polled.updatedAt, runId, status, streamEntry]);

  const { task, readAt } = useMemo((): { task: TaskDetail | null; readAt: number } => {
    const none = { task: null, readAt: 0 };
    if (!runId) return none;
    const stream =
      status !== "reconnecting" && streamEntry?.runId === runId
        ? streamEntry
        : null;
    const polledEntry =
      polled.updatedAt !== null && polled.task
        ? { detail: polled.task, at: polled.updatedAt }
        : null;
    const newest = stream && (!polledEntry || stream.at >= polledEntry.at) ? stream : polledEntry;
    return newest ? { task: newest.detail, readAt: newest.at } : none;
  }, [runId, status, streamEntry, polled.task, polled.updatedAt]);

  const error = polled.error;
  const notFound = polled.notFound;
  const loading = runId !== null && task === null && error === null;

  return {
    task,
    /** when that detail was read, so an old one is not taken for news */
    readAt,
    error,
    notFound,
    locked: polled.locked,
    loading,
    reconnecting,
    connectionLost: polled.connectionLost,
    reconnect: polled.reconnect,
    textBlocks,
    memorySuggestions,
    team: teamState.team,
    subtasks: teamState.subtasks,
    reviewState,
    approvals: approvalLog,
    pendingApproval,
    settleApproval,
    noteApproval,
    refreshTask,
  };
}
