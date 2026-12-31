export type MemoryCategory =
  | "preference"
  | "profile"
  | "instruction"
  | "task_summary"
  | "decision"
  | "other";

export type MemoryStatus = "pending" | "active";

export type MemoryScope = "user" | "company" | "task" | "document";

export type MemorySource = "manual" | "suggested";

export type MemoryAppliesWhen = "always" | "documents" | "email" | "chat";

export type Memory = {
  id: string;
  user_id: string;
  scope: MemoryScope;
  category: MemoryCategory;
  applies_when: MemoryAppliesWhen;
  content: string;
  status: MemoryStatus;
  source: MemorySource;
  source_task_id: string | null;
  created_at: string;
  updated_at: string;
};

export type MemorySettings = {
  user_id: string;
  enabled: boolean;
  allowed_categories: MemoryCategory[];
  updated_at: string;
};

export type MemoryInput = {
  content: string;
  category: MemoryCategory;
  applies_when?: MemoryAppliesWhen;
};

export type MemorySettingsInput = {
  enabled: boolean;
  allowed_categories: MemoryCategory[];
};

export type MemorySuggestedEvent = {
  count: number;
};

export type TaskStatus =
  | "queued"
  | "running"
  | "waiting_approval"
  | "completed"
  | "failed";

export type ToolCallStatus = "running" | "ok" | "failed";

export type ReviewStatus = "passed" | "failed";

export type ReviewCheckStatus = "passed" | "failed" | "skipped";

export type ReviewCheck = {
  id: string;
  label: string;
  status: ReviewCheckStatus;
  detail: string;
};

/** One stored review as returned by GET /tasks/:id. */
export type TaskReview = {
  attempt: number;
  status: ReviewStatus;
  checks: ReviewCheck[];
  feedback: string | null;
  revision_requested: boolean;
  created_at: string;
};

export type AgentTextBlock = {
  agent: string;
  step_index: number;
  text: string;
  done: boolean;
};

export type CreateTaskRequest = {
  parent_task_id?: string;
  goal: string;
  tools: string[];
  require_approval: boolean;
  timezone?: string;
  /** Part B: the Database connector this question may use (TS engine only). */
  connector_id?: string;
  /** Connections switched off in the "+" menu; never used for this question. */
  disabled_connector_ids?: string[];
  /** Photos sent with the message, base64. */
  images?: { name: string; data: string }[];
  /** the chosen AI and its thinking (TS engine only) */
  ai?: "luna" | "terra";
  thinking?: "low" | "medium" | "high";
};

export type CreateTaskResponse = {
  id: string;
};

export type EmailAttachment = {
  id: string;
  name: string;
};

export type EmailApprovalPayload = {
  to: string[];
  subject: string;
  body: string;
  attachments: EmailAttachment[];
  attachment_names?: string[];
};

/** Part B: a database tool waiting for approval (payload kind "database"). */
export type DatabaseApprovalPayload = {
  connection_id?: string | null;
  /** Readable request (table, columns, filters...) saved by the backend. */
  request?: Record<string, unknown> | null;
  connection_name: string;
  tool: string;
  title: string;
  table: string | null;
  row_key: string | null;
  summary: string;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
};

/** A tool of an own MCP server waiting for approval (payload kind "mcp"). */
export type McpApprovalPayload = {
  connection_name: string;
  tool: string;
  title: string | null;
  arguments: Record<string, unknown>;
};

export type PendingApproval = {
  id: string;
  action: string;
  payload: EmailApprovalPayload | null;
  /** Set for database approvals; payload is then null. */
  database?: DatabaseApprovalPayload | null;
  mcp?: McpApprovalPayload | null;
  status: string;
};

export type ApprovalStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "changes_requested"
  | "expired";

export type ApprovalPayloadPreview = {
  to: string[];
  subject: string;
  body: string;
  attachment_names: string[];
};

export type ApprovalCenterItem = {
  id: string;
  task_id: string;
  task_goal: string;
  action_type: string;
  agent_name: string;
  reason: string;
  status: ApprovalStatus;
  payload: ApprovalPayloadPreview;
  database?: DatabaseApprovalPayload | null;
  mcp?: McpApprovalPayload | null;
  created_at: string;
  decided_at: string | null;
  decision_comment: string | null;
  execution_status: "ok" | "failed" | null;
  execution_error: string | null;
};

