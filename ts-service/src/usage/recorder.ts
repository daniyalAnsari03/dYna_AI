import type { Model, Usage } from "@openai/agents";
import type { UsageRepository } from "../db/usageRepository.js";
import { snapshotUsage, usageDelta, ZERO_USAGE } from "./cost.js";
import type { UsageSnapshot } from "./cost.js";

export type ModelUsageInput = {
  task_id: string;
  user_id: string;
  agent_name: string;
  agent_instance_id?: string | null;
  model: string;
  /** result.state.usage, read after completion for streamed runs. */
  usage?: Usage | null;
  /** Numeric snapshot taken before a resumed run; zero for a fresh run. */
  baseline?: UsageSnapshot;
};

export type ToolUsageInput = {
  task_id: string;
  user_id: string;
  agent_name: string;
  agent_instance_id?: string | null;
  tool_name: string;
};

export type UsageRecorder = {
  recordModel(input: ModelUsageInput): Promise<void>;
  recordTool(input: ToolUsageInput): Promise<void>;
};

const WARNING = "usage event recording failed";

/**
 * Best-effort recorder. Callers use `void recorder.record...(...)` so the task
 * never waits on the database. The returned promise never rejects.
 */
export function createUsageRecorder(
  repo: UsageRepository,
  warn: (message: string) => void = (message) => console.warn(message),
): UsageRecorder {
  return {
    async recordModel(input) {
      try {
        const usage = input.usage ?? null;
        const requests = usage === null ? 0 : usage.requests;
        const provider = usage !== null && requests > 0;
        const current = usage === null ? { ...ZERO_USAGE } : snapshotUsage(usage);
        const delta = usageDelta(current, input.baseline ?? ZERO_USAGE);
        await repo.insertEvent({
          task_id: input.task_id,
          user_id: input.user_id,
          kind: "model",
          agent_name: input.agent_name,
          agent_instance_id: input.agent_instance_id ?? null,
          model: input.model,
          tool_name: null,
          source: provider ? "provider" : "unavailable",
          input_tokens: provider ? delta.input_tokens : null,
          output_tokens: provider ? delta.output_tokens : null,
          total_tokens: provider ? delta.total_tokens : null,
        });
      } catch {
        warn(WARNING);
      }
    },
    async recordTool(input) {
      try {
        await repo.insertEvent({
          task_id: input.task_id,
          user_id: input.user_id,
          kind: "tool",
          agent_name: input.agent_name,
          agent_instance_id: input.agent_instance_id ?? null,
          model: null,
          tool_name: input.tool_name,
          input_tokens: null,
          output_tokens: null,
          total_tokens: null,
          source: "unavailable",
        });
      } catch {
        warn(WARNING);
      }
    },
  };
}

/** Config model name when present; injected test models have no public name. */
export function modelNameForDeps(deps: {
  model?: Model;
  modelName?: string;
}): string {
  if (deps.modelName !== undefined && deps.modelName.trim().length > 0) {
    return deps.modelName;
  }
  return "unknown";
}
