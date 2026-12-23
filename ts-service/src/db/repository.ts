/**
 * Task repository contract for the engine.
 *
 * The types mirror the Supabase columns exactly (snake_case, see
 * `supabase/migrations/20261029001751_init_schema.sql`,
 * `20261107000000_task_ownership_rls.sql` and the additive E0.6b migration
 * for `approvals`). No new tables; E0.6b only adds nullable approval columns.
 */

import type { ApprovalView } from "./approvalView.js";

export type TaskStatus =
  | "queued"
  | "running"
  | "waiting_approval"
  | "completed"
  | "failed";

export type StepStatus = "waiting" | "working" | "done" | "failed";

export type ToolCallStatus = "running" | "ok" | "failed";

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | { [key: string]: JsonValue }
  | JsonValue[];

export type TaskRow = {
  conversation_id?: string;
  history_deleted_at?: string | null;
  id: string;
  user_id: string | null;
  goal: string;
  /** Short name of the chat, on its first question only. */
  title?: string | null;
  status: TaskStatus;
  enabled_tools: string[];
  require_approval: boolean;
  summary: string | null;
  error_message: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
};

export type StepRow = {
  id: string;
  task_id: string;
  agent: string;
  step_index: number;
  status: StepStatus;
  message: string | null;
  started_at: string | null;
  finished_at: string | null;
};

export type ToolCallRow = {
  id: string;
  task_id: string;
  step_id: string | null;
  tool_name: string;
  input: JsonValue | null;
  output: JsonValue | null;
  status: ToolCallStatus;
  created_at: string;
  /** Plan A5.6 history columns (migration 20261221010000); NULL on old rows. */
  agent_name?: string | null;
  input_summary?: string | null;
  result_summary?: string | null;
};

/** Row shape of GET /tasks (list): task fields plus the agent count. */
export type TaskListItem = {
  conversation_id?: string;
  id: string;
  goal: string;
  title?: string | null;
  status: TaskStatus;
  created_at: string;
  agent_count: number;
};

/** One produced file as shown in GET /tasks/{id}. */
export type TaskDetailFile = {
  id: string;
  name: string;
  mime_type: string | null;
  size_bytes: number | null;
};

/** A full row of the existing `files` table (E0.6a). */
export type FileRow = {
  id: string;
  task_id: string;
  name: string;
  mime_type: string | null;
  storage_path: string;
  size_bytes: number | null;
  /** layout and colors of a created file; not set for older files */
  design?: string | null;
  created_at: string;
};

export type FileInsert = {
  task_id: string;
  name: string;
  mime_type: string;
  storage_path: string;
  size_bytes: number;
  design?: string;
};

export type ApprovalStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "changes_requested"
  | "expired";

/** Full row of the `approvals` table, including the additive approval-center columns. */
export type ApprovalRow = {
  id: string;
  task_id: string;
  tool_call_id: string | null;
  action: string;
  payload: JsonValue | null;
  status: ApprovalStatus;
  created_at: string;
  decided_at: string | null;
  payload_hash: string | null;
  decided_by: string | null;
  executed_at: string | null;
  user_id: string | null;
  action_type: string | null;
  agent_name: string | null;
  reason: string | null;
  decision_comment: string | null;
  execution_status: "ok" | "failed" | null;
  execution_error: string | null;
};

export type ApprovalInsert = {
  task_id: string;
  tool_call_id?: string | null;
  action: string;
  payload?: JsonValue | null;
  status?: ApprovalStatus;
  payload_hash?: string | null;
  user_id?: string | null;
  action_type?: string | null;
  agent_name?: string | null;
  reason?: string | null;
};

export type ApprovalDecision = {
  status: "approved" | "rejected" | "changes_requested" | "expired";
  decided_by: string | null;
  decided_at: string;
  /** Optional additive payload update, e.g. the rejection reason. */
  payload?: JsonValue | null;
  /** User feedback, stored as data and capped by the API at 500 chars. */
  comment?: string | null;
};

export type ApprovalListOptions = {
  status?: ApprovalStatus;
  limit?: number;
};

export type ApprovalExecutionUpdate = {
  status: "ok" | "failed";
  error?: string;
};

/** One decided or pending approval as shown in the detail History. */
export type ApprovalSummary = {
  id: string;
  action: string | null;
  status: string | null;
  decided_at: string | null;
  created_at?: string;
  payload?: JsonValue | null;
  effective_status?: string;
  execution_status?: "ok" | "failed" | null;
  execution_error?: string | null;
};