export type ApprovalListQuery = {
  status?: ApprovalStatus;
  limit?: number;
  signal?: AbortSignal;
};

export type ApprovalRecord = {
  id: string;
  action: string;
  status: string;
  effective_status?: string | null;
  execution_status?: "ok" | "failed" | null;
  execution_error?: string | null;
  decided_at: string | null;
  message?: string | null;
};

export type TaskFile = {
  id: string;
  name: string;
  mime_type: string | null;
  size_bytes: number | null;
};

export type TaskListItem = {
  conversation_id?: string;
  id: string;
  goal: string;
  /** Short name of the chat, on its first question only. */
  title?: string | null;
  status: TaskStatus;
  created_at: string;
  agent_count?: number;
};

export type TaskResult = {
  task_id: string;
  status: string;
  summary: string | null;
  time_ms: number | null;
  tools_used: number;
  files: TaskFile[];
};

export type FileDownload = {
  url: string;
  name: string;
};

export type ApprovalDecision = "approve" | "reject" | "request_changes";

export type ApprovalDecisionResponse = {
  id?: string;
  status?: string;
  approval_id?: string;
  decision?: string;
  message?: string | null;
};

export type TaskStep = {
  id: string;
  task_id: string;
  agent: string;
  step_index: number;
  status: "waiting" | "working" | "done" | "failed";
  message: string | null;
  started_at: string | null;
  finished_at: string | null;
};

export type ToolCall = {
  id: string;
  task_id: string;
  step_id: string | null;
  tool_name: string;
  input: Record<string, unknown> | null;
  output: Record<string, unknown> | unknown[] | null;
  status: ToolCallStatus;
  created_at: string;
  agent_name?: string | null;
  result_summary?: string | null;
  input_summary?: string | null;
};

export type TaskDetail = {
  /** Photos the user sent with this message. */
  images?: { id: string; name: string }[];
  conversation_id?: string;
  id: string;
  goal: string;
  title?: string | null;
  status: TaskStatus;
  enabled_tools: string[];
  require_approval: boolean;
  summary: string | null;
  error_message: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  steps: TaskStep[];
  tool_calls: ToolCall[];
  pending_approval?: PendingApproval | null;
  approvals?: ApprovalRecord[];
  files?: TaskFile[];
  team?: TaskTeam | null;
  subtasks?: TaskSubtask[];
  reviews?: TaskReview[];
};

/** Tool names exposed by GET /agents/templates (ts-service agents/templates.ts). */
export type TeamTool = "web_search" | "create_pdf" | "create_xlsx" | "create_md";

/** Public template shape returned by GET /agents/templates. */
export type AgentTemplate = {
  key: string;
  name: string;
  description: string;
  responsibilities: string[];
  allowed_tools: TeamTool[];
};

export type TeamAgentStatus = "planned" | "running" | "done" | "failed";

/** One member of the `team` object added to GET /tasks/:id. */
export type TeamMember = {
  id: string;
  instance_id: string;
  template: string;
  name: string;
  position: number;
  tools: TeamTool[];
  focus: string | null;
  status: TeamAgentStatus;
  started_at: string | null;
  finished_at: string | null;
};

export type TaskTeam = {
  source: "planned" | "fallback";
  attempts: 1 | 2;
  members: TeamMember[];
};

export type SubtaskStatus =
  | "waiting"
  | "working"
  | "done"
  | "failed"
  | "skipped";

