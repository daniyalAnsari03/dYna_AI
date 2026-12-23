import { isUpload } from "../files/uploads.js";
import {
  DEFAULT_APPROVAL_LIST_LIMIT,
  MAX_APPROVAL_LIST_LIMIT,
  SEND_EMAIL_APPROVAL_REASON,
  asApprovalStatus,
  effectiveApprovalStatus,
  toApprovalView,
} from "./approvalView.js";
import type { ApprovalView } from "./approvalView.js";
import {
  elapsedMs,
  ACTION_CALLS,
  DATABASE_CALLS,
  MAX_ACTION_CALLS,
  MAX_DATABASE_CALLS,
  truncateToolIo,
  withoutKept,
  capHistoryText,
  toolHistoryColumns,
  MAX_TOOL_SUMMARY_DB_CHARS,
  type ApprovalDecision,
  type ApprovalExecutionUpdate,
  type ApprovalInsert,
  type ApprovalListOptions,
  type ApprovalRow,
  type ApprovalSummary,
  type ChatActionRows,
  type CreateTaskInput,
  type FileInsert,
  type FileRow,
  type JsonValue,
  type OtherChatRow,
  type PendingApproval,
  type ReviewInsert,
  type ReviewRow,
  type ReviewSummary,
  type StepInsert,
  type StepRow,
  type StepUpdate,
  type SubtaskInsert,
  type SubtaskRow,
  type SubtaskStatusUpdate,
  type TaskDetail,
  type TaskListItem,
  type TaskRepository,
  type TaskRow,
  type TaskStatus,
  type TaskStatusExtra,
  teamInstanceId,
  type TeamAgentRow,
  type TeamAgentStatusUpdate,
  type TeamDetail,
  type TeamPlanInput,
  type ToolCallInsert,
  type ToolCallRow,
  type ToolCallUpdate,
} from "./repository.js";

function nowIso(): string {
  return new Date().toISOString();
}

function teamDetail(rows: readonly TeamAgentRow[]): TeamDetail | null {
  if (rows.length === 0) {
    return null;
  }
  const sorted = [...rows].sort((a, b) => a.position - b.position);
  return {
    source: sorted[0].plan_source,
    attempts: sorted[0].attempts,
    members: sorted.map((row) => ({
      id: row.id,
      instance_id: teamInstanceId(row),
      template: row.agent_key,
      name: row.agent_name,
      position: row.position,
      tools: [...row.tools],
      focus: row.focus,
      status: row.status,
      started_at: row.started_at,
      finished_at: row.finished_at,
    })),
  };
}

/**
 * In-memory TaskRepository with the same behavior as the Supabase
 * implementation (including the ownership rule and tool input/output
 * truncation). Used by tests and by anything that must run without a
 * database.
 */
export class MemoryTaskRepository implements TaskRepository {
  private readonly tasks = new Map<string, TaskRow>();
  private readonly steps = new Map<string, StepRow>();
  private readonly toolCalls = new Map<string, ToolCallRow>();
  private readonly files = new Map<string, FileRow>();
  private readonly approvals = new Map<string, ApprovalRow>();
  private readonly teamAgents = new Map<string, TeamAgentRow>();
  private readonly subtasks = new Map<string, SubtaskRow>();
  private readonly reviews = new Map<string, ReviewRow>();

  /** Seeds a task row (tests use this instead of an insert route). */
  addTask(row: TaskRow): void {
    this.tasks.set(row.id, row);
  }

  /** Seeds a produced file row (tests use this; no public write route). */
  addFile(
    file: Omit<FileRow, "name" | "created_at" | "storage_path"> & {
      name: string;
      storage_path?: string;
      created_at?: string;
    },
  ): void {
    this.files.set(file.id, {
      id: file.id,
      task_id: file.task_id,
      name: file.name,
      mime_type: file.mime_type,
      storage_path: file.storage_path ?? `${file.task_id}/${file.name}`,
      size_bytes: file.size_bytes,
      created_at: file.created_at ?? nowIso(),
    });
  }