/** The latest pending approval, for rebuilding the approval card. */
export type PendingApproval = {
  id: string;
  action: string | null;
  payload: JsonValue | null;
  status: string;
};

export type TeamPlanSource = "planned" | "fallback";
export type TeamAgentStatus = "planned" | "running" | "done" | "failed";

export type TeamAgentRow = {
  id: string;
  task_id: string;
  /** Planner instance id; legacy rows fall back to `agent-<position>`. */
  instance_id?: string;
  agent_key: string;
  agent_name: string;
  position: number;
  tools: string[];
  focus: string | null;
  plan_source: TeamPlanSource;
  attempts: 1 | 2;
  status: TeamAgentStatus;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
};

export type TeamMemberInput = {
  template: string;
  name: string;
  position: number;
  tools: string[];
  focus: string | null;
  /** Planner instance id; omitted by legacy callers. */
  instance_id?: string;
};

export type TeamPlanInput = {
  source: TeamPlanSource;
  attempts: 1 | 2;
  members: TeamMemberInput[];
};

export type TeamDetail = {
  source: TeamPlanSource;
  attempts: 1 | 2;
  members: Array<
    TeamMemberInput & {
      id: string;
      instance_id: string;
      status: TeamAgentStatus;
      started_at: string | null;
      finished_at: string | null;
    }
  >;
};

/** Planner instance id stored on a team row, with the legacy default. */
export function teamInstanceId(
  row: Pick<TeamAgentRow, "instance_id" | "position">,
): string {
  return row.instance_id ?? `agent-${row.position}`;
}

export type TeamAgentStatusUpdate = {
  status: TeamAgentStatus;
  started_at?: string | null;
  finished_at?: string | null;
};

export type SubtaskStatus =
  | "waiting"
  | "working"
  | "done"
  | "failed"
  | "skipped";

/** Full row of the additive `task_subtasks` table (Part C). */
export type SubtaskRow = {
  id: string;
  task_id: string;
  user_id: string;
  subtask_key: string;
  title: string;
  agent_instance_id: string;
  depends_on: string[];
  status: SubtaskStatus;
  output: string | null;
  error: string | null;
  attempt: number;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
};

export type SubtaskInsert = {
  task_id: string;
  user_id: string;
  subtask_key: string;
  title: string;
  agent_instance_id: string;
  depends_on: string[];
};

export type SubtaskStatusUpdate = Partial<
  Pick<
    SubtaskRow,
    | "status"
    | "output"
    | "error"
    | "attempt"
    | "started_at"
    | "finished_at"
  >
>;

export type SubtaskDetail = SubtaskRow;

export type ReviewStatus = "passed" | "failed";

/** Deterministic validator result stored in task_reviews.checks. */
export type ReviewCheck = {
  id: string;
  label: string;
  status: "passed" | "failed" | "skipped";
  detail: string;
};

export type ReviewRow = {
  id: string;
  task_id: string;
  user_id: string;
  attempt: number;
  status: ReviewStatus;
  checks: ReviewCheck[];
  feedback: string | null;
  revision_requested: boolean;
  created_at: string;
};

export type ReviewInsert = {
  taskId: string;
  userId: string;
  attempt: number;
  status: ReviewStatus;
  checks: readonly ReviewCheck[];
  feedback: string | null;
  revisionRequested: boolean;
};

/** One stored review as shown in GET /tasks/{id}. */
export type ReviewSummary = {
  attempt: number;
  status: ReviewStatus;
  checks: ReviewCheck[];
  feedback: string | null;
  revision_requested: boolean;
  created_at: string;
};

/** Input of createTask: what POST /tasks stores. */
export type CreateTaskInput = {
  conversation_id?: string;
  goal: string;
  enabled_tools: string[];
  require_approval: boolean;
  user_id: string;
};

/** Additive summary of the memory_used SSE event, without memory text. */
export type MemoryUsedSummary = {
  count: number;
  categories: string[];
};

/** JSON shape of GET /tasks/{id} (same as the Python backend). */
export type TaskDetail = TaskRow & {
  steps: StepRow[];
  total_steps: number;
  elapsed_ms: number | null;
  tool_calls: ToolCallRow[];
  files: TaskDetailFile[];
  /** Photos the user sent with this message. */
  images?: Array<{ id: string; name: string }>;
  pending_approval: PendingApproval | null;
  approvals: ApprovalSummary[];
  team: TeamDetail | null;
  subtasks: SubtaskDetail[];
  reviews: ReviewSummary[];
  memory_used?: MemoryUsedSummary;
};

/** Extra task columns settable together with the status. */
export type TaskStatusExtra = Partial<
  Pick<TaskRow, "summary" | "error_message" | "started_at" | "finished_at">
