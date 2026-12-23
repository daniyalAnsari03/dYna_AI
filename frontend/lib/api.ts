import type { WorkbookPreview } from "@/lib/sheetPreview";
import type {
  AgentTemplate,
  ApprovalCenterItem,
  ApprovalDecision,
  ApprovalDecisionResponse,
  ApprovalListQuery,
  CreateTaskRequest,
  CreateTaskResponse,
  FileDownload,
  Memory,
  MemoryInput,
  MemorySettings,
  MemorySettingsInput,
  MemoryCategory,
  ModelPrice,
  TaskListItem,
  TaskDetail,
  TaskResult,
  UsageAlertsResponse,
  UsageBudget,
  UsageBudgetInput,
  UsageDailyRow,
  UsageAgentRow,
  UsagePricingInput,
  UsagePricingResponse,
  UsageSummary,
  UsageTaskRow,
  UsageWindow,
} from "./types";
import { ApiError, NetworkError, TimeoutError } from "./errors";
import { getSupabaseBrowserClient } from "./supabase/client";
import { getEngineBaseUrl } from "./engine";

export { friendlyErrorMessage } from "./errors";
export { ApiError, isApiError } from "./errors";

const CREATE_TASK_TIMEOUT_MS = 30_000;

/**
 * Refreshes the Supabase session once and returns the new access token.
 * Returns null when there is no session to refresh (logged out) or the
 * refresh failed; callers then keep the original error.
 */
export async function refreshSessionToken(): Promise<string | null> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.auth.refreshSession();
    if (error) return null;
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

/**
 * Adds the Supabase access token when a session exists. The backend requires
 * it on every task/file/approval route (an invalid session gets HTTP 401).
 * Also used by the stream reader in useTaskStream, which cannot use
 * EventSource because that API cannot send an Authorization header.
 *
 * getSession() waits for the client to finish loading its stored session, so
 * a request is never sent before the session is ready. If there is still no
 * token, the session is refreshed once before sending.
 */
export async function authHeaders(): Promise<Record<string, string>> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return {};
  try {
    const { data } = await supabase.auth.getSession();
    let token = data.session?.access_token;
    if (!token) {
      token = (await refreshSessionToken()) ?? undefined;
    }
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

async function sendRequest(
  baseUrl: string,
  path: string,
  init: RequestInit | undefined,
  sessionHeaders: Record<string, string>,
): Promise<Response> {
  const hasBody = init?.body !== undefined && init.body !== null;
  try {
    return await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        ...(hasBody ? { "Content-Type": "application/json" } : {}),
        ...sessionHeaders,
        ...init?.headers,
      },
    });
  } catch (reason) {
    if (reason instanceof Error && reason.name !== "AbortError") {
      throw new NetworkError(
        "Could not connect to the backend. Is it running?",
      );
    }
    throw reason;
  }
}

// The backend answers 503 (not 401) when it cannot fetch the JWKS on a cold
// start, and 401 when the browser token is missing/expired. Both are
// transient auth problems: refresh the session once and retry the request
// once, silently, instead of showing the user a failed task.
const RETRYABLE_AUTH_STATUSES = new Set([401, 503]);

async function requestFrom<T>(
  baseUrl: string,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const sessionHeaders = await authHeaders();
  let response = await sendRequest(baseUrl, path, init, sessionHeaders);
  const retryable = RETRYABLE_AUTH_STATUSES.has(response.status);
  if (retryable && !init?.signal?.aborted) {
    const token = await refreshSessionToken();
    // A failed refresh keeps the original header: a 503 (JWKS) may still
    // succeed on a retry, while a 401 without a new token would not.
    if (token || response.status === 503) {
      response = await sendRequest(
        baseUrl,
        path,
        init,
        token ? { Authorization: `Bearer ${token}` } : sessionHeaders,
      );
    }
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // leave body null
  }

  if (!response.ok) {
    const errorBody = body as {
      detail?: unknown;
      message?: unknown;
      error?: unknown;
    } | null;
    const detail = errorBody?.detail;
    const error = errorBody?.error;
    const message =
      typeof detail === "string"
        ? detail
        : Array.isArray(detail)
          ? detail
              .map(
                (item) =>
                  (item as { msg?: string } | null)?.msg ?? "Validation error",
              )
              .join(", ")
          : typeof error === "string" && error.length > 0
            ? error
            : typeof errorBody?.message === "string" && errorBody.message.length > 0
              ? errorBody.message
              : `Request failed (HTTP ${response.status})`;
    throw new ApiError(
      message,
      response.status,
      typeof error === "string" && error.length > 0 ? error : undefined,
      errorBody ?? undefined,
    );
  }

  return body as T;
}