  /** Seeds an approval row (tests use this; no public write route). */
  addApproval(input: {
    id: string;
    task_id: string;
    action: string;
    payload?: JsonValue | null;
    status?: ApprovalRow["status"];
    created_at?: string;
    decided_at?: string | null;
    tool_call_id?: string | null;
    payload_hash?: string | null;
    decided_by?: string | null;
    executed_at?: string | null;
    user_id?: string | null;
    action_type?: string | null;
    agent_name?: string | null;
    reason?: string | null;
    decision_comment?: string | null;
    execution_status?: "ok" | "failed" | null;
    execution_error?: string | null;
  }): void {
    this.approvals.set(input.id, {
      id: input.id,
      task_id: input.task_id,
      tool_call_id: input.tool_call_id ?? null,
      action: input.action,
      payload: input.payload ?? null,
      status: input.status ?? "pending",
      created_at: input.created_at ?? nowIso(),
      decided_at: input.decided_at ?? null,
      payload_hash: input.payload_hash ?? null,
      decided_by: input.decided_by ?? null,
      executed_at: input.executed_at ?? null,
      user_id: input.user_id ?? null,
      action_type: input.action_type ?? input.action ?? "send_email",
      agent_name: input.agent_name ?? null,
      reason: input.reason ?? null,
      decision_comment: input.decision_comment ?? null,
      execution_status: input.execution_status ?? null,
      execution_error: input.execution_error ?? null,
    });
  }

  async createTask(input: CreateTaskInput): Promise<TaskRow> {
    const row: TaskRow = {
      conversation_id: input.conversation_id ?? crypto.randomUUID(),
      id: crypto.randomUUID(),
      user_id: input.user_id,
      goal: input.goal,
      title: null,
      status: "queued",
      enabled_tools: [...input.enabled_tools],
      require_approval: input.require_approval,
      summary: null,
      error_message: null,
      created_at: nowIso(),
      started_at: null,
      finished_at: null,
    };
    this.tasks.set(row.id, row);
    return { ...row };
  }

  async listDatabaseCalls(taskIds: readonly string[]): Promise<ToolCallRow[]> {
    return [...this.toolCalls.values()]
      .filter((call) => taskIds.includes(call.task_id) && (DATABASE_CALLS as readonly string[]).includes(call.tool_name))
      .reverse().slice(0, MAX_DATABASE_CALLS).map((call) => ({ ...call }));
  }

  async listChatFiles(taskIds: readonly string[], limit: number): Promise<FileRow[]> {
    return [...this.files.values()].filter((file) => taskIds.includes(file.task_id) && !isUpload(file)).reverse().slice(0, limit);
  }

  async listChatActions(taskIds: readonly string[]): Promise<ChatActionRows> {
    const own = <T extends { task_id: string; created_at: string }>(rows: Iterable<T>) =>
      [...rows].filter((row) => taskIds.includes(row.task_id)).reverse().slice(0, MAX_ACTION_CALLS).map((row) => ({ ...row }));
    return {
      calls: own([...this.toolCalls.values()].filter((call) => (ACTION_CALLS as readonly string[]).includes(call.tool_name))),
      approvals: own(this.approvals.values()),
      files: own([...this.files.values()].filter((file) => !isUpload(file))),
    };
  }

  async listOtherChats(userId: string, exceptConversationId: string | undefined, limit: number): Promise<OtherChatRow[]> {
    const tasks = [...this.tasks.values()]
      .filter((task) => task.user_id === userId && !task.history_deleted_at && task.conversation_id !== undefined && task.conversation_id !== exceptConversationId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const chats = new Map<string, OtherChatRow>();
    for (const task of tasks) {
      const chat = chats.get(task.conversation_id!);
      if (chat !== undefined) chat.title ??= task.title ?? null;
      else if (task.status === "completed") {
        chats.set(task.conversation_id!, { conversation_id: task.conversation_id!, title: task.title ?? null, goal: task.goal, summary: task.summary, created_at: task.created_at });
      }
    }
    return [...chats.values()].slice(0, limit);
  }

  async recentTurns(userId: string, conversationId: string) {
    return [...this.tasks.values()].filter(t => t.user_id === userId &&
      t.conversation_id === conversationId && !t.history_deleted_at)
      .sort((a, b) => a.created_at.localeCompare(b.created_at)).slice(-6)
      .map(({goal, summary}) => ({goal, summary}));
  }

  async hideConversations(userId: string, ids: string[]) {
    for (const task of this.tasks.values()) {
      if (task.user_id === userId && task.conversation_id && ids.includes(task.conversation_id)) {
        task.history_deleted_at ??= nowIso();
      }
    }
  }

  async listConversation(userId: string, conversationId: string): Promise<TaskRow[]> {
    return [...this.tasks.values()]
      .filter((task) => task.user_id === userId && task.conversation_id === conversationId && !task.history_deleted_at)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
  }

  async listTasks(userId: string): Promise<TaskListItem[]> {
    const rows = [...this.tasks.values()]
      .filter((task) => task.user_id === userId && !task.history_deleted_at)
      .sort((a, b) => {
        const byDate = Date.parse(b.created_at) - Date.parse(a.created_at);
        return byDate !== 0 ? byDate : 0;
      });
    return rows.map((task) => ({
      ...(task.conversation_id ? { conversation_id: task.conversation_id } : {}),
      id: task.id,
      goal: task.goal,
      ...(task.title === undefined ? {} : { title: task.title }),
      status: task.status,
      created_at: task.created_at,
      agent_count: new Set(
        [...this.steps.values()]
          .filter((step) => step.task_id === task.id)
          .map((step) => step.agent),
      ).size,
    }));
  }

  async getTaskDetail(
    taskId: string,
    userId: string,
  ): Promise<TaskDetail | null> {
    const task = await this.getTask(taskId, userId);
    if (task === null) {
      return null;
    }

    const steps = this.listSteps(taskId);
    const toolCalls = this.listToolCalls(taskId).map((call) => ({ ...call, output: withoutKept(call.output) }));
    const approvalRows = [...this.approvals.values()]
      .filter((approval) => approval.task_id === taskId)
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));