>;

export type StepInsert = {
  task_id: string;
  agent: string;
  step_index: number;
  status?: StepStatus;
  message?: string | null;
  started_at?: string | null;
  finished_at?: string | null;
};

export type StepUpdate = Partial<
  Pick<StepRow, "status" | "message" | "started_at" | "finished_at">
>;

export type ToolCallInsert = {
  task_id: string;
  step_id?: string | null;
  tool_name: string;
  input?: JsonValue | null;
  output?: JsonValue | null;
  status?: ToolCallStatus;
  /** Plan A5.6: who called the tool, and short redacted summaries (<= 500 chars). */
  agent_name?: string | null;
  input_summary?: string | null;
  result_summary?: string | null;
};

export type ToolCallUpdate = Partial<
  Pick<ToolCallRow, "output" | "status" | "result_summary">
>;

/** Max length of input_summary / result_summary (DB check constraint). */
export const MAX_TOOL_SUMMARY_DB_CHARS = 500;
/** Max length of tool_calls.agent_name (DB check constraint). */
export const MAX_TOOL_AGENT_NAME_CHARS = 120;

/** Caps a history text to its column limit; undefined stays undefined. */
export function capHistoryText(
  value: string | null | undefined,
  max: number,
): string | null | undefined {
  if (value === undefined || value === null) {
    return value;
  }
  return value.length <= max ? value : value.slice(0, max);
}

/** Only the history columns that were given, capped to their DB limits. */
export function toolHistoryColumns(input: {
  agent_name?: string | null;
  input_summary?: string | null;
  result_summary?: string | null;
}): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  const agent = capHistoryText(input.agent_name, MAX_TOOL_AGENT_NAME_CHARS);
  const summaryIn = capHistoryText(input.input_summary, MAX_TOOL_SUMMARY_DB_CHARS);
  const summaryOut = capHistoryText(input.result_summary, MAX_TOOL_SUMMARY_DB_CHARS);
  if (agent !== undefined) out.agent_name = agent;
  if (summaryIn !== undefined) out.input_summary = summaryIn;
  if (summaryOut !== undefined) out.result_summary = summaryOut;
  return out;
}

/** Truncation limit for tool_calls input/output, same as the Python side. */
export const MAX_TOOL_IO_CHARS = 2000;
/** The steps whose rows the next messages of a chat can use. */
export const DATABASE_CALLS = ["show_rows", "count_rows", "sum_and_group", "add_row", "update_row", "delete_row"] as const;
export const MAX_DATABASE_CALLS = 60;
/** Steps of a chat that a later message gets as "Actions done in this chat". */
export const ACTION_CALLS = ["send_email", "create_pdf", "create_xlsx", "create_md", "web_search", "mcp_call"] as const;
export const MAX_ACTION_CALLS = 40;
export type ChatActionRows = { calls: ToolCallRow[]; approvals: ApprovalRow[]; files: FileRow[] };
export type OtherChatRow = { conversation_id: string; title: string | null; goal: string; summary: string | null; created_at: string };
/** A database step with a data card keeps the whole card (connectors/dataCard.ts). */
export const MAX_CARD_IO_CHARS = 40_000;
/** The card and, beside it, the rows with their long texts for later messages and files. */
export const MAX_KEPT_IO_CHARS = 80_000;
/** The result a window of a connector is drawn from (mcp/chatTools.ts), with the text for later messages. */
export const MAX_APP_IO_CHARS = 280_000;

/**
 * ms between started_at and finished_at (or now, for a running task);
 * null when the task has not started. Same rule as the Python backend.
 */
export function elapsedMs(
  startedAt: string | null,
  finishedAt: string | null,
): number | null {
  if (startedAt === null) {
    return null;
  }
  const started = Date.parse(startedAt);
  if (Number.isNaN(started)) {
    return null;
  }
  const finished = finishedAt === null ? NaN : Date.parse(finishedAt);
  const end = Number.isNaN(finished) ? Date.now() : finished;
  return Math.max(0, end - started);
}

/**
 * ms between started_at and finished_at, only when both are known and valid.
 * Used by GET /tasks/{id}/result, which must not substitute `now` for a task
 * that has not finished.
 */
export function finishedMs(
  startedAt: string | null,
  finishedAt: string | null,
): number | null {
  if (startedAt === null || finishedAt === null) {
    return null;
  }
  const started = Date.parse(startedAt);
  const finished = Date.parse(finishedAt);
  if (Number.isNaN(started) || Number.isNaN(finished)) {
    return null;
  }
  return Math.max(0, finished - started);
}

