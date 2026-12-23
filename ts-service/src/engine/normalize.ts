import type { RunStreamEvent } from "@openai/agents";
import type { TaskEvent } from "./events.js";

/**
 * Maps one @openai/agents SDK stream event to zero or more TaskForce SSE
 * events. The event names and payload fields match the Python SSE engine
 * (backend/app/api/stream.py); see specs/engine-core.md.
 *
 * Pure mapping only: it never talks to the database and never publishes.
 * Reasoning items, message creations and every raw model event that is not a
 * visible text delta are ignored, like the Python text bus does.
 */

/** Payload of an SDK raw item, narrowed to the fields the mapper needs. */
type RawItemShape = {
  name?: unknown;
  arguments?: unknown;
  callId?: unknown;
};

const AGENT_UPDATED = "agent_updated_stream_event";
const RAW_MODEL = "raw_model_stream_event";
const RUN_ITEM = "run_item_stream_event";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/** Name of the agent that produced the item, or the fallback. */
function itemAgentName(item: unknown, fallback: string): string {
  if (isRecord(item) && "agent" in item) {
    const agent = (item as { agent?: unknown }).agent;
    if (isRecord(agent) && typeof agent.name === "string") {
      return agent.name;
    }
  }
  return fallback;
}

/** The raw SDK item carried by a RunItem, when present. */
function rawItemOf(item: unknown): RawItemShape | null {
  if (isRecord(item) && "rawItem" in item) {
    const raw = (item as { rawItem?: unknown }).rawItem;
    if (isRecord(raw)) {
      return raw;
    }
  }
  return null;
}

/** Tool name from a raw SDK item (function_call / hosted_tool_call / ...). */
function rawItemName(item: unknown): string {
  const raw = rawItemOf(item);
  const name = raw === null ? null : readString(raw.name);
  return name ?? "unknown";
}

/** Tool call input from a raw SDK item: the JSON arguments string. */
function rawItemArguments(item: unknown): string {
  const raw = rawItemOf(item);
  const args = raw === null ? null : readString(raw.arguments);
  return args ?? "";
}

/** Call id from a raw SDK item; used as the approval id before the DB row. */
export function rawItemCallId(item: unknown): string {
  const raw = rawItemOf(item);
  const callId = raw === null ? null : readString(raw.callId);
  return callId ?? "";
}

/**
 * Fixed model-visible text the SDK returns when a function tool throws
 * (`defaultToolErrorFunction` in @openai/agents-core 0.21.0 tool.mjs). The
 * run keeps going, so the stream carries it as a normal tool_output item.
 */
export const SDK_DEFAULT_TOOL_ERROR =
  "An error occurred while running the tool. Please try again.";

/** The tool result text carried by a tool_output item (or its raw item). */
export function toolOutputText(item: unknown): string | null {
  if (isRecord(item) && "output" in item) {
    const output = (item as { output?: unknown }).output;
    if (typeof output === "string") {
      return output;
    }
  }
  const raw = rawItemOf(item);
  const rawOutput = raw === null ? null : (raw as Record<string, unknown>).output;
  if (typeof rawOutput === "string") {
    return rawOutput;
  }
  if (isRecord(rawOutput) && typeof rawOutput.text === "string") {
    return rawOutput.text;
  }
  return null;
}

/**
 * True when a tool result reports a failure: our tools return text starting
 * with "Error:", and the SDK turns a thrown tool into its fixed default text.
 */
export function isFailedToolOutput(output: string | null): boolean {
  if (output === null) {
    return false;
  }
  return (
    output.trimStart().startsWith("Error:") ||
    output.trim() === SDK_DEFAULT_TOOL_ERROR
  );
}

/** Parses tool arguments for the approval payload; non-JSON stays a string. */
function parseArguments(args: string): unknown {
  if (args.length === 0) {
    return {};
  }
  try {
    return JSON.parse(args) as unknown;
  } catch {
    return args;
  }
}

/**
 * Normalizes one SDK stream event.
 *
 * `currentAgentName` is the agent the caller considers active right now: it is
 * used as the `agent` field for text deltas and tool events, and as the old
 * agent for the step transition emitted on an agent change. `stepIndex` feeds
 * the payload `step_index` (the Manager runs one step per task in E0.3).
 */
export function normalize(
  sdkEvent: RunStreamEvent,
  currentAgentName: string,
  stepIndex = 0,
): TaskEvent[] {
  if (sdkEvent.type === RAW_MODEL) {
    const data: unknown = sdkEvent.data;
    if (
      isRecord(data) &&
      data.type === "output_text_delta" &&
      typeof data.delta === "string"
    ) {
      return [
        {
          name: "text_delta",
          data: {
            agent: currentAgentName,
            step_index: stepIndex,
            delta: data.delta,
          },
        },
      ];
    }
    return [];
  }

  if (sdkEvent.type === AGENT_UPDATED) {
    const nextAgentName = sdkEvent.agent.name;
    // The initial agent update for the agent that is already running is not
    // a transition; only a real handoff finishes the old step.
    if (nextAgentName === currentAgentName) {
      return [];
    }
    return [
      {
        name: "step_done",
        data: { agent: currentAgentName, status: "done", message: "" },
      },
      {
        name: "step_started",
        data: { agent: nextAgentName, step_index: stepIndex },
      },
    ];
  }

  if (sdkEvent.type === RUN_ITEM) {
    const item: unknown = sdkEvent.item;
    const agentName = itemAgentName(item, currentAgentName);
    switch (sdkEvent.name) {
      case "tool_called":
        return [
          {
            name: "tool_started",
            data: {
              agent: agentName,
              tool_name: rawItemName(item),
              input: rawItemArguments(item),
            },
          },
        ];
      case "tool_output":
        // The SDK never fails the run when a tool throws; the failure is only
        // visible in the item output ("Error: ..." or the SDK default text).
        return [
          {
            name: "tool_finished",
            data: {
              agent: agentName,
              tool_name: rawItemName(item),
              status: isFailedToolOutput(toolOutputText(item)) ? "failed" : "ok",
            },
          },
        ];
      case "tool_approval_requested": {
        const args = rawItemArguments(item);
        return [
          {
            name: "approval_required",
            data: {
              approval_id: rawItemCallId(item),
              action: rawItemName(item),
              payload: parseArguments(args),
            },
          },
        ];
      }
      default:
        // message_output_created, handoff_*, reasoning_item_created and
        // tool_search events are not part of the SSE contract.
        return [];
    }
  }

  return [];
}
