import type { SupabaseClient } from "./client.js";

export type UsageEventKind = "model" | "tool";
export type UsageEventSource = "provider" | "unavailable";

export type UsageEventInsert = {
  task_id: string;
  user_id: string;
  kind: UsageEventKind;
  agent_name: string;
  agent_instance_id?: string | null;
  model?: string | null;
  tool_name?: string | null;
  input_tokens?: number | null;
  output_tokens?: number | null;
  total_tokens?: number | null;
  source: UsageEventSource;
};

export type UsageEventRow = {
  id: string;
  task_id: string;
  user_id: string;
  kind: UsageEventKind;
  agent_name: string;
  agent_instance_id: string | null;
  model: string | null;
  tool_name: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  total_tokens: number | null;
  source: UsageEventSource;
  created_at: string;
};

export type ModelPricingRow = {
  model: string;
  input_per_million: number;
  output_per_million: number;
  currency: string;
  updated_at: string;
};

export type UsagePricingInput = {
  model: string;
  input_per_million: number;
  output_per_million: number;
};

export type UsageBudgetRow = {
  daily_limit: number | null;
  monthly_limit: number | null;
  currency: string;
  alerts_enabled: boolean;
  updated_at: string;
};

export type UsageBudgetInput = {
  daily_limit: number | null;
  monthly_limit: number | null;
  alerts_enabled: boolean;
};

export type UsageTaskRow = {
  id: string;
  goal: string;
  created_at: string;
};

/**
 * Access to the three Cost Manager tables. Every method takes the caller's
 * user id and filters on it: the service-role client bypasses RLS.
 */
export interface UsageRepository {
  insertEvent(input: UsageEventInsert): Promise<void>;
  listEvents(
    userId: string,
    fromIso: string,
    toIso: string,
  ): Promise<UsageEventRow[]>;
  listPricing(userId: string): Promise<ModelPricingRow[]>;
  /** Models seen in the caller's model events that have no price row. */
  listUnpricedModels(userId: string): Promise<string[]>;
  upsertPricing(
    userId: string,
    input: UsagePricingInput,
  ): Promise<ModelPricingRow>;
  deletePricing(userId: string, model: string): Promise<boolean>;
  getBudget(userId: string): Promise<UsageBudgetRow | null>;
  upsertBudget(
    userId: string,
    input: UsageBudgetInput,
  ): Promise<UsageBudgetRow>;
  listTaskGoals(userId: string, taskIds: string[]): Promise<UsageTaskRow[]>;
}

const EVENT_COLUMNS =
  "id, task_id, user_id, kind, agent_name, agent_instance_id, model, tool_name, input_tokens, output_tokens, total_tokens, source, created_at";
const PRICING_COLUMNS =
  "model, input_per_million, output_per_million, currency, updated_at";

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

export class SupabaseUsageRepository implements UsageRepository {
  constructor(private readonly client: SupabaseClient) {}

  async insertEvent(input: UsageEventInsert): Promise<void> {
    const { error } = await this.client.from("usage_events").insert({
      task_id: input.task_id,
      user_id: input.user_id,
      kind: input.kind,
      agent_name: input.agent_name,
      agent_instance_id: input.agent_instance_id ?? null,
      model: input.model ?? null,
      tool_name: input.tool_name ?? null,
      input_tokens: input.input_tokens ?? null,
      output_tokens: input.output_tokens ?? null,
      total_tokens: input.total_tokens ?? null,
      source: input.source,
    });
    if (error !== null) {
      throw dbError("insertUsageEvent", error);
    }
  }

  async listEvents(
    userId: string,
    fromIso: string,
    toIso: string,
  ): Promise<UsageEventRow[]> {
    const { data, error } = await this.client
      .from("usage_events")
      .select(EVENT_COLUMNS)
      .eq("user_id", userId)
      .gte("created_at", fromIso)
      .lte("created_at", toIso)
      .order("created_at", { ascending: true });
    if (error !== null) {
      throw dbError("listUsageEvents", error);
    }
    return (data ?? []) as UsageEventRow[];
  }