/**
 * Caps a tool_calls input/output value at MAX_TOOL_IO_CHARS chars when
 * saving, mirroring the Python `_truncate_tool_io`: strings pass through,
 * other values are JSON-encoded first, and an over-limit value is stored as
 * the truncated text plus "...".
 */
export function truncateToolIo(value: JsonValue | null): JsonValue | null {
  if (value === null) {
    return null;
  }
  if (typeof value === "object" && !Array.isArray(value) && "app" in value) {
    if (JSON.stringify(value).length <= MAX_APP_IO_CHARS) return value;
    const { app: _app, ...rest } = value;
    return truncateToolIo(rest);
  }
  if (typeof value === "object" && !Array.isArray(value) && "kept" in value) {
    // Rows for later messages; when they are too many the step is saved without them.
    return JSON.stringify(value).length <= ("card" in value ? MAX_KEPT_IO_CHARS : MAX_CARD_IO_CHARS) ? value : truncateToolIo(withoutKept(value));
  }
  const text = stringifyToolIo(value);
  const hasCard = typeof value === "object" && !Array.isArray(value) && "card" in value;
  if (text.length <= (hasCard ? MAX_CARD_IO_CHARS : MAX_TOOL_IO_CHARS)) {
    return value;
  }
  return `${text.slice(0, MAX_TOOL_IO_CHARS)}...`;
}

/** `kept` holds rows for the next messages of the chat; it is never sent to the page. */
export function withoutKept(output: JsonValue | null): JsonValue | null {
  if (typeof output !== "object" || output === null || Array.isArray(output) || !("kept" in output || "app" in output)) return output;
  const { kept: _kept, app, ...rest } = output;
  // the page asks for a window when it draws it
  if (typeof app === "object" && app !== null && !Array.isArray(app)) rest.app = { connection: app.connection ?? null, tool: app.tool ?? null };
  // nothing but kept text: the page shows the short result line instead
  return Object.keys(rest).length === 0 ? null : rest;
}