export function request<T>(path: string, init?: RequestInit): Promise<T> {
  return requestFrom<T>(getEngineBaseUrl(), path, init);
}

/**
 * Same as request(), but always sent to the TypeScript service. Used by
 * features that exist only there (the Database connector, Part B).
 */
export function tsRequest<T>(path: string, init?: RequestInit): Promise<T> {
  return requestFrom<T>(
    process.env.NEXT_PUBLIC_TS_API_URL ?? "http://localhost:4000",
    path,
    init,
  );
}

export async function createTask(
  input: CreateTaskRequest,
): Promise<CreateTaskResponse> {
  const controller = new AbortController();
  const timeoutId = setTimeout(
    () => controller.abort(),
    // photos need longer on a slow phone line
    input.images?.length ? CREATE_TASK_TIMEOUT_MS * 4 : CREATE_TASK_TIMEOUT_MS,
  );

  try {
    // The browser's IANA timezone (docs/fix.txt date fix): lets the backend
    // compute aaj/kal/parson for the user's local day. The backend falls
    // back to UTC when it is missing, invalid or unknown.
    const body = {
      ...input,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    const response = await request<CreateTaskResponse>("/tasks", {
      method: "POST",
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response || typeof response.id !== "string" || !response.id.trim()) {
      throw new Error("The backend returned an invalid task response.");
    }
    return response;
  } catch (reason) {
    if (controller.signal.aborted) {
      throw new TimeoutError("Starting the task timed out. Please try again.");
    }
    throw reason;
  } finally {
    clearTimeout(timeoutId);
  }
}

export function getTask(
  id: string,
  signal?: AbortSignal,
): Promise<TaskDetail> {
  return request<TaskDetail>(`/tasks/${id}`, signal ? { signal } : undefined);
}

export function hideConversations(ids: string[]) {
  return request<{ ok: true }>("/tasks/history/delete", {
    method: "POST",
    body: JSON.stringify({ conversation_ids: ids, confirmed: true }),
  });
}

export function listTasks(): Promise<TaskListItem[]> {
  return request<TaskListItem[]>("/tasks");
}

/** Same auth and single-refresh retry as the other engine calls. */
export function getAgentTemplates(
  signal?: AbortSignal,
): Promise<AgentTemplate[]> {
  return request<AgentTemplate[]>("/agents/templates", signal ? { signal } : undefined);
}

export async function getTaskResult(id: string): Promise<TaskResult> {
  return request<TaskResult>(`/tasks/${id}/result`);
}

export async function getFileDownload(id: string): Promise<FileDownload> {
  return request<FileDownload>(`/files/${id}/download`);
}

/** One sheet of a workbook with its look; `rows` limits it to the first ones. */
export function getSheetPreview(id: string, sheet: number, signal?: AbortSignal, rows?: number): Promise<WorkbookPreview> {
  return request<WorkbookPreview>(
    `/files/${id}/preview?sheet=${sheet}${rows === undefined ? "" : `&rows=${rows}`}`,
    signal ? { signal } : undefined,
  );
}

export async function decideApproval(
  id: string,
  decision: ApprovalDecision,
  comment?: string,
): Promise<ApprovalDecisionResponse> {
  const trimmed = comment?.trim();
  return request<ApprovalDecisionResponse>(`/approvals/${id}`, {
    method: "POST",
    body: JSON.stringify({
      decision,
      ...(trimmed ? { comment: trimmed } : {}),
    }),
  });
}

export function listApprovals(
  query: ApprovalListQuery = {},
): Promise<ApprovalCenterItem[]> {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  const suffix = params.size > 0 ? `?${params.toString()}` : "";
  return request<ApprovalCenterItem[]>(`/approvals${suffix}`,
    query.signal ? { signal: query.signal } : undefined,
  );
}

export function getApproval(
  id: string,
  signal?: AbortSignal,
): Promise<ApprovalCenterItem> {
  return request<ApprovalCenterItem>(`/approvals/${id}`,
    signal ? { signal } : undefined,
  );
}

export function listMemories(signal?: AbortSignal): Promise<Memory[]> {
  return request<Memory[]>("/memories", signal ? { signal } : undefined);
}

export function createMemory(input: MemoryInput): Promise<Memory> {
  return request<Memory>("/memories", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateMemory(
  id: string,
  input: MemoryInput,
): Promise<Memory> {
  return request<Memory>(`/memories/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteMemory(id: string): Promise<{ id: string }> {
  return request<{ id: string }>(`/memories/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function clearMemoryCategory(
  category: MemoryCategory,
): Promise<{ category: string; deleted: number }> {
  return request<{ category: string; deleted: number }>(
    `/memories?category=${encodeURIComponent(category)}`,
    { method: "DELETE" },
  );
}

export function approveMemory(id: string): Promise<Memory> {
  return request<Memory>(`/memories/${encodeURIComponent(id)}/approve`, {
    method: "POST",
  });
}

export function rejectMemory(id: string): Promise<{ id: string }> {
  return request<{ id: string }>(`/memories/${encodeURIComponent(id)}/reject`, {
    method: "POST",
  });
}

export function getMemorySettings(
  signal?: AbortSignal,
): Promise<MemorySettings> {
  return request<MemorySettings>(
    "/memory/settings",
    signal ? { signal } : undefined,
  );
}

export function updateMemorySettings(
  input: MemorySettingsInput,
): Promise<MemorySettings> {
  return request<MemorySettings>("/memory/settings", {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

function usageQuery(window: UsageWindow): string {
  const params = new URLSearchParams({ from: window.from, to: window.to });
  return `?${params.toString()}`;
}

export function getUsageSummary(
  window: UsageWindow,
  signal?: AbortSignal,
): Promise<UsageSummary> {
  return request<UsageSummary>(`/usage/summary${usageQuery(window)}`,
    signal ? { signal } : undefined);
}

export function getUsageByAgent(
  window: UsageWindow,
  signal?: AbortSignal,
): Promise<UsageAgentRow[]> {
  return request<UsageAgentRow[]>(`/usage/by-agent${usageQuery(window)}`,
    signal ? { signal } : undefined);
}

export function getUsageByTask(
  window: UsageWindow,
  limit = 20,
  signal?: AbortSignal,
): Promise<UsageTaskRow[]> {
  const params = new URLSearchParams({
    from: window.from,
    to: window.to,
    limit: String(limit),
  });
  return request<UsageTaskRow[]>(`/usage/by-task?${params.toString()}`,
    signal ? { signal } : undefined);
}

export function getUsageDaily(
  days: number,
  signal?: AbortSignal,
): Promise<UsageDailyRow[]> {
  return request<UsageDailyRow[]>(`/usage/daily?days=${days}`,
    signal ? { signal } : undefined);
}

export function getUsagePricing(signal?: AbortSignal): Promise<UsagePricingResponse> {
  return request<UsagePricingResponse>("/usage/pricing",
    signal ? { signal } : undefined);
}

export function putUsagePricing(input: UsagePricingInput): Promise<ModelPrice> {
  return request<ModelPrice>("/usage/pricing", {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function deleteUsagePricing(model: string): Promise<void> {
  return request<void>(`/usage/pricing/${encodeURIComponent(model)}`, {
    method: "DELETE",
  });
}

export function getUsageBudget(signal?: AbortSignal): Promise<UsageBudget> {
  return request<UsageBudget>("/usage/budget", signal ? { signal } : undefined);
}

export function putUsageBudget(input: UsageBudgetInput): Promise<UsageBudget> {
  return request<UsageBudget>("/usage/budget", {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function getUsageAlerts(
  signal?: AbortSignal,
): Promise<UsageAlertsResponse> {
  return request<UsageAlertsResponse>("/usage/alerts",
    signal ? { signal } : undefined);
}
