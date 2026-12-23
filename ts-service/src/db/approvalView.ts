import type {
  ApprovalRow,
  ApprovalStatus,
  JsonValue,
  TaskRow,
} from "./repository.js";

/** The existing live-run approval timeout, reused for read-time expiry. */
export const APPROVAL_TIMEOUT_MS = 10 * 60_000;

export const SEND_EMAIL_APPROVAL_REASON =
  "Sending an email on your behalf needs your approval.";

export const DEFAULT_APPROVAL_AGENT_NAME = "Manager";

export const DEFAULT_APPROVAL_LIST_LIMIT = 50;
export const MAX_APPROVAL_LIST_LIMIT = 100;

export function asApprovalStatus(value: string | null | undefined): ApprovalStatus {
  switch (value) {
    case "approved":
    case "rejected":
    case "changes_requested":
    case "expired":
      return value;
    default:
      return "pending";
  }
}

export type ApprovalPayloadPreview = {
  to: string[];
  subject: string;
  body: string;
  attachment_names: string[];
};

/** Approval Center response shape; never contains user ids or payload hashes. */
export type ApprovalView = {
  id: string;
  task_id: string;
  task_goal: string;
  action_type: string;
  agent_name: string;
  reason: string;
  status: ApprovalStatus;
  payload: ApprovalPayloadPreview;
  /** Part B: set only for database tool approvals (payload kind "database"). */
  database: DatabaseApprovalPreview | null;
  /** Set only for a tool of an own MCP server (payload kind "mcp"). */
  mcp: McpApprovalPreview | null;
  created_at: string;
  decided_at: string | null;
  decision_comment: string | null;
  execution_status: "ok" | "failed" | null;
  execution_error: string | null;
};

export type DatabaseApprovalPreview = {
  connection_name: string;
  tool: string;
  title: string;
  table: string | null;
  row_key: string | null;
  summary: string;
  old_values: Record<string, JsonValue> | null;
  new_values: Record<string, JsonValue> | null;
};

function plainObject(value: JsonValue | undefined): Record<string, JsonValue> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, JsonValue>)
    : null;
}

/** Database approval card data (no connection details beyond its name). */
export function databaseApprovalPreview(
  payload: JsonValue | null,
): DatabaseApprovalPreview | null {
  const record = plainObject(payload ?? undefined);
  if (record === null || record.kind !== "database" || typeof record.tool !== "string") {
    return null;
  }
  const text = (value: JsonValue | undefined): string | null =>
    typeof value === "string" ? value : null;
  return {
    connection_name: text(record.connection_name) ?? "Database",
    tool: record.tool,
    title: text(record.title) ?? record.tool,
    table: text(record.table),
    row_key: text(record.row_key),
    summary: text(record.summary) ?? "",
    old_values: plainObject(record.old_values),
    new_values: plainObject(record.new_values),
  };
}

export type McpApprovalPreview = {
  connection_name: string;
  tool: string;
  title: string | null;
  arguments: Record<string, JsonValue>;
};

export function mcpApprovalPreview(payload: JsonValue | null): McpApprovalPreview | null {
  const record = plainObject(payload ?? undefined);
  if (record === null || record.kind !== "mcp" || typeof record.tool !== "string") return null;
  return {
    connection_name: typeof record.connection_name === "string" ? record.connection_name : "Connector",
    tool: record.tool,
    title: typeof record.title === "string" ? record.title : null,
    arguments: plainObject(record.arguments) ?? {},
  };
}

function storedPayloadReason(payload: JsonValue | null): string | null {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const reason = payload.reason;
  return typeof reason === "string" ? reason : null;
}

/** Computed on read; no timers, registry or background writes. */
export function effectiveApprovalStatus(
  row: Pick<ApprovalRow, "status" | "created_at" | "payload">,
  taskStatus: TaskRow["status"],
  nowMs = Date.now(),
): ApprovalStatus {
  if (row.status === "pending") {
    const age = nowMs - Date.parse(row.created_at);
    if (
      age > APPROVAL_TIMEOUT_MS ||
      taskStatus === "completed" ||
      taskStatus === "failed"
    ) {
      return "expired";
    }
    return "pending";
  }
  if (row.status === "rejected") {
    const reason = storedPayloadReason(row.payload);
    if (reason === "timeout" || reason === "run_unavailable") {
      return "expired";
    }
  }
  return row.status;
}

export function approvalPayloadPreview(
  payload: JsonValue | null,
): ApprovalPayloadPreview {
  const record =
    payload !== null && typeof payload === "object" && !Array.isArray(payload)
      ? payload
      : {};
  const strings = (value: JsonValue | undefined): string[] =>
    Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string")
      : [];
  const text = (value: JsonValue | undefined): string =>
    typeof value === "string" ? value : "";
  return {
    to: strings(record.to),
    subject: text(record.subject),
    body: text(record.body),
    attachment_names: strings(record.attachment_names),
  };
}

export function toApprovalView(
  row: ApprovalRow,
  task: Pick<TaskRow, "goal" | "status">,
  nowMs = Date.now(),
): ApprovalView {
  return {
    id: row.id,
    task_id: row.task_id,
    task_goal: task.goal,
    action_type: row.action_type ?? row.action ?? "send_email",
    agent_name: row.agent_name ?? DEFAULT_APPROVAL_AGENT_NAME,
    reason: row.reason ?? SEND_EMAIL_APPROVAL_REASON,
    status: effectiveApprovalStatus(row, task.status, nowMs),
    payload: approvalPayloadPreview(row.payload),
    database: databaseApprovalPreview(row.payload),
    mcp: mcpApprovalPreview(row.payload),
    created_at: row.created_at,
    decided_at: row.decided_at,
    decision_comment: row.decision_comment,
    execution_status: row.execution_status,
    execution_error: row.execution_error,
  };
}