  async listPricing(userId: string): Promise<ModelPricingRow[]> {
    const { data, error } = await this.client
      .from("model_pricing")
      .select(PRICING_COLUMNS)
      .eq("user_id", userId)
      .order("model", { ascending: true });
    if (error !== null) {
      throw dbError("listModelPricing", error);
    }
    return (data ?? []).map((row) => ({
      model: row.model,
      input_per_million: money(row.input_per_million),
      output_per_million: money(row.output_per_million),
      currency: row.currency,
      updated_at: row.updated_at,
    }));
  }

  async listUnpricedModels(userId: string): Promise<string[]> {
    const { data, error } = await this.client
      .from("usage_events")
      .select("model")
      .eq("user_id", userId)
      .eq("kind", "model")
      .not("model", "is", null);
    if (error !== null) {
      throw dbError("listUsageModels", error);
    }
    const seen = [
      ...new Set(
        (data ?? [])
          .map((row) => row.model)
          .filter((model): model is string => typeof model === "string"),
      ),
    ];
    if (seen.length === 0) {
      return [];
    }
    const priced = new Set((await this.listPricing(userId)).map((row) => row.model));
    return seen.filter((model) => !priced.has(model)).sort();
  }

  async upsertPricing(
    userId: string,
    input: UsagePricingInput,
  ): Promise<ModelPricingRow> {
    const { data, error } = await this.client
      .from("model_pricing")
      .upsert({
        user_id: userId,
        model: input.model,
        input_per_million: input.input_per_million,
        output_per_million: input.output_per_million,
        currency: "USD",
        updated_at: new Date().toISOString(),
      })
      .select(PRICING_COLUMNS)
      .single();
    if (error !== null) {
      throw dbError("upsertModelPricing", error);
    }
    const row = asRow(data, "upsertModelPricing");
    return {
      model: row.model,
      input_per_million: money(row.input_per_million),
      output_per_million: money(row.output_per_million),
      currency: row.currency,
      updated_at: row.updated_at,
    };
  }

  async deletePricing(userId: string, model: string): Promise<boolean> {
    const { data, error } = await this.client
      .from("model_pricing")
      .delete()
      .eq("user_id", userId)
      .eq("model", model)
      .select("model");
    if (error !== null) {
      throw dbError("deleteModelPricing", error);
    }
    return (data ?? []).length > 0;
  }

  async getBudget(userId: string): Promise<UsageBudgetRow | null> {
    const { data, error } = await this.client
      .from("usage_budgets")
      .select("daily_limit, monthly_limit, currency, alerts_enabled, updated_at")
      .eq("user_id", userId)
      .maybeSingle();
    if (error !== null) {
      throw dbError("getUsageBudget", error);
    }
    if (data === null || data === undefined) {
      return null;
    }
    return {
      daily_limit: data.daily_limit === null ? null : money(data.daily_limit),
      monthly_limit: data.monthly_limit === null ? null : money(data.monthly_limit),
      currency: data.currency,
      alerts_enabled: data.alerts_enabled,
      updated_at: data.updated_at,
    };
  }

  async upsertBudget(
    userId: string,
    input: UsageBudgetInput,
  ): Promise<UsageBudgetRow> {
    const { data, error } = await this.client
      .from("usage_budgets")
      .upsert({
        user_id: userId,
        daily_limit: input.daily_limit,
        monthly_limit: input.monthly_limit,
        currency: "USD",
        alerts_enabled: input.alerts_enabled,
        updated_at: new Date().toISOString(),
      })
      .select("daily_limit, monthly_limit, currency, alerts_enabled, updated_at")
      .single();
    if (error !== null) {
      throw dbError("upsertUsageBudget", error);
    }
    const row = asRow(data, "upsertUsageBudget");
    return {
      daily_limit: row.daily_limit === null ? null : money(row.daily_limit),
      monthly_limit: row.monthly_limit === null ? null : money(row.monthly_limit),
      currency: row.currency,
      alerts_enabled: row.alerts_enabled,
      updated_at: row.updated_at,
    };
  }

  async listTaskGoals(
    userId: string,
    taskIds: string[],
  ): Promise<UsageTaskRow[]> {
    if (taskIds.length === 0) {
      return [];
    }
    const { data, error } = await this.client
      .from("tasks")
      .select("id, goal, created_at")
      .eq("user_id", userId)
      .in("id", taskIds);
    if (error !== null) {
      throw dbError("listUsageTasks", error);
    }
    return (data ?? []) as UsageTaskRow[];
  }
}
