import type { SupabaseClient } from "./client.js";
import { CHAT_NAME_USAGE } from "../agents/chatName.js";
import type { ModelPricingRow, UsageEventRow } from "./usageRepository.js";

export type AnalyticsTaskRow = {
  id: string;
  user_id: string;
  status: string;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
};

export type AnalyticsAgentRow = {
  id: string;
  task_id: string;
  agent_key: string;
  agent_name: string;
  position: number;
  instance_id: string | null;
  status: string;
  attempts: number;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
};

export type AnalyticsStepRow = {
  id: string;
  task_id: string;
  agent: string;
  status: string;
  started_at: string | null;
  finished_at: string | null;
};

export type AnalyticsSubtaskRow = {
  id: string;
  task_id: string;
  agent_instance_id: string;
  status: string;
  attempt: number;
  started_at: string | null;
  finished_at: string | null;
};

export type AnalyticsReviewRow = {
  id: string;
  task_id: string;
  attempt: number;
  status: string;
  checks: unknown;
  created_at: string;
};

export type AnalyticsToolCallRow = {
  id: string;
  task_id: string;
  step_id: string | null;
  status: string;
  created_at: string;
};

export type AnalyticsWindowData = {
  tasks: AnalyticsTaskRow[];
  agents: AnalyticsAgentRow[];
  steps: AnalyticsStepRow[];
  subtasks: AnalyticsSubtaskRow[];
  reviews: AnalyticsReviewRow[];
  toolCalls: AnalyticsToolCallRow[];
  events: UsageEventRow[];
  pricing: ModelPricingRow[];
};

export type FeedbackRating = "up" | "down";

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

export type SuggestionStatus = "open" | "approved" | "dismissed";

export type SuggestionRow = {
  id: string;
  user_id: string;
  agent_name: string;
  rule_id: string;
  message: string;
  evidence: Record<string, unknown>;
  status: SuggestionStatus;
  created_at: string;
  decided_at: string | null;
};

export type SuggestionCandidate = {
  agent_name: string;
  rule_id: string;
  message: string;
  evidence: Record<string, unknown>;
};

export interface AnalyticsRepository {
  listWindowData(
    userId: string,
    fromIso: string,
    toIso: string,
  ): Promise<AnalyticsWindowData>;
  hasTask(userId: string, taskId: string): Promise<boolean>;
  findFeedback(
    userId: string,
    taskId: string,
    agentName: string | null,
  ): Promise<FeedbackRow | null>;
  insertFeedback(userId: string, input: FeedbackInput): Promise<FeedbackRow>;
  updateFeedback(
    userId: string,
    id: string,
    input: FeedbackInput,
  ): Promise<FeedbackRow>;
  listFeedback(
    userId: string,
    taskId: string,
    agentName?: string | null,
  ): Promise<FeedbackRow[]>;
  listSuggestions(
    userId: string,
    fromIso: string,
    toIso: string,
  ): Promise<SuggestionRow[]>;
  findSuggestion(
    userId: string,
    agentName: string,
    ruleId: string,
  ): Promise<SuggestionRow | null>;
  insertSuggestion(
    userId: string,
    candidate: SuggestionCandidate,
  ): Promise<SuggestionRow>;
  decideSuggestion(
    userId: string,
    id: string,
    status: "approved" | "dismissed",
  ): Promise<SuggestionRow | null>;
}

const TASK_COLUMNS = "id, user_id, status, created_at, started_at, finished_at";
const AGENT_COLUMNS =
  "id, task_id, agent_key, agent_name, position, instance_id, status, attempts, started_at, finished_at, created_at";
const STEP_COLUMNS =
  "id, task_id, agent, status, started_at, finished_at";
const SUBTASK_COLUMNS =
  "id, task_id, agent_instance_id, status, attempt, started_at, finished_at";
const REVIEW_COLUMNS =
  "id, task_id, attempt, status, checks, created_at";
const TOOL_CALL_COLUMNS =
  "id, task_id, step_id, status, created_at";
const EVENT_COLUMNS =
  "id, task_id, user_id, kind, agent_name, agent_instance_id, model, tool_name, input_tokens, output_tokens, total_tokens, source, created_at";
const PRICING_COLUMNS =
  "model, input_per_million, output_per_million, currency, updated_at";
const FEEDBACK_COLUMNS =
  "id, user_id, task_id, agent_name, rating, comment, created_at";
const SUGGESTION_COLUMNS =
  "id, user_id, agent_name, rule_id, message, evidence, status, created_at, decided_at";

function dbError(context: string, error: { message: string }): Error {
  return new Error(`${context} failed: ${error.message}`);
}