function stringifyToolIo(value: JsonValue): string {
  if (typeof value === "string") {
    return value;
  }
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/**
 * Access to the task tables used by the engine.
 *
 * Ownership rule: `getTask` is the only method that filters by `user_id`
 * (the `tasks` table is the only one that has the column). A `null` return
 * means "not found or not owned" and the caller must answer 404. The other
 * tables are reached only through a task that was already verified as owned
 * by a successful `getTask` call.
 */
export interface TaskRepository {
  /** Inserts a task with status queued; used by POST /tasks. */
  createTask(input: CreateTaskInput): Promise<TaskRow>;
  /** Tasks owned by the user, newest first, with the distinct agent count. */
  listTasks(userId: string): Promise<TaskListItem[]>;
  /** Finished database reads and changes of these questions, for the next message of the chat. */
  listDatabaseCalls(taskIds: readonly string[]): Promise<ToolCallRow[]>;
  /** Files of these questions, newest first, at most `limit`. */
  listChatFiles(taskIds: readonly string[], limit: number): Promise<FileRow[]>;
  /** Emails, files and searches of these questions, newest first (engine/chatActions.ts). */
  listChatActions(taskIds: readonly string[]): Promise<ChatActionRows>;
  /** The newest finished question of the user's other chats, newest first; deleted chats are left out. */
  listOtherChats(userId: string, exceptConversationId: string | undefined, limit: number): Promise<OtherChatRow[]>;
  recentTurns(userId: string, conversationId: string): Promise<Pick<TaskRow, "goal" | "summary">[]>;
  hideConversations(userId: string, ids: string[]): Promise<void>;
  /** The questions of one chat of the user that is not deleted, first one first. */
  listConversation(userId: string, conversationId: string): Promise<TaskRow[]>;
  /**
   * Full detail JSON for GET /tasks/{id}; null when the task does not exist
   * or is not owned by the user (the caller must answer 404, never 403).
   */
  getTaskDetail(taskId: string, userId: string): Promise<TaskDetail | null>;
  getTask(taskId: string, userId: string): Promise<TaskRow | null>;
  setTaskStatus(
    taskId: string,
    status: TaskStatus,
    extra?: TaskStatusExtra,
  ): Promise<void>;
  insertStep(input: StepInsert): Promise<StepRow>;
  updateStep(stepId: string, patch: StepUpdate): Promise<void>;
  insertToolCall(input: ToolCallInsert): Promise<ToolCallRow>;
  updateToolCall(toolCallId: string, patch: ToolCallUpdate): Promise<void>;
  /** One step with its whole output; the caller has checked who owns the task. */
  getToolCall(taskId: string, toolCallId: string): Promise<ToolCallRow | null>;
  setTaskSummary(taskId: string, summary: string): Promise<void>;
  /** Names a new chat; a name that is already there stays. */
  setTaskTitle(taskId: string, userId: string, title: string): Promise<void>;
  setTaskError(taskId: string, message: string): Promise<void>;
  /** Inserts one produced file row (E0.6a). */
  insertFile(input: FileInsert): Promise<FileRow>;
  /** Design of the newest file of this type that the user got, on request only in some tasks; null without one. */
  lastFileDesign(userId: string, mimeType: string, taskIds?: readonly string[]): Promise<string | null>;
  /** All file rows of a task, oldest first (max-files check). */
  listFiles(taskId: string): Promise<FileRow[]>;
  /** The photos the user sent with this message; they are in none of the other file lists. */
  listImages(taskId: string): Promise<FileRow[]>;
  /** Deletes one file row only when it belongs to `taskId`; null otherwise. */
  deleteFile(fileId: string, taskId: string): Promise<FileRow | null>;
  /**
   * A file row only when its task belongs to the user; null otherwise. The
   * caller reaches files only through an owned task, like the Python backend.
   */
  getFileForUser(fileId: string, userId: string): Promise<FileRow | null>;
  /** Inserts one approval row (E0.6b). */
  insertApproval(input: ApprovalInsert): Promise<ApprovalRow>;
  /**
   * An approval row only when its task belongs to the user; null otherwise.
   * Ownership is checked through `getTask`, the only `user_id` source.
   */
  getApproval(approvalId: string, userId: string): Promise<ApprovalRow | null>;
  /**
   * Approval Center list: rows owned by the user, newest first. Status is the
   * effective read-time status; expiry is persisted lazily and never overwrites
   * a decided row.
   */
  listApprovals(
    userId: string,
    options?: ApprovalListOptions,
  ): Promise<ApprovalView[]>;
  /** Approval Center detail (including the task goal), or null when not owned. */
  getApprovalDetail(
    userId: string,
    approvalId: string,
  ): Promise<ApprovalView | null>;
  /** Conditional pending -> expired update used only by read-time expiry. */
  expireApproval(approvalId: string, decidedAt: string): Promise<boolean>;
  /**
   * Moves a PENDING approval to approved/rejected/changes_requested/expired
   * with a conditional update. Returns false when the row does not exist or is
   * no longer pending, so two concurrent decisions cannot both win.
   */
  decideApproval(
    approvalId: string,
    decision: ApprovalDecision,
  ): Promise<boolean>;
  /** Records the secret-free result of an approved side effect. */
  setApprovalExecution(
    approvalId: string,
    update: ApprovalExecutionUpdate,
  ): Promise<void>;
  /**
   * Atomically claims one approved, not-yet-executed approval of this task
   * whose payload hash matches. Returns the claimed row, or null when there is
   * no matching approval; the caller must not send anything in that case.
   */
  claimApprovedApproval(
    taskId: string,
    userId: string,
    payloadHash: string,
    executedAt: string,
  ): Promise<ApprovalRow | null>;
  /** Replaces the planned team for a task and returns the stored detail. */
  replaceTeam(taskId: string, plan: TeamPlanInput): Promise<TeamDetail>;
  /** Stored team for a task, or null when no plan was stored. */
  listTeam(taskId: string): Promise<TeamDetail | null>;
  /** Updates one team agent's lifecycle fields. */
  setTeamAgentStatus(
    taskAgentId: string,
    update: TeamAgentStatusUpdate,
  ): Promise<void>;
  /** Replaces the subtask rows of a task with the validated plan. */
  replaceSubtasks(
    taskId: string,
    userId: string,
    subtasks: readonly SubtaskInsert[],
  ): Promise<SubtaskRow[]>;
  /** All subtask rows of a task in plan order. */
  listSubtasks(taskId: string): Promise<SubtaskRow[]>;
  /** A subtask row only when its task belongs to the user; null otherwise. */
  getSubtaskForUser(
    subtaskId: string,
    userId: string,
  ): Promise<SubtaskRow | null>;
  /** Updates one subtask row only; the caller owns concurrency. */
  setSubtaskStatus(
    subtaskId: string,
    update: SubtaskStatusUpdate,
  ): Promise<void>;
  /** Inserts one additive review attempt row. */
  insertReview(input: ReviewInsert): Promise<ReviewRow>;
  /** Stored review attempts of a task, oldest attempt first. */
  listReviews(taskId: string): Promise<ReviewRow[]>;
}
