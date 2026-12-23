import { authHeaders, refreshSessionToken } from "./api";
import { ApiError, NetworkError, TimeoutError } from "./errors";

const TS_API_URL: string =
  process.env.NEXT_PUBLIC_TS_API_URL ?? "http://localhost:4000";
const REQUEST_TIMEOUT_MS = 15_000;

export type AnalyticsWindow = { from: string; to: string };
export type SuggestionStatus = "open" | "approved" | "dismissed";
export type FeedbackRating = "up" | "down";

export type AgentMetricRow = {
  agent_name: string;
  agent_key: string | null;
  sample_size: number;
  successes: number;
  failures: number;
  failure_rate: number | null;
  avg_duration_ms: number | null;
  median_duration_ms: number | null;
  retries: number;
  tool_calls: number;
  tool_errors: number | null;
  reviews: number;
  review_failures: number | null;
  total_tokens: number;
  model_calls: number;
  estimated_cost: number | null;
  cost_basis: "estimated" | null;
  price_not_set: boolean;
  metric_basis: "measured" | "unavailable";
  attribution: "derived" | "stored";
  gaps: string[];
};

export type EvidenceRow = {
  task_id: string;
  task_status: string;
  agent_name: string;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  duration_ms: number | null;
  agent_status: string | null;
  subtasks: number;
  retries: number;
  tool_calls: number;
  tool_errors: number | null;
  reviews: number;
  review_failures: number | null;
  total_tokens: number;
  model_calls: number;
  metric_basis: "measured" | "unavailable";
  attribution: "derived" | "stored";
};

export type SuggestionEvidence = {
  window: { from: string; to: string };
  rule_version: string;
  metrics: Record<string, number | null>;
  thresholds: Record<string, number>;
  sources: string[];
};

export type SuggestionRow = {
  id: string;
  user_id: string;
  agent_name: string;
  rule_id: string;
  message: string;
  evidence: SuggestionEvidence;
  status: SuggestionStatus;
  created_at: string;
  decided_at: string | null;
};

export type FeedbackRow = {
  id: string;
  user_id: string;
  task_id: string;
  agent_name: string | null;
  rating: FeedbackRating;
  comment: string | null;
  created_at: string;
};

export type FeedbackInput = {
  task_id: string;
  agent_name: string | null;
  rating: FeedbackRating;
  comment: string | null;
};

function windowQuery(window: AnalyticsWindow): string {
  const params = new URLSearchParams({ from: window.from, to: window.to });
  return params.toString();
}

async function request<T>(
  path: string,
  init: { method?: "GET" | "POST"; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(await authHeaders()),
  };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const forwardAbort = (): void => controller.abort();
  init.signal?.addEventListener("abort", forwardAbort);

  const send = (sessionHeaders: Record<string, string>): Promise<Response> =>
    fetch(`${TS_API_URL}${path}`, {
      method: init.method ?? "GET",
      headers: sessionHeaders,
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      signal: controller.signal,
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) {
        throw new TimeoutError("The analytics request took too long. Please try again.");
      }
      void reason;
      throw new NetworkError("Could not reach the analytics service.");
    });

  try {
    let response = await send(headers);
    if (response.status === 401) {
      const token = await refreshSessionToken();
      if (token !== null) {
        response = await send({ ...headers, Authorization: `Bearer ${token}` });
      }
    }
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    if (!response.ok) {
      throw new ApiError(`Analytics request failed (HTTP ${response.status}).`, response.status);
    }
    return body as T;
  } finally {
    clearTimeout(timeoutId);
    init.signal?.removeEventListener("abort", forwardAbort);
  }
}

export function getAnalyticsAgents(
  window: AnalyticsWindow,
  signal?: AbortSignal,
): Promise<AgentMetricRow[]> {
  return request<AgentMetricRow[]>(
    `/analytics/agents?${windowQuery(window)}`,
    { signal },
  );
}

export function getAnalyticsEvidence(
  agentName: string,
  window: AnalyticsWindow,
  signal?: AbortSignal,
): Promise<EvidenceRow[]> {
  const params = new URLSearchParams(windowQuery(window));
  return request<EvidenceRow[]>(
    `/analytics/agents/${encodeURIComponent(agentName)}/evidence?${params.toString()}`,
    { signal },
  );
}

export function getAnalyticsSuggestions(
  window: AnalyticsWindow,
  status?: SuggestionStatus,
  signal?: AbortSignal,
): Promise<SuggestionRow[]> {
  const params = new URLSearchParams(windowQuery(window));
  if (status !== undefined) params.set("status", status);
  return request<SuggestionRow[]>(`/analytics/suggestions?${params.toString()}`, {
    signal,
  });
}

function decideSuggestion(id: string, decision: "approve" | "dismiss"): Promise<SuggestionRow> {
  return request<SuggestionRow>(`/analytics/suggestions/${encodeURIComponent(id)}/${decision}`, {
    method: "POST",
  });
}

export function approveAnalyticsSuggestion(id: string): Promise<SuggestionRow> {
  return decideSuggestion(id, "approve");
}

export function dismissAnalyticsSuggestion(id: string): Promise<SuggestionRow> {
  return decideSuggestion(id, "dismiss");
}

export function getAnalyticsFeedback(
  taskId: string,
  agentName?: string | null,
  signal?: AbortSignal,
): Promise<FeedbackRow[]> {
  const params = new URLSearchParams({ task_id: taskId });
  if (agentName !== undefined && agentName !== null) {
    params.set("agent_name", agentName);
  }
  return request<FeedbackRow[]>(`/analytics/feedback?${params.toString()}`, {
    signal,
  });
}

export function saveAnalyticsFeedback(input: FeedbackInput): Promise<FeedbackRow> {
  return request<FeedbackRow>("/analytics/feedback", {
    method: "POST",
    body: input,
  });
}