    const pending = approvalRows.filter(
      (approval) => approval.status === "pending",
    );
    const latestPending = pending[pending.length - 1];
    const pendingApproval: PendingApproval | null =
      latestPending === undefined
        ? null
        : {
            id: latestPending.id,
            action: latestPending.action,
            payload: latestPending.payload,
            status: latestPending.status,
          };

    const files = [...this.files.values()]
      .filter((file) => file.task_id === taskId && !isUpload(file))
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
      .map((file) => ({
        id: file.id,
        name: file.name,
        mime_type: file.mime_type,
        size_bytes: file.size_bytes,
      }));

    return {
      ...task,
      steps,
      total_steps: steps.length,
      elapsed_ms: elapsedMs(task.started_at, task.finished_at),
      tool_calls: toolCalls,
      files,
      images: [...this.files.values()].filter((file) => file.task_id === taskId && isUpload(file)).map(({ id, name }) => ({ id, name })),
      pending_approval: pendingApproval,
      approvals: approvalRows.map(
        (approval): ApprovalSummary => ({
          id: approval.id,
          action: approval.action,
          status: approval.status,
          decided_at: approval.decided_at,
          created_at: approval.created_at,
          payload: approval.payload,
          effective_status: effectiveApprovalStatus(
            { ...approval, status: asApprovalStatus(approval.status) },
            task.status,
          ),
          execution_status: approval.execution_status,
          execution_error: approval.execution_error,
        }),
      ),
      team: teamDetail(
        [...this.teamAgents.values()].filter(
          (agent) => agent.task_id === taskId,
        ),
      ),
      subtasks: await this.listSubtasks(taskId),
      reviews: (await this.listReviews(taskId)).map(
        (row): ReviewSummary => ({
          attempt: row.attempt,
          status: row.status,
          checks: row.checks,
          feedback: row.feedback,
          revision_requested: row.revision_requested,
          created_at: row.created_at,
        }),
      ),
    };
  }

  async getTask(taskId: string, userId: string): Promise<TaskRow | null> {
    const task = this.tasks.get(taskId);
    if (task === undefined) {
      return null;
    }
    return task.user_id === userId ? task : null;
  }

  async setTaskStatus(
    taskId: string,
    status: TaskStatus,
    extra?: TaskStatusExtra,
  ): Promise<void> {
    const task = this.tasks.get(taskId);
    if (task === undefined) {
      return;
    }
    task.status = status;
    if (extra !== undefined) {
      Object.assign(task, extra);
    }
  }

  async insertStep(input: StepInsert): Promise<StepRow> {
    const row: StepRow = {
      id: crypto.randomUUID(),
      task_id: input.task_id,
      agent: input.agent,
      step_index: input.step_index,
      status: input.status ?? "waiting",
      message: input.message ?? null,
      started_at: input.started_at ?? null,
      finished_at: input.finished_at ?? null,
    };
    this.steps.set(row.id, row);
    return { ...row };
  }

  async updateStep(stepId: string, patch: StepUpdate): Promise<void> {
    const step = this.steps.get(stepId);
    if (step === undefined) {
      return;
    }
    Object.assign(step, patch);
  }

  async insertToolCall(input: ToolCallInsert): Promise<ToolCallRow> {
    const row: ToolCallRow = {
      id: crypto.randomUUID(),
      task_id: input.task_id,
      step_id: input.step_id ?? null,
      tool_name: input.tool_name,
      input: truncateToolIo(input.input ?? null),
      output: truncateToolIo(input.output ?? null),
      status: input.status ?? "running",
      created_at: nowIso(),
      agent_name: null,
      input_summary: null,
      result_summary: null,
      ...toolHistoryColumns(input),
    };
    this.toolCalls.set(row.id, row);
    return { ...row };
  }

  async getToolCall(taskId: string, toolCallId: string): Promise<ToolCallRow | null> {
    const row = this.toolCalls.get(toolCallId);
    return row === undefined || row.task_id !== taskId ? null : { ...row };
  }

  async updateToolCall(
    toolCallId: string,
    patch: ToolCallUpdate,
  ): Promise<void> {
    const call = this.toolCalls.get(toolCallId);
    if (call === undefined) {
      return;
    }
    const update: ToolCallUpdate = { ...patch };
    if (patch.output !== undefined) {
      update.output = truncateToolIo(patch.output);
    }
    if (patch.result_summary !== undefined) {
      update.result_summary = capHistoryText(patch.result_summary, MAX_TOOL_SUMMARY_DB_CHARS);
    }
    Object.assign(call, update);
  }

  async setTaskSummary(taskId: string, summary: string): Promise<void> {
    const task = this.tasks.get(taskId);
    if (task !== undefined) {
      task.summary = summary;
    }
  }

  async setTaskTitle(taskId: string, userId: string, title: string): Promise<void> {
    const task = this.tasks.get(taskId);
    if (task !== undefined && task.user_id === userId) {
      task.title ??= title;
    }
  }

  async setTaskError(taskId: string, message: string): Promise<void> {
    const task = this.tasks.get(taskId);
    if (task !== undefined) {
      task.error_message = message;
    }
  }

  async insertFile(input: FileInsert): Promise<FileRow> {
    const row: FileRow = {
      id: crypto.randomUUID(),
      task_id: input.task_id,
      name: input.name,
      mime_type: input.mime_type,
      storage_path: input.storage_path,
      size_bytes: input.size_bytes,
      ...(input.design === undefined ? {} : { design: input.design }),
      created_at: nowIso(),
    };
    this.files.set(row.id, row);
    return { ...row };
  }

  async lastFileDesign(userId: string, mimeType: string, taskIds?: readonly string[]): Promise<string | null> {
    const mine = [...this.files.values()].filter((file) => file.mime_type === mimeType && file.design && (taskIds?.includes(file.task_id) ?? true) && this.tasks.get(file.task_id)?.user_id === userId);
    return mine.at(-1)?.design ?? null;
  }

  async listImages(taskId: string): Promise<FileRow[]> {
    return [...this.files.values()].filter((file) => file.task_id === taskId && isUpload(file)).map((file) => ({ ...file }));
  }

  async listFiles(taskId: string): Promise<FileRow[]> {
    return [...this.files.values()]
      .filter((file) => file.task_id === taskId)
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
      .map((file) => ({ ...file }));
  }

  async deleteFile(fileId: string, taskId: string): Promise<FileRow | null> {
    const file = this.files.get(fileId);
    if (file === undefined || file.task_id !== taskId) {
      return null;
    }
    this.files.delete(fileId);
    return { ...file };
  }

  async getFileForUser(fileId: string, userId: string): Promise<FileRow | null> {
    const file = this.files.get(fileId);
    if (file === undefined) {
      return null;
    }
    const task = await this.getTask(file.task_id, userId);
    return task === null ? null : { ...file };
  }

  async insertApproval(input: ApprovalInsert): Promise<ApprovalRow> {
    const row: ApprovalRow = {
      id: crypto.randomUUID(),
      task_id: input.task_id,
      tool_call_id: input.tool_call_id ?? null,
      action: input.action,
      payload: input.payload ?? null,
      status: input.status ?? "pending",
      created_at: nowIso(),
      decided_at: null,
      payload_hash: input.payload_hash ?? null,
      decided_by: null,
      executed_at: null,
      user_id: input.user_id ?? null,
      action_type: input.action_type ?? input.action ?? "send_email",
      agent_name: input.agent_name ?? null,
      reason: input.reason ?? null,
      decision_comment: null,
      execution_status: null,
      execution_error: null,
    };
    this.approvals.set(row.id, row);
    return { ...row };
  }

  async getApproval(
    approvalId: string,
    userId: string,
  ): Promise<ApprovalRow | null> {
    const approval = this.approvals.get(approvalId);
    if (approval === undefined) {
      return null;
    }
    const task = await this.getTask(approval.task_id, userId);
    return task === null ? null : { ...approval };
  }

  private async approvalViewFor(
    row: ApprovalRow,
  ): Promise<ApprovalView | null> {
    const task = this.tasks.get(row.task_id);
    if (task === undefined) {
      return null;
    }
    const view = toApprovalView(row, task);
    if (view.status === "expired" && row.status === "pending") {
      await this.expireApproval(row.id, new Date().toISOString());
      view.status = "expired";
    }
    return view;
  }

  async listApprovals(
    userId: string,
    options: ApprovalListOptions = {},
  ): Promise<ApprovalView[]> {
    const limit = Math.min(
      Math.max(options.limit ?? DEFAULT_APPROVAL_LIST_LIMIT, 1),
      MAX_APPROVAL_LIST_LIMIT,
    );
    const rows = [...this.approvals.values()]
      .filter((row) => row.user_id === userId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    const views: ApprovalView[] = [];
    for (const row of rows) {
      const view = await this.approvalViewFor(row);
      if (view === null) {
        continue;
      }
      if (options.status === undefined || view.status === options.status) {
        views.push(view);
      }
      if (views.length >= limit) {
        break;
      }
    }
    return views;
  }

  async getApprovalDetail(
    userId: string,
    approvalId: string,
  ): Promise<ApprovalView | null> {
    const row = this.approvals.get(approvalId);
    if (row === undefined || row.user_id !== userId) {
      return null;
    }
    return this.approvalViewFor(row);
  }

  async expireApproval(
    approvalId: string,
    decidedAt: string,
  ): Promise<boolean> {
    const approval = this.approvals.get(approvalId);
    if (approval === undefined || approval.status !== "pending") {
      return false;
    }
    approval.status = "expired";
    approval.decided_at = decidedAt;
    approval.decided_by = null;
    return true;
  }

  async decideApproval(
    approvalId: string,
    decision: ApprovalDecision,
  ): Promise<boolean> {
    const approval = this.approvals.get(approvalId);
    if (approval === undefined || approval.status !== "pending") {
      return false;
    }
    approval.status = decision.status;
    approval.decided_by = decision.decided_by;
    approval.decided_at = decision.decided_at;
    approval.decision_comment = decision.comment ?? null;
    if (decision.payload !== undefined) {
      approval.payload = decision.payload;
    }
    return true;
  }

  async setApprovalExecution(
    approvalId: string,
    update: ApprovalExecutionUpdate,
  ): Promise<void> {
    const approval = this.approvals.get(approvalId);
    if (approval === undefined) {
      return;
    }
    approval.execution_status = update.status;
    approval.execution_error =
      update.status === "failed" ? (update.error ?? "Execution failed.") : null;
  }

  async claimApprovedApproval(
    taskId: string,
    userId: string,
    payloadHash: string,
    executedAt: string,
  ): Promise<ApprovalRow | null> {
    const task = await this.getTask(taskId, userId);
    if (task === null) {
      return null;
    }
    const approval = [...this.approvals.values()].find(
      (row) =>
        row.task_id === taskId &&
        row.status === "approved" &&
        row.executed_at === null &&
        row.payload_hash === payloadHash,
    );
    if (approval === undefined) {
      return null;
    }
    approval.executed_at = executedAt;
    return { ...approval };
  }

  async replaceTeam(
    taskId: string,
    plan: TeamPlanInput,
  ): Promise<TeamDetail> {
    for (const [id, row] of this.teamAgents) {
      if (row.task_id === taskId) {
        this.teamAgents.delete(id);
      }
    }
    const rows = plan.members.map((member) => {
      const row: TeamAgentRow = {
        id: crypto.randomUUID(),
        task_id: taskId,
        instance_id: teamInstanceId({
          instance_id: member.instance_id,
          position: member.position,
        }),
        agent_key: member.template,
        agent_name: member.name,
        position: member.position,
        tools: [...member.tools],
        focus: member.focus,
        plan_source: plan.source,
        attempts: plan.attempts,
        status: "planned",
        started_at: null,
        finished_at: null,
        created_at: nowIso(),
      };
      this.teamAgents.set(row.id, row);
      return row;
    });
    const detail = teamDetail(rows);
    if (detail === null) {
      throw new Error("A team plan must have at least one member.");
    }
    return detail;
  }

  async listTeam(taskId: string): Promise<TeamDetail | null> {
    return teamDetail(
      [...this.teamAgents.values()].filter(
        (agent) => agent.task_id === taskId,
      ),
    );
  }

  async setTeamAgentStatus(
    taskAgentId: string,
    update: TeamAgentStatusUpdate,
  ): Promise<void> {
    const row = this.teamAgents.get(taskAgentId);
    if (row === undefined) {
      return;
    }
    row.status = update.status;
    if (update.started_at !== undefined) {
      row.started_at = update.started_at;
    }
    if (update.finished_at !== undefined) {
      row.finished_at = update.finished_at;
    }
  }

  async replaceSubtasks(
    taskId: string,
    userId: string,
    inserts: readonly SubtaskInsert[],
  ): Promise<SubtaskRow[]> {
    for (const [id, row] of this.subtasks) {
      if (row.task_id === taskId) {
        this.subtasks.delete(id);
      }
    }
    return inserts.map((input) => {
      const row: SubtaskRow = {
        id: crypto.randomUUID(),
        task_id: input.task_id,
        user_id: input.user_id,
        subtask_key: input.subtask_key,
        title: input.title,
        agent_instance_id: input.agent_instance_id,
        depends_on: [...input.depends_on],
        status: "waiting",
        output: null,
        error: null,
        attempt: 0,
        created_at: nowIso(),
        started_at: null,
        finished_at: null,
      };
      this.subtasks.set(row.id, row);
      return { ...row };
    });
  }

  async listSubtasks(taskId: string): Promise<SubtaskRow[]> {
    return [...this.subtasks.values()]
      .filter((row) => row.task_id === taskId)
      .map((row) => ({ ...row, depends_on: [...row.depends_on] }));
  }

  async getSubtaskForUser(
    subtaskId: string,
    userId: string,
  ): Promise<SubtaskRow | null> {
    const row = this.subtasks.get(subtaskId);
    if (row === undefined) {
      return null;
    }
    const task = await this.getTask(row.task_id, userId);
    return task === null
      ? null
      : { ...row, depends_on: [...row.depends_on] };
  }

  async setSubtaskStatus(
    subtaskId: string,
    update: SubtaskStatusUpdate,
  ): Promise<void> {
    const row = this.subtasks.get(subtaskId);
    if (row === undefined) {
      return;
    }
    Object.assign(row, update);
  }

  async insertReview(input: ReviewInsert): Promise<ReviewRow> {
    const row: ReviewRow = {
      id: crypto.randomUUID(),
      task_id: input.taskId,
      user_id: input.userId,
      attempt: input.attempt,
      status: input.status,
      checks: input.checks.map((item) => ({ ...item })),
      feedback: input.feedback,
      revision_requested: input.revisionRequested,
      created_at: nowIso(),
    };
    this.reviews.set(row.id, row);
    return {
      ...row,
      checks: row.checks.map((item) => ({ ...item })),
    };
  }

  async listReviews(taskId: string): Promise<ReviewRow[]> {
    return [...this.reviews.values()]
      .filter((row) => row.task_id === taskId)
      .sort((a, b) => a.attempt - b.attempt)
      .map((row) => ({
        ...row,
        checks: row.checks.map((item) => ({ ...item })),
      }));
  }

  getTaskById(taskId: string): TaskRow | undefined {
    const task = this.tasks.get(taskId);
    return task === undefined ? undefined : { ...task };
  }

  listSteps(taskId: string): StepRow[] {
    return [...this.steps.values()]
      .filter((step) => step.task_id === taskId)
      .sort((a, b) => a.step_index - b.step_index)
      .map((step) => ({ ...step }));
  }

  listToolCalls(taskId: string): ToolCallRow[] {
    return [...this.toolCalls.values()]
      .filter((call) => call.task_id === taskId)
      .map((call) => ({ ...call }));
  }
}