/** One row of the `subtasks` array added to GET /tasks/:id. */
export type TaskSubtask = {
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

/** Local view status: the detail uses planned/running, events use waiting/working. */
export type TeamAgentViewStatus = "waiting" | "working" | "done" | "failed";

export type TeamAgentView = {
  key: string;
  instanceId: string;
  name: string;
  template: string;
  position: number;
  status: TeamAgentViewStatus;
  output: string | null;
  error: string | null;
};

export type SubtaskView = {
  id: string;
  key: string;
  title: string;
  status: SubtaskStatus;
  output: string | null;
  error: string | null;
  attempt: number;
  agentInstanceId: string;
  dependsOn: string[];
};

export type TeamPlannedEvent = {
  task_id: string;
  source: "planned" | "fallback";
  attempts: 1 | 2;
  agents: Array<{
    template: string;
    name: string;
    position: number;
    tools: TeamTool[];
    instance_id?: string;
  }>;
};

export type AgentStartedEvent = {
  task_id: string;
  template: string;
  agent: string;
  position: number;
  instance_id?: string;
};

export type AgentDoneEvent = AgentStartedEvent & { output: string };

export type AgentFailedEvent = AgentStartedEvent & { error: string };

export type SubtaskStartedEvent = {
  task_id: string;
  subtask_id: string;
  title: string;
  agent_instance_id: string;
  attempt: number;
};

export type SubtaskDoneEvent = {
  task_id: string;
  subtask_id: string;
  title: string;
  output: string;
};

export type SubtaskFailedEvent = {
  task_id: string;
  subtask_id: string;
  title: string;
  error: string;
  attempt: number;
};

export type SubtaskSkippedEvent = {
  task_id: string;
  subtask_id: string;
  title: string;
  reason: string;
};

export type ReviewStartedEvent = {
  task_id: string;
  attempt: number;
};

export type ReviewCheckFinishedEvent = {
  task_id: string;
  attempt: number;
  id: string;
  label: string;
  status: ReviewCheckStatus;
};

export type ReviewDoneEvent = {
  task_id: string;
  attempt: number;
  status: ReviewStatus;
};

/** Local state: detail data plus the output/error only delivered by events. */
export type TeamAgentState = TeamMember & {
  output: string | null;
  error: string | null;
};

export type TeamState = {
  team: {
    source: "planned" | "fallback";
    attempts: 1 | 2;
    members: TeamAgentState[];
  } | null;
  subtasks: TaskSubtask[];
};

/** Local view: status is null until review_done; detail text comes from detail. */
export type ReviewAttemptView = Omit<TaskReview, "status"> & {
  status: ReviewStatus | null;
};

export type ReviewState = {
  attempts: ReviewAttemptView[];
  runningAttempt: number | null;
};

/** Cost Manager: every cost is estimated from tokens × prices the user sets. */
export type UsageWindow = { from: string; to: string };

export type CostBasis = "estimated";

export type UsageSummary = UsageWindow & {
  currency: string;
  cost_basis: CostBasis;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  model_calls: number;
  tool_calls: number;
  estimated_cost: number | null;
  priced_tokens: number;
  unpriced_tokens: number;
  price_not_set_models: string[];
  unavailable_events: number;
};

export type UsageAgentRow = {
  agent_name: string;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  calls: number;
  estimated_cost: number | null;
  price_not_set: boolean;
  cost_basis: CostBasis;
};

export type UsageTaskRow = {
  task_id: string;
  goal: string;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  calls: number;
  estimated_cost: number | null;
  price_not_set: boolean;
  cost_basis: CostBasis;
  created_at: string;
};

export type UsageDailyRow = {
  day: string;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  estimated_cost: number | null;
  price_not_set: boolean;
  cost_basis: CostBasis;
};

export type ModelPrice = {
  model: string;
  input_per_million: number;
  output_per_million: number;
  currency: string;
  updated_at: string;
};

export type UsagePricingResponse = {
  prices: ModelPrice[];
  unpriced_models: string[];
};

export type UsagePricingInput = {
  model: string;
  input_per_million: number;
  output_per_million: number;
};

export type UsageBudget = {
  daily_limit: number | null;
  monthly_limit: number | null;
  currency: string;
  alerts_enabled: boolean;
  updated_at: string | null;
};

export type UsageBudgetInput = {
  daily_limit: number | null;
  monthly_limit: number | null;
  alerts_enabled: boolean;
};

export type UsageAlertLevel = "ok" | "warning" | "exceeded" | "unknown";

export type UsageAlertItem = {
  period: "daily" | "monthly";
  limit: number | null;
  spent_estimated: number | null;
  percent: number | null;
  level: UsageAlertLevel;
  reason?: string;
  cost_basis: CostBasis;
};

export type UsageAlertsResponse = {
  currency: string;
  cost_basis: CostBasis;
  alerts_enabled: boolean;
  items: UsageAlertItem[];
};
