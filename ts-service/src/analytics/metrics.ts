import type {
  AnalyticsAgentRow,
  AnalyticsReviewRow,
  AnalyticsStepRow,
  AnalyticsSubtaskRow,
  AnalyticsToolCallRow,
  AnalyticsWindowData,
  SuggestionCandidate,
} from "../db/analyticsRepository.js";
import type { UsageEventRow } from "../db/usageRepository.js";
import { estimateGroup } from "../usage/cost.js";

export type MetricBasis = "measured" | "unavailable";
export type Attribution = "derived" | "stored";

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
  metric_basis: MetricBasis;
  attribution: Attribution;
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
  metric_basis: MetricBasis;
  attribution: Attribution;
};

export type AnalysisWindow = { from: string; to: string };

export type Analysis = {
  agents: AgentMetricRow[];
  candidates: SuggestionCandidate[];
};

const SUCCESS_STATUSES = new Set(["done", "completed", "passed"]);
const FAILURE_STATUSES = new Set(["failed"]);
const RULE_VERSION = "1";
const MAX_LIST_ROWS = 100;

type Context = {
  agentName: string;
  agentKey: string | null;
  taskIds: Set<string>;
  agentRows: AnalyticsAgentRow[];
  stepRows: AnalyticsStepRow[];
  subtaskRows: AnalyticsSubtaskRow[];
  toolCalls: AnalyticsToolCallRow[];
  usageToolRows: UsageEventRow[];
  modelRows: UsageEventRow[];
  providerModelRows: UsageEventRow[];
  events: UsageEventRow[];
  reviews: AnalyticsReviewRow[];
  durations: number[];
  successes: number;
  failures: number;
  statusSource: "task_agents" | "task_steps" | "none";
  attribution: Attribution;
};