function asRow<T>(value: T | null | undefined, context: string): T {
  if (value === null || value === undefined) {
    throw new Error(`${context} failed: no row returned`);
  }
  return value;
}

function money(value: unknown): number {
  return typeof value === "number" ? value : Number(value ?? 0);
}

function asSuggestion(value: unknown): SuggestionRow {
  const row = value as Omit<SuggestionRow, "evidence"> & { evidence: unknown };
  const evidence =
    row.evidence !== null && typeof row.evidence === "object"
      ? (row.evidence as Record<string, unknown>)
      : {};
  return { ...row, evidence };
}

export class SupabaseAnalyticsRepository implements AnalyticsRepository {
  constructor(private readonly client: SupabaseClient) {}

  async listWindowData(
    userId: string,
    fromIso: string,
    toIso: string,
  ): Promise<AnalyticsWindowData> {
    const { data: taskData, error: taskError } = await this.client
      .from("tasks")
      .select(TASK_COLUMNS)
      .eq("user_id", userId)
      .gte("created_at", fromIso)
      .lte("created_at", toIso)
      .order("created_at", { ascending: true });
    if (taskError !== null) throw dbError("listAnalyticsTasks", taskError);
    const tasks = (taskData ?? []) as AnalyticsTaskRow[];
    if (tasks.length === 0) {
      const { data: priceData, error: priceError } = await this.client
        .from("model_pricing")
        .select(PRICING_COLUMNS)
        .eq("user_id", userId);
      if (priceError !== null) throw dbError("listAnalyticsPricing", priceError);
      return {
        tasks,
        agents: [],
        steps: [],
        subtasks: [],
        reviews: [],
        toolCalls: [],
        events: [],
        pricing: (priceData ?? []) as ModelPricingRow[],
      };
    }
    const taskIds = tasks.map((task) => task.id);
    const [agents, steps, subtasks, reviews, toolCalls, events, pricing] =
      await Promise.all([
        this.byTaskIds<AnalyticsAgentRow>("task_agents", AGENT_COLUMNS, taskIds),
        this.byTaskIds<AnalyticsStepRow>("task_steps", STEP_COLUMNS, taskIds),
        this.byTaskIds<AnalyticsSubtaskRow>("task_subtasks", SUBTASK_COLUMNS, taskIds),
        this.byTaskIds<AnalyticsReviewRow>("task_reviews", REVIEW_COLUMNS, taskIds),
        this.byTaskIds<AnalyticsToolCallRow>("tool_calls", TOOL_CALL_COLUMNS, taskIds),
        this.eventsByTaskIds(userId, taskIds),
        this.listPricing(userId),
      ]);
    return { tasks, agents, steps, subtasks, reviews, toolCalls, events, pricing };
  }

  private async byTaskIds<T>(
    table: string,
    columns: string,
    taskIds: string[],
  ): Promise<T[]> {
    const { data, error } = await this.client
      .from(table)
      .select(columns)
      .in("task_id", taskIds);
    if (error !== null) throw dbError(`listAnalytics${table}`, error);
    return (data ?? []) as T[];
  }

  private async eventsByTaskIds(
    userId: string,
    taskIds: string[],
  ): Promise<UsageEventRow[]> {
    const { data, error } = await this.client
      .from("usage_events")
      .select(EVENT_COLUMNS)
      .eq("user_id", userId)
      .in("task_id", taskIds)
      .order("created_at", { ascending: true });
    if (error !== null) throw dbError("listAnalyticsEvents", error);
    // naming a chat is no work of an agent
    return ((data ?? []) as UsageEventRow[]).filter((row) => row.agent_name !== CHAT_NAME_USAGE);
  }

  private async listPricing(userId: string): Promise<ModelPricingRow[]> {
    const { data, error } = await this.client
      .from("model_pricing")
      .select(PRICING_COLUMNS)
      .eq("user_id", userId);
    if (error !== null) throw dbError("listAnalyticsPricing", error);
    return (data ?? []).map((row) => ({
      model: row.model,
      input_per_million: money(row.input_per_million),
      output_per_million: money(row.output_per_million),
      currency: row.currency,
      updated_at: row.updated_at,
    }));
  }

  async hasTask(userId: string, taskId: string): Promise<boolean> {
    const { data, error } = await this.client
      .from("tasks")
      .select("id")
      .eq("id", taskId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error !== null) throw dbError("hasAnalyticsTask", error);
    return data !== null && data !== undefined;
  }

  async findFeedback(
    userId: string,
    taskId: string,
    agentName: string | null,
  ): Promise<FeedbackRow | null> {
    let query = this.client
      .from("agent_feedback")
      .select(FEEDBACK_COLUMNS)
      .eq("user_id", userId)
      .eq("task_id", taskId);
    query = agentName === null
      ? query.is("agent_name", null)
      : query.eq("agent_name", agentName);
    const { data, error } = await query.maybeSingle();
    if (error !== null) throw dbError("findAgentFeedback", error);
    return (data ?? null) as FeedbackRow | null;
  }

  async insertFeedback(userId: string, input: FeedbackInput): Promise<FeedbackRow> {
    const { data, error } = await this.client
      .from("agent_feedback")
      .insert({
        user_id: userId,
        task_id: input.task_id,
        agent_name: input.agent_name,
        rating: input.rating,
        comment: input.comment,
      })
      .select(FEEDBACK_COLUMNS)
      .single();
    if (error !== null) throw dbError("insertAgentFeedback", error);
    return asRow(data, "insertAgentFeedback") as FeedbackRow;
  }

  async updateFeedback(
    userId: string,
    id: string,
    input: FeedbackInput,
  ): Promise<FeedbackRow> {
    const { data, error } = await this.client
      .from("agent_feedback")
      .update({ rating: input.rating, comment: input.comment })
      .eq("id", id)
      .eq("user_id", userId)
      .select(FEEDBACK_COLUMNS)
      .single();
    if (error !== null) throw dbError("updateAgentFeedback", error);
    return asRow(data, "updateAgentFeedback") as FeedbackRow;
  }

  async listFeedback(
    userId: string,
    taskId: string,
    agentName?: string | null,
  ): Promise<FeedbackRow[]> {
    let query = this.client
      .from("agent_feedback")
      .select(FEEDBACK_COLUMNS)
      .eq("user_id", userId)
      .eq("task_id", taskId);
    if (agentName !== undefined) {
      query = agentName === null
        ? query.is("agent_name", null)
        : query.eq("agent_name", agentName);
    }
    const { data, error } = await query
      .order("created_at", { ascending: false })
      .limit(100);
    if (error !== null) throw dbError("listAgentFeedback", error);
    return (data ?? []) as FeedbackRow[];
  }

  async listSuggestions(
    userId: string,
    fromIso: string,
    toIso: string,
  ): Promise<SuggestionRow[]> {
    const { data, error } = await this.client
      .from("agent_suggestions")
      .select(SUGGESTION_COLUMNS)
      .eq("user_id", userId)
      .gte("created_at", fromIso)
      .lte("created_at", toIso)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error !== null) throw dbError("listAgentSuggestions", error);
    return ((data ?? []) as unknown[]).map(asSuggestion);
  }

  async findSuggestion(
    userId: string,
    agentName: string,
    ruleId: string,
  ): Promise<SuggestionRow | null> {
    const { data, error } = await this.client
      .from("agent_suggestions")
      .select(SUGGESTION_COLUMNS)
      .eq("user_id", userId)
      .eq("agent_name", agentName)
      .eq("rule_id", ruleId)
      .maybeSingle();
    if (error !== null) throw dbError("findAgentSuggestion", error);
    return data === null || data === undefined ? null : asSuggestion(data);
  }

  async insertSuggestion(
    userId: string,
    candidate: SuggestionCandidate,
  ): Promise<SuggestionRow> {
    const existing = await this.findSuggestion(
      userId,
      candidate.agent_name,
      candidate.rule_id,
    );
    if (existing !== null) return existing;
    const { data, error } = await this.client
      .from("agent_suggestions")
      .upsert(
        {
          user_id: userId,
          agent_name: candidate.agent_name,
          rule_id: candidate.rule_id,
          message: candidate.message,
          evidence: candidate.evidence,
          status: "open",
          decided_at: null,
        },
        { onConflict: "user_id,agent_name,rule_id", ignoreDuplicates: true },
      )
      .select(SUGGESTION_COLUMNS)
      .maybeSingle();
    if (error !== null) throw dbError("insertAgentSuggestion", error);
    if (data !== null && data !== undefined) return asSuggestion(data);
    const raced = await this.findSuggestion(
      userId,
      candidate.agent_name,
      candidate.rule_id,
    );
    return asRow(raced, "insertAgentSuggestion");
  }

  async decideSuggestion(
    userId: string,
    id: string,
    status: "approved" | "dismissed",
  ): Promise<SuggestionRow | null> {
    const { data, error } = await this.client
      .from("agent_suggestions")
      .update({ status, decided_at: new Date().toISOString() })
      .eq("id", id)
      .eq("user_id", userId)
      .eq("status", "open")
      .select(SUGGESTION_COLUMNS)
      .maybeSingle();
    if (error !== null) throw dbError("decideAgentSuggestion", error);
    return data === null || data === undefined ? null : asSuggestion(data);
  }
}