function round(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function durationMs(
  startedAt: string | null,
  finishedAt: string | null,
): number | null {
  if (startedAt === null || finishedAt === null) return null;
  const start = Date.parse(startedAt);
  const end = Date.parse(finishedAt);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  return end - start;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function rowTokens(event: UsageEventRow): number {
  if (event.total_tokens !== null) return event.total_tokens;
  return (event.input_tokens ?? 0) + (event.output_tokens ?? 0);
}

function instanceId(row: AnalyticsAgentRow): string {
  return row.instance_id ?? `agent-${row.position}`;
}

function countFailedChecks(checks: unknown): number {
  if (!Array.isArray(checks)) return 0;
  return checks.filter(
    (check) =>
      check !== null &&
      typeof check === "object" &&
      (check as { status?: unknown }).status === "failed",
  ).length;
}

function buildContexts(data: AnalyticsWindowData): Map<string, Context> {
  const names = new Set<string>();
  for (const row of data.agents) names.add(row.agent_name);
  for (const row of data.steps) names.add(row.agent);
  for (const row of data.events) names.add(row.agent_name);
  const stepById = new Map(data.steps.map((step) => [step.id, step]));

  const contexts = new Map<string, Context>();
  for (const agentName of names) {
    if (agentName.trim() === "") continue;
    const agentRows = data.agents.filter((row) => row.agent_name === agentName);
    const stepRows = data.steps.filter((row) => row.agent === agentName);
    const events = data.events.filter((row) => row.agent_name === agentName);
    const agentTaskIds = new Set(agentRows.map((row) => row.task_id));
    const taskIds = new Set<string>([
      ...agentTaskIds,
      ...stepRows.map((row) => row.task_id),
      ...events.map((row) => row.task_id),
    ]);
    const instances = new Set(agentRows.map(instanceId));
    const subtaskRows = data.subtasks.filter(
      (row) =>
        taskIds.has(row.task_id) && instances.has(row.agent_instance_id),
    );
    const stepIds = new Set(stepRows.map((row) => row.id));
    const toolCalls = data.toolCalls.filter(
      (row) => row.step_id !== null && stepIds.has(row.step_id),
    );
    const reviews = data.reviews.filter((row) => taskIds.has(row.task_id));
    const durations: number[] = [];
    let successes = 0;
    let failures = 0;
    const statusRows = agentRows.length > 0 ? agentRows : stepRows;
    const statusSource =
      agentRows.length > 0 ? "task_agents" : stepRows.length > 0 ? "task_steps" : "none";
    const statusTaskIds = new Set<string>();
    for (const row of statusRows) {
      const duration = durationMs(row.started_at, row.finished_at);
      if (duration !== null) durations.push(duration);
      if (SUCCESS_STATUSES.has(row.status)) successes += 1;
      else if (FAILURE_STATUSES.has(row.status)) failures += 1;
      statusTaskIds.add(row.task_id);
    }
    for (const row of agentRows.length > 0 ? stepRows : []) {
      if (statusTaskIds.has(row.task_id)) continue;
      const duration = durationMs(row.started_at, row.finished_at);
      if (duration !== null) durations.push(duration);
      if (SUCCESS_STATUSES.has(row.status)) successes += 1;
      else if (FAILURE_STATUSES.has(row.status)) failures += 1;
    }
    contexts.set(agentName, {
      agentName,
      agentKey: agentRows[0]?.agent_key ?? null,
      taskIds,
      agentRows,
      stepRows,
      subtaskRows,
      toolCalls,
      usageToolRows: events.filter((row) => row.kind === "tool"),
      modelRows: events.filter((row) => row.kind === "model"),
      providerModelRows: events.filter(
        (row) => row.kind === "model" && row.source === "provider",
      ),
      events,
      reviews,
      durations,
      successes,
      failures,
      statusSource,
      attribution: agentRows.length > 0 ? "stored" : "derived",
    });
  }
  return contexts;
}

function buildMetricRow(
  context: Context,
  data: AnalyticsWindowData,
): AgentMetricRow {
  const gaps: string[] = [];
  const terminal = context.successes + context.failures;
  const failureRate = terminal > 0 ? round(context.failures / terminal) : null;
  if (terminal === 0) {
    gaps.push("Not available: no terminal agent status in this window.");
  }
  const avg = mean(context.durations);
  const medianValue = median(context.durations);
  if (context.durations.length === 0) {
    gaps.push("Not available: no finished execution with both timestamps.");
  }
  const hasRunning = [...context.agentRows, ...context.stepRows].some(
    (row) => row.finished_at === null,
  );
  if (hasRunning) {
    gaps.push("Running executions without finished_at are excluded from durations.");
  }
  if (context.statusSource === "task_steps") {
    gaps.push("Agent status is derived from task_steps (no task_agents row).");
  }
  gaps.push("Retries use the final subtask attempt; first-attempt-only failures are not stored.");

  const linked = context.toolCalls;
  const usageTools = context.usageToolRows;
  const toolCalls = linked.length > 0 ? linked.length : usageTools.length;
  let toolErrors: number | null;
  if (linked.length > 0) {
    toolErrors = linked.filter((row) => row.status === "failed").length;
  } else if (usageTools.length > 0) {
    toolErrors = null;
    gaps.push("Not available: tool usage rows without a step have no status or error field.");
  } else {
    toolErrors = 0;
  }

  const failedReviews = context.reviews.filter(
    (row) => row.status === "failed",
  ).length;
  const reviewFailures = context.reviews.length > 0 ? failedReviews : null;
  gaps.push(
    "Review failures are associated by task plan, not attributed to a producing agent.",
  );
  if (context.reviews.length === 0) {
    gaps.push("Not available: no final review associated with this agent's tasks.");
  }

  const cost = estimateGroup(context.events, data.pricing);
  const hasProviderTokens = context.providerModelRows.length > 0;
  if (!hasProviderTokens) {
    gaps.push("Not available: no provider model events with tokens in this window.");
  } else if (cost.estimated_cost === null) {
    gaps.push("Not available: no price is set for one or more models.");
  }

  return {
    agent_name: context.agentName,
    agent_key: context.agentKey,
    sample_size: context.taskIds.size,
    successes: context.successes,
    failures: context.failures,
    failure_rate: failureRate,
    avg_duration_ms: avg === null ? null : round(avg),
    median_duration_ms: medianValue === null ? null : round(medianValue),
    retries: context.subtaskRows.filter((row) => row.attempt === 2).length,
    tool_calls: toolCalls,
    tool_errors: toolErrors,
    reviews: context.reviews.length,
    review_failures: reviewFailures,
    total_tokens: cost.total_tokens,
    model_calls: context.modelRows.length,
    estimated_cost: hasProviderTokens ? cost.estimated_cost : null,
    cost_basis: hasProviderTokens ? "estimated" : null,
    price_not_set: cost.price_not_set,
    metric_basis: context.taskIds.size > 0 ? "measured" : "unavailable",
    attribution: context.attribution,
    gaps,
  };
}

function evidenceForContext(
  context: Context,
  data: AnalyticsWindowData,
): EvidenceRow[] {
  const taskById = new Map(data.tasks.map((task) => [task.id, task]));
  return [...context.taskIds]
    .map((taskId) => {
      const task = taskById.get(taskId);
      const agentRows = context.agentRows.filter((row) => row.task_id === taskId);
      const stepRows = context.stepRows.filter((row) => row.task_id === taskId);
      const statusRows = agentRows.length > 0 ? agentRows : stepRows;
      const duration = statusRows
        .map((row) => durationMs(row.started_at, row.finished_at))
        .find((value): value is number => value !== null);
      const events = context.events.filter((row) => row.task_id === taskId);
      const linked = context.toolCalls.filter((row) => row.task_id === taskId);
      const usageTools = context.usageToolRows.filter(
        (row) => row.task_id === taskId,
      );
      const reviews = context.reviews.filter((row) => row.task_id === taskId);
      const subtasks = context.subtaskRows.filter(
        (row) => row.task_id === taskId,
      );
      const failedReviews = reviews.filter((row) => row.status === "failed").length;
      return {
        task_id: taskId,
        task_status: task?.status ?? "unknown",
        agent_name: context.agentName,
        created_at: task?.created_at ?? events[0]?.created_at ?? "",
        started_at: task?.started_at ?? null,
        finished_at: task?.finished_at ?? null,
        duration_ms: duration === undefined ? null : duration,
        agent_status: statusRows[0]?.status ?? null,
        subtasks: subtasks.length,
        retries: subtasks.filter((row) => row.attempt === 2).length,
        tool_calls: linked.length > 0 ? linked.length : usageTools.length,
        tool_errors:
          linked.length > 0
            ? linked.filter((row) => row.status === "failed").length
            : usageTools.length > 0
              ? null
              : 0,
        reviews: reviews.length,
        review_failures: reviews.length > 0 ? failedReviews : null,
        total_tokens: events
          .filter((row) => row.source === "provider")
          .reduce((sum, row) => sum + rowTokens(row), 0),
        model_calls: events.filter((row) => row.kind === "model").length,
        metric_basis: "measured" as MetricBasis,
        attribution: context.attribution,
      };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, MAX_LIST_ROWS);
}

function evidencePayload(
  window: AnalysisWindow,
  metrics: Record<string, number | null>,
  thresholds: Record<string, number>,
  sources: string[],
): Record<string, unknown> {
  return {
    window: { from: window.from, to: window.to },
    rule_version: RULE_VERSION,
    metrics,
    thresholds,
    sources,
  };
}

function buildCandidates(
  contexts: Map<string, Context>,
  data: AnalyticsWindowData,
  window: AnalysisWindow,
): SuggestionCandidate[] {
  const candidates: SuggestionCandidate[] = [];
  const allProviderTokens = data.events.filter(
    (row) => row.kind === "model" && row.source === "provider",
  );
  const overallTokenMean = mean(allProviderTokens.map(rowTokens)) ?? 0;

  for (const [agentName, context] of contexts) {
    const add = (
      ruleId: string,
      message: string,
      values: Record<string, number | null>,
      thresholds: Record<string, number>,
      sources: string[],
    ): void => {
      candidates.push({
        agent_name: agentName,
        rule_id: ruleId,
        message,
        evidence: evidencePayload(window, values, thresholds, sources),
      });
    };

    const terminal = context.successes + context.failures;
    if (terminal >= 10 && context.failures / terminal >= 0.2) {
      add(
        "high_failure_rate",
        `Agent ${agentName} failed ${context.failures} of ${terminal} recorded executions. Review its instructions and allowed tools before the next run.`,
        { failed: context.failures, total: terminal, failure_rate: round(context.failures / terminal) },
        { min_sample: 10, failure_rate: 0.2 },
        context.statusSource === "task_steps"
          ? ["task_steps"]
          : ["task_agents", "task_subtasks"],
      );
    }

    const targetDurations = context.durations;
    const peerMedians: number[] = [];
    for (const [otherName, other] of contexts) {
      if (otherName === agentName || other.durations.length < 5) continue;
      const peerMedian = median(other.durations);
      if (peerMedian !== null) peerMedians.push(peerMedian);
    }
    const targetMedian = median(targetDurations);
    const peerMedian = median(peerMedians);
    if (
      targetDurations.length >= 10 &&
      peerMedians.length >= 3 &&
      targetMedian !== null &&
      peerMedian !== null &&
      targetMedian > 2 * peerMedian
    ) {
      add(
        "slow_duration",
        `Agent ${agentName} has a median duration of ${Math.round(targetMedian)} ms versus ${Math.round(peerMedian)} ms for your other agents. Check its scope and tool use.`,
        { median_ms: Math.round(targetMedian), peer_median_ms: Math.round(peerMedian), sample_size: targetDurations.length },
        { min_sample: 10, peer_min_sample: 5, min_peer_agents: 3, multiple: 2 },
        ["task_agents", "task_steps"],
      );
    }

    const subtasks = context.subtaskRows.length;
    const retries = context.subtaskRows.filter((row) => row.attempt === 2).length;
    if (subtasks >= 10 && retries / subtasks >= 0.25) {
      add(
        "retry_prone",
        `Agent ${agentName} needed a retry on ${retries} of ${subtasks} subtasks. Check its task focus and required inputs.`,
        { retries, total: subtasks, retry_rate: round(retries / subtasks) },
        { min_sample: 10, retry_rate: 0.25 },
        ["task_subtasks", "task_agents"],
      );
    }

    const linked = context.toolCalls;
    const failedTools = linked.filter((row) => row.status === "failed").length;
    if (linked.length >= 20 && failedTools / linked.length >= 0.1) {
      add(
        "tool_error_prone",
        `Agent ${agentName} had ${failedTools} failed tool calls out of ${linked.length}. Check tool inputs and permissions.`,
        { failed: failedTools, total: linked.length, failure_rate: round(failedTools / linked.length) },
        { min_sample: 20, failure_rate: 0.1 },
        ["tool_calls", "task_steps"],
      );
    }

    const reviews = context.reviews;
    const failedReviews = reviews.filter((row) => row.status === "failed").length;
    if (reviews.length >= 10 && failedReviews / reviews.length >= 0.3) {
      add(
        "review_failure_association",
        `${failedReviews} of ${reviews.length} final reviews failed on tasks that included ${agentName}. This is an association, not proof that this agent caused the failure.`,
        { failed: failedReviews, total: reviews.length, failure_rate: round(failedReviews / reviews.length), failed_checks: reviews.reduce((sum, row) => sum + countFailedChecks(row.checks), 0) },
        { min_sample: 10, failure_rate: 0.3 },
        ["task_reviews", "task_agents"],
      );
    }

    const tokenEvents = context.providerModelRows;
    const tokenMean = mean(tokenEvents.map(rowTokens)) ?? 0;
    if (
      tokenEvents.length >= 10 &&
      overallTokenMean > 0 &&
      tokenMean > 2 * overallTokenMean
    ) {
      add(
        "token_heavy",
        `Agent ${agentName} used a mean of ${Math.round(tokenMean)} tokens per model call versus ${Math.round(overallTokenMean)} across your agents. Check how much context it receives.`,
        { mean_tokens: Math.round(tokenMean), peer_mean_tokens: Math.round(overallTokenMean), sample_size: tokenEvents.length },
        { min_sample: 10, multiple: 2 },
        ["usage_events"],
      );
    }
  }
  return candidates;
}

export function analyze(
  data: AnalyticsWindowData,
  window: AnalysisWindow,
): Analysis {
  const contexts = buildContexts(data);
  const agents = [...contexts.values()]
    .map((context) => buildMetricRow(context, data))
    .sort(
      (a, b) =>
        b.sample_size - a.sample_size || a.agent_name.localeCompare(b.agent_name),
    );
  const candidates = buildCandidates(contexts, data, window);
  return { agents, candidates };
}

export function buildEvidence(
  data: AnalyticsWindowData,
  agentName: string,
): EvidenceRow[] {
  const context = buildContexts(data).get(agentName);
  if (context === undefined) return [];
  return evidenceForContext(context, data);
}
