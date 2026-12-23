import { isUpload } from "../files/uploads.js";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import {
  DEFAULT_APPROVAL_LIST_LIMIT,
  MAX_APPROVAL_LIST_LIMIT,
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
  type TaskDetailFile,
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

const LIST_COLUMNS = [
  "id, goal, status, created_at, conversation_id, title",
  "id, goal, status, created_at, conversation_id",
  "id, goal, status, created_at",
] as const;

function dbError(context: string, error: PostgrestError): Error {
  return new Error(`${context}: ${error.message} (code ${error.code})`);
}

function toTeamDetail(rows: readonly TeamAgentRow[]): TeamDetail | null {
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
 * TaskRepository backed by the existing Supabase tables, using the
 * service-role client (which bypasses RLS, like the Python backend).
 *
 * Every query on a table that has `user_id` filters by it; `task_steps` and
 * `tool_calls` have no `user_id` column and must only be reached after the
 * caller verified task ownership through `getTask`.
 */
export class SupabaseTaskRepository implements TaskRepository {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  /** Returns null when the task does not exist or is not owned by the user. */
  async getTask(taskId: string, userId: string): Promise<TaskRow | null> {
    const { data, error } = await this.client
      .from("tasks")
      .select("*")
      .eq("id", taskId)
      .eq("user_id", userId)
      .maybeSingle();

    if (error !== null) {
      throw dbError("getTask failed", error);
    }
    if (data === null || data === undefined) {
      return null;
    }
    return data as TaskRow;
  }

  async createTask(input: CreateTaskInput): Promise<TaskRow> {
    const { data, error } = await this.client
      .from("tasks")
      .insert({
        goal: input.goal,
        enabled_tools: [...input.enabled_tools],
        require_approval: input.require_approval,
        user_id: input.user_id,
        ...(input.conversation_id ? { conversation_id: input.conversation_id } : {}),
        status: "queued" as TaskStatus,
      })
      .select()
      .single();

    if (error !== null) {
      throw dbError("createTask failed", error);
    }
    return data as TaskRow;
  }

  async listDatabaseCalls(taskIds: readonly string[]): Promise<ToolCallRow[]> {
    if (taskIds.length === 0) return [];
    const { data, error } = await this.client.from("tool_calls").select("*")
      .in("task_id", [...taskIds]).in("tool_name", [...DATABASE_CALLS])
      .order("created_at", { ascending: false }).limit(MAX_DATABASE_CALLS);
    if (error !== null) throw dbError("listDatabaseCalls failed", error);
    return (data ?? []) as ToolCallRow[];
  }

  async listChatFiles(taskIds: readonly string[], limit: number): Promise<FileRow[]> {
    if (taskIds.length === 0) return [];
    const { data, error } = await this.client.from("files").select("*")
      .in("task_id", [...taskIds]).not("storage_path", "like", "%/uploads/%").order("created_at", { ascending: false }).limit(limit);
    if (error !== null) throw dbError("listChatFiles failed", error);
    return (data ?? []) as FileRow[];
  }

  async listChatActions(taskIds: readonly string[]): Promise<ChatActionRows> {
    if (taskIds.length === 0) return { calls: [], approvals: [], files: [] };
    const newest = (table: string, columns: string) =>
      this.client.from(table).select(columns).in("task_id", [...taskIds])
        .order("created_at", { ascending: false }).limit(MAX_ACTION_CALLS);
    const [calls, approvals, files] = await Promise.all([
      newest("tool_calls", "id, task_id, step_id, tool_name, input, kept:output->>kept, status, created_at, input_summary, result_summary")
        .in("tool_name", [...ACTION_CALLS]),
      newest("approvals", "*"),
      newest("files", "*"),
    ]);
    for (const { error } of [calls, approvals, files]) {
      if (error !== null) throw dbError("listChatActions failed", error);
    }
    return {
      // only the kept text: the result of a window can be large
      calls: ((calls.data ?? []) as unknown as Array<ToolCallRow & { kept: string | null }>)
        .map(({ kept, ...call }) => ({ ...call, output: kept === null ? null : { kept } })),
      approvals: (approvals.data ?? []) as unknown as ApprovalRow[],
      files: ((files.data ?? []) as unknown as FileRow[]).filter((file) => !isUpload(file)),
    };
  }

  async listOtherChats(userId: string, exceptConversationId: string | undefined, limit: number): Promise<OtherChatRow[]> {
    // The answers are long, so they are read only for the chats that are used.
    const query = this.client.from("tasks").select("id, goal, status, created_at, conversation_id, title")
      .eq("user_id", userId).is("history_deleted_at", null);
    if (exceptConversationId !== undefined) query.neq("conversation_id", exceptConversationId);
    const { data, error } = await query.order("created_at", { ascending: false }).limit(150);
    if (error !== null) throw dbError("listOtherChats failed", error);
    const rows = (data ?? []) as Array<Pick<TaskRow, "id" | "goal" | "status" | "created_at"> & { conversation_id: string | null; title: string | null }>;
    const chats = new Map<string, OtherChatRow & { id: string }>();
    for (const row of rows) {
      if (row.conversation_id === null) continue;
      const chat = chats.get(row.conversation_id);
      // the name of a chat is saved with its first question
      if (chat !== undefined) chat.title ??= row.title;
      else if (row.status === "completed") {
        chats.set(row.conversation_id, { id: row.id, conversation_id: row.conversation_id, title: row.title, goal: row.goal, summary: null, created_at: row.created_at });
      }
    }
    const chosen = [...chats.values()].slice(0, limit);
    if (chosen.length === 0) return [];
    const answers = await this.client.from("tasks").select("id, summary").eq("user_id", userId).in("id", chosen.map((chat) => chat.id));
    if (answers.error !== null) throw dbError("listOtherChats answers failed", answers.error);
    const summaries = new Map((answers.data ?? []).map((row) => [row.id as string, row.summary as string | null]));
    return chosen.map(({ id, ...chat }) => ({ ...chat, summary: summaries.get(id) ?? null }));
  }

  async recentTurns(userId: string, conversationId: string) {
    const { data, error } = await this.client.from("tasks").select("goal, summary")
      .eq("user_id", userId).eq("conversation_id", conversationId)
      .is("history_deleted_at", null).order("created_at", {ascending:false})
      .order("id", {ascending:false}).limit(6);
    if (error) throw dbError("conversation lookup failed", error);
    return (data ?? []).reverse();
  }

  async hideConversations(userId: string, ids: string[]) {
    const { error } = await this.client.rpc("hide_task_conversations", {
      p_user_id: userId, p_conversations: ids, p_confirmed: true,
    });
    if (error) throw dbError("hide conversations failed", error);
  }

  async listConversation(userId: string, conversationId: string): Promise<TaskRow[]> {
    const { data, error } = await this.client.from("tasks").select("*")
      .eq("user_id", userId).eq("conversation_id", conversationId)
      .is("history_deleted_at", null).order("created_at", { ascending: true })
      .order("id", { ascending: true });
    if (error !== null) throw dbError("listConversation failed", error);
    return (data ?? []) as TaskRow[];
  }

  async listTasks(userId: string): Promise<TaskListItem[]> {
    const tasks: Omit<TaskListItem, "agent_count">[] = [];
    // The newest columns first; a database without them still lists its chats.
    let version = 0;
    for (;;) {
      const legacy = version === LIST_COLUMNS.length - 1;
      const query = this.client.from("tasks").select(LIST_COLUMNS[version]!)
        .eq("user_id", userId);
      if (!legacy) query.is("history_deleted_at", null);
      const { data, error } = await query.order("created_at", { ascending: false })
        .order("id", {ascending:false}).range(tasks.length, tasks.length + 499);
      if (!legacy && (error?.code === "42703" || error?.code === "PGRST204")) {
        version += 1;
        continue;
      }
      if (error) throw dbError("listTasks failed", error);
      tasks.push(...((data ?? []) as unknown as typeof tasks));
      if (!data || data.length < 500) break;
    }

    // One extra query for this user's tasks: distinct agents per task.
    // agent_count is additive: a failed query yields counts of 0, like the
    // Python backend.
    const agentCounts = new Map<string, Set<string>>();
    if (tasks.length > 0) {
      try {
        const { data: stepData, error: stepError } = await this.client
          .from("task_steps")
          .select("task_id, agent")
          .in(
            "task_id",
            tasks.map((task) => task.id),
          );
        if (stepError === null && stepData !== null) {
          for (const row of stepData as Array<{
            task_id: string;
            agent: string;
          }>) {
            const set = agentCounts.get(row.task_id) ?? new Set<string>();
            set.add(row.agent);
            agentCounts.set(row.task_id, set);
          }
        }
      } catch {
        // agent_count is additive; never fail the list over it
      }
    }

    return tasks.map((task) => ({
      ...task,
      agent_count: agentCounts.get(task.id)?.size ?? 0,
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

    const { data: stepData, error: stepError } = await this.client
      .from("task_steps")
      .select("*")
      .eq("task_id", taskId)
      .order("step_index");
    if (stepError !== null) {
      throw dbError("getTaskDetail steps failed", stepError);
    }
    const steps = (stepData ?? []) as StepRow[];

    const { data: callData, error: callError } = await this.client
      .from("tool_calls")
      .select("*")
      .eq("task_id", taskId)
      .order("created_at");
    if (callError !== null) {
      throw dbError("getTaskDetail tool_calls failed", callError);
    }
    const toolCalls = ((callData ?? []) as ToolCallRow[]).map((call) => ({ ...call, output: withoutKept(call.output) }));

    // Additive fields below: files and approvals never fail the endpoint.
    const files: TaskDetailFile[] = [];
    const images: Array<{ id: string; name: string }> = [];
    try {
      const { data: fileData, error: fileError } = await this.client
        .from("files")
        .select("id, name, mime_type, size_bytes, storage_path")
        .eq("task_id", taskId)
        .order("created_at");
      if (fileError === null) {
        for (const { storage_path, ...file } of (fileData ?? []) as Array<TaskDetailFile & { storage_path: string }>) {
          if (isUpload({ storage_path })) images.push({ id: file.id, name: file.name });
          else files.push(file);
        }
      }
    } catch {
      // additive field; never fail the endpoint over it
    }

    let approvals: ApprovalSummary[] = [];
    let pendingApproval: PendingApproval | null = null;
    try {
      const { data: approvalData, error: approvalError } = await this.client
        .from("approvals")
        .select("*")
        .eq("task_id", taskId)
        .order("created_at");
      if (approvalError === null && approvalData !== null) {
        const rows = approvalData as Array<{
          id: string;
          action: string;
          payload: PendingApproval["payload"];
          status: string;
          created_at: string;
          decided_at: string | null;
          execution_status: "ok" | "failed" | null;
          execution_error: string | null;
        }>;
        approvals = rows.map((row) => ({
          id: row.id,
          action: row.action,
          status: row.status,
          decided_at: row.decided_at,
          created_at: row.created_at,
          payload: row.payload,
          effective_status: effectiveApprovalStatus(
            { ...row, status: asApprovalStatus(row.status) },
            task.status,
          ),
          execution_status: row.execution_status,
          execution_error: row.execution_error,
        }));
        const pending = rows.filter((row) => row.status === "pending");
        const latest = pending[pending.length - 1];
        if (latest !== undefined) {
          pendingApproval = {
            id: latest.id,
            action: latest.action,
            payload: latest.payload,
            status: latest.status,
          };
        }
      }
    } catch {
      // additive fields; never fail the endpoint over them
    }

    let team: TeamDetail | null = null;
    try {
      team = await this.listTeam(taskId);
    } catch {
      // additive field; never fail the endpoint over it
    }

    let subtasks: SubtaskRow[] = [];
    try {
      subtasks = await this.listSubtasks(taskId);
    } catch {
      // additive field; never fail the endpoint over it
    }

    let reviews: ReviewSummary[] = [];
    try {
      reviews = (await this.listReviews(taskId)).map(
        (row): ReviewSummary => ({
          attempt: row.attempt,
          status: row.status,
          checks: row.checks,
          feedback: row.feedback,
          revision_requested: row.revision_requested,
          created_at: row.created_at,
        }),
      );
    } catch {
      // additive field; never fail the endpoint over it
    }

    return {
      ...task,
      steps,
      total_steps: steps.length,
      elapsed_ms: elapsedMs(task.started_at, task.finished_at),
      tool_calls: toolCalls,
      files,
      images,
      pending_approval: pendingApproval,
      approvals,
      team,
      subtasks,
      reviews,
    };
  }

  async setTaskStatus(
    taskId: string,
    status: TaskStatus,
    extra?: TaskStatusExtra,
  ): Promise<void> {
    const { error } = await this.client
      .from("tasks")
      .update({ status, ...extra })
      .eq("id", taskId);

    if (error !== null) {
      throw dbError("setTaskStatus failed", error);
    }
  }

  async insertStep(input: StepInsert): Promise<StepRow> {
    const { data, error } = await this.client
      .from("task_steps")
      .insert({
        task_id: input.task_id,
        agent: input.agent,
        step_index: input.step_index,
        status: input.status ?? "waiting",
        message: input.message ?? null,
        started_at: input.started_at ?? null,
        finished_at: input.finished_at ?? null,
      })
      .select()
      .single();

    if (error !== null) {
      throw dbError("insertStep failed", error);
    }
    return data as StepRow;
  }

  async updateStep(stepId: string, patch: StepUpdate): Promise<void> {
    const { error } = await this.client
      .from("task_steps")
      .update(patch)
      .eq("id", stepId);

    if (error !== null) {
      throw dbError("updateStep failed", error);
    }
  }

  async insertToolCall(input: ToolCallInsert): Promise<ToolCallRow> {
    const { data, error } = await this.client
      .from("tool_calls")
      .insert({
        task_id: input.task_id,
        step_id: input.step_id ?? null,
        tool_name: input.tool_name,
        input: truncateToolIo(input.input ?? null),
        output: truncateToolIo(input.output ?? null),
        status: input.status ?? "running",
        ...toolHistoryColumns(input),
      })
      .select()
      .single();

    if (error !== null) {
      throw dbError("insertToolCall failed", error);
    }
    return data as ToolCallRow;
  }

  async getToolCall(taskId: string, toolCallId: string): Promise<ToolCallRow | null> {
    const { data, error } = await this.client.from("tool_calls").select().eq("id", toolCallId).eq("task_id", taskId).maybeSingle();
    if (error !== null) throw dbError("getToolCall failed", error);
    return (data ?? null) as ToolCallRow | null;
  }

  async updateToolCall(
    toolCallId: string,
    patch: ToolCallUpdate,
  ): Promise<void> {
    const update: ToolCallUpdate = { ...patch };
    if (patch.output !== undefined) {
      update.output = truncateToolIo(patch.output);
    }
    if (patch.result_summary !== undefined) {
      update.result_summary = capHistoryText(patch.result_summary, MAX_TOOL_SUMMARY_DB_CHARS);
    }
    const { error } = await this.client
      .from("tool_calls")
      .update(update)
      .eq("id", toolCallId);

    if (error !== null) {
      throw dbError("updateToolCall failed", error);
    }
  }

  async setTaskSummary(taskId: string, summary: string): Promise<void> {
    const { error } = await this.client
      .from("tasks")
      .update({ summary })
      .eq("id", taskId);

    if (error !== null) {
      throw dbError("setTaskSummary failed", error);
    }
  }

  async setTaskTitle(taskId: string, userId: string, title: string): Promise<void> {
    const { error } = await this.client
      .from("tasks")
      .update({ title })
      .eq("id", taskId)
      .eq("user_id", userId)
      .is("title", null);

    if (error !== null) {
      throw dbError("setTaskTitle failed", error);
    }
  }

  async setTaskError(taskId: string, message: string): Promise<void> {
    const { error } = await this.client
      .from("tasks")
      .update({ error_message: message })
      .eq("id", taskId);

    if (error !== null) {
      throw dbError("setTaskError failed", error);
    }
  }

  async insertFile(input: FileInsert): Promise<FileRow> {
    const row = {
      task_id: input.task_id,
      name: input.name,
      mime_type: input.mime_type,
      storage_path: input.storage_path,
      size_bytes: input.size_bytes,
    };
    const insert = (values: typeof row & { design?: string }) => this.client.from("files").insert(values).select().single();
    let { data, error } = await insert(input.design === undefined ? row : { ...row, design: input.design });
    // the file counts more than its design on a database without the column
    if (error !== null && input.design !== undefined && /design/u.test(error.message)) ({ data, error } = await insert(row));

    if (error !== null) {
      throw dbError("insertFile failed", error);
    }
    return data as FileRow;
  }

  async lastFileDesign(userId: string, mimeType: string, taskIds?: readonly string[]): Promise<string | null> {
    let query = this.client
      .from("files")
      .select("design, tasks!inner(user_id)")
      .eq("tasks.user_id", userId)
      .eq("mime_type", mimeType)
      .not("design", "is", null);
    if (taskIds !== undefined) query = query.in("task_id", [...taskIds]);
    const { data, error } = await query
      .order("created_at", { ascending: false })
      .limit(1);

    if (error !== null) {
      throw dbError("lastFileDesign failed", error);
    }
    return (data?.[0] as { design?: string } | undefined)?.design ?? null;
  }

  async listImages(taskId: string): Promise<FileRow[]> {
    const { data, error } = await this.client.from("files").select("*")
      .eq("task_id", taskId).like("storage_path", "%/uploads/%").order("created_at");
    if (error !== null) throw dbError("listImages failed", error);
    return (data ?? []) as FileRow[];
  }

  async listFiles(taskId: string): Promise<FileRow[]> {
    const { data, error } = await this.client
      .from("files")
      .select("*")
      .eq("task_id", taskId)
      .order("created_at");

    if (error !== null) {
      throw dbError("listFiles failed", error);
    }
    return ((data ?? []) as FileRow[]).filter((file) => !isUpload(file));
  }

  async deleteFile(fileId: string, taskId: string): Promise<FileRow | null> {
    const { data, error } = await this.client
      .from("files")
      .delete()
      .eq("id", fileId)
      .eq("task_id", taskId)
      .select()
      .maybeSingle();

    if (error !== null) {
      throw dbError("deleteFile failed", error);
    }
    return data === null || data === undefined ? null : (data as FileRow);
  }

  async getFileForUser(fileId: string, userId: string): Promise<FileRow | null> {
    const { data, error } = await this.client
      .from("files")
      .select("*")
      .eq("id", fileId)
      .maybeSingle();

    if (error !== null) {
      throw dbError("getFileForUser failed", error);
    }
    if (data === null || data === undefined) {
      return null;
    }
    const file = data as FileRow;
    const task = await this.getTask(file.task_id, userId);
    return task === null ? null : file;
  }

  async insertApproval(input: ApprovalInsert): Promise<ApprovalRow> {
    const { data, error } = await this.client
      .from("approvals")
      .insert({
        task_id: input.task_id,
        tool_call_id: input.tool_call_id ?? null,
        action: input.action,
        payload: input.payload ?? null,
        status: input.status ?? "pending",
        payload_hash: input.payload_hash ?? null,
        user_id: input.user_id ?? null,
        action_type: input.action_type ?? input.action ?? "send_email",
        agent_name: input.agent_name ?? null,
        reason: input.reason ?? null,
      })
      .select()
      .single();

    if (error !== null) {
      throw dbError("insertApproval failed", error);
    }
    return data as ApprovalRow;
  }

  private async approvalViewFor(
    row: ApprovalRow,
    userId: string,
  ): Promise<ApprovalView | null> {
    const task = await this.getTask(row.task_id, userId);
    if (task === null) {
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
    const { data, error } = await this.client
      .from("approvals")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(MAX_APPROVAL_LIST_LIMIT);

    if (error !== null) {
      throw dbError("listApprovals failed", error);
    }
    const views: ApprovalView[] = [];
    for (const row of (data ?? []) as ApprovalRow[]) {
      const view = await this.approvalViewFor(row, userId);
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
    const { data, error } = await this.client
      .from("approvals")
      .select("*")
      .eq("id", approvalId)
      .eq("user_id", userId)
      .maybeSingle();

    if (error !== null) {
      throw dbError("getApprovalDetail failed", error);
    }
    if (data === null || data === undefined) {
      return null;
    }
    return this.approvalViewFor(data as ApprovalRow, userId);
  }

  async expireApproval(
    approvalId: string,
    decidedAt: string,
  ): Promise<boolean> {
    const { data, error } = await this.client
      .from("approvals")
      .update({
        status: "expired",
        decided_at: decidedAt,
        decided_by: null,
      })
      .eq("id", approvalId)
      .eq("status", "pending")
      .select("id");

    if (error !== null) {
      throw dbError("expireApproval failed", error);
    }
    return (data ?? []).length > 0;
  }

  async getApproval(
    approvalId: string,
    userId: string,
  ): Promise<ApprovalRow | null> {
    const { data, error } = await this.client
      .from("approvals")
      .select("*")
      .eq("id", approvalId)
      .maybeSingle();

    if (error !== null) {
      throw dbError("getApproval failed", error);
    }
    if (data === null || data === undefined) {
      return null;
    }
    const approval = data as ApprovalRow;
    const task = await this.getTask(approval.task_id, userId);
    return task === null ? null : approval;
  }

  async decideApproval(
    approvalId: string,
    decision: ApprovalDecision,
  ): Promise<boolean> {
    const { data, error } = await this.client
      .from("approvals")
      .update({
        status: decision.status,
        decided_by: decision.decided_by,
        decided_at: decision.decided_at,
        decision_comment: decision.comment ?? null,
        ...(decision.payload === undefined
          ? {}
          : { payload: decision.payload }),
      })
      .eq("id", approvalId)
      .eq("status", "pending")
      .select("id");

    if (error !== null) {
      throw dbError("decideApproval failed", error);
    }
    return (data ?? []).length > 0;
  }

  async setApprovalExecution(
    approvalId: string,
    update: ApprovalExecutionUpdate,
  ): Promise<void> {
    const { error } = await this.client
      .from("approvals")
      .update({
        execution_status: update.status,
        execution_error:
          update.status === "failed" ? (update.error ?? "Execution failed.") : null,
      })
      .eq("id", approvalId)
      .select("id");

    if (error !== null) {
      throw dbError("setApprovalExecution failed", error);
    }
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
    const { data, error } = await this.client
      .from("approvals")
      .update({ executed_at: executedAt })
      .eq("task_id", taskId)
      .eq("status", "approved")
      .eq("payload_hash", payloadHash)
      .is("executed_at", null)
      .select()
      .limit(1)
      .maybeSingle();

    if (error !== null) {
      throw dbError("claimApprovedApproval failed", error);
    }
    return data === null || data === undefined
      ? null
      : (data as ApprovalRow);
  }

  async replaceTeam(
    taskId: string,
    plan: TeamPlanInput,
  ): Promise<TeamDetail> {
    const { error: deleteError } = await this.client
      .from("task_agents")
      .delete()
      .eq("task_id", taskId);
    if (deleteError !== null) {
      throw dbError("replaceTeam delete failed", deleteError);
    }

    const insertRows = plan.members.map((member) => ({
      task_id: taskId,
      ...(member.instance_id === undefined
        ? {}
        : { instance_id: member.instance_id }),
      agent_key: member.template,
      agent_name: member.name,
      position: member.position,
      tools: [...member.tools],
      focus: member.focus,
      plan_source: plan.source,
      attempts: plan.attempts,
      status: "planned" as const,
    }));
    const { data, error } = await this.client
      .from("task_agents")
      .insert(insertRows)
      .select();
    if (error !== null) {
      throw dbError("replaceTeam insert failed", error);
    }
    const detail = toTeamDetail((data ?? []) as TeamAgentRow[]);
    if (detail === null) {
      throw new Error("A team plan must have at least one member.");
    }
    return detail;
  }

  async listTeam(taskId: string): Promise<TeamDetail | null> {
    const { data, error } = await this.client
      .from("task_agents")
      .select("*")
      .eq("task_id", taskId)
      .order("position", { ascending: true });
    if (error !== null) {
      throw dbError("listTeam failed", error);
    }
    return toTeamDetail((data ?? []) as TeamAgentRow[]);
  }

  async setTeamAgentStatus(
    taskAgentId: string,
    update: TeamAgentStatusUpdate,
  ): Promise<void> {
    const { error } = await this.client
      .from("task_agents")
      .update(update)
      .eq("id", taskAgentId);
    if (error !== null) {
      throw dbError("setTeamAgentStatus failed", error);
    }
  }

  async replaceSubtasks(
    taskId: string,
    userId: string,
    inserts: readonly SubtaskInsert[],
  ): Promise<SubtaskRow[]> {
    const { error: deleteError } = await this.client
      .from("task_subtasks")
      .delete()
      .eq("task_id", taskId);
    if (deleteError !== null) {
      throw dbError("replaceSubtasks delete failed", deleteError);
    }

    const rows = inserts.map((input) => ({
      task_id: input.task_id,
      user_id: input.user_id,
      subtask_key: input.subtask_key,
      title: input.title,
      agent_instance_id: input.agent_instance_id,
      depends_on: [...input.depends_on],
      status: "waiting" as const,
      output: null,
      error: null,
      attempt: 0,
    }));
    if (rows.length === 0) {
      return [];
    }
    const { data, error } = await this.client
      .from("task_subtasks")
      .insert(rows)
      .select();
    if (error !== null) {
      throw dbError("replaceSubtasks insert failed", error);
    }
    return (data ?? []) as SubtaskRow[];
  }

  async listSubtasks(taskId: string): Promise<SubtaskRow[]> {
    const { data, error } = await this.client
      .from("task_subtasks")
      .select("*")
      .eq("task_id", taskId)
      .order("created_at", { ascending: true });
    if (error !== null) {
      throw dbError("listSubtasks failed", error);
    }
    return (data ?? []) as SubtaskRow[];
  }

  async getSubtaskForUser(
    subtaskId: string,
    userId: string,
  ): Promise<SubtaskRow | null> {
    const { data, error } = await this.client
      .from("task_subtasks")
      .select("*")
      .eq("id", subtaskId)
      .maybeSingle();
    if (error !== null) {
      throw dbError("getSubtaskForUser failed", error);
    }
    if (data === null || data === undefined) {
      return null;
    }
    const subtask = data as SubtaskRow;
    const task = await this.getTask(subtask.task_id, userId);
    return task === null ? null : subtask;
  }

  async setSubtaskStatus(
    subtaskId: string,
    update: SubtaskStatusUpdate,
  ): Promise<void> {
    const { error } = await this.client
      .from("task_subtasks")
      .update(update)
      .eq("id", subtaskId);
    if (error !== null) {
      throw dbError("setSubtaskStatus failed", error);
    }
  }

  async insertReview(input: ReviewInsert): Promise<ReviewRow> {
    const { data, error } = await this.client
      .from("task_reviews")
      .insert({
        task_id: input.taskId,
        user_id: input.userId,
        attempt: input.attempt,
        status: input.status,
        checks: [...input.checks],
        feedback: input.feedback,
        revision_requested: input.revisionRequested,
      })
      .select()
      .single();
    if (error !== null) {
      throw dbError("insertReview failed", error);
    }
    return data as ReviewRow;
  }

  async listReviews(taskId: string): Promise<ReviewRow[]> {
    const { data, error } = await this.client
      .from("task_reviews")
      .select("*")
      .eq("task_id", taskId)
      .order("attempt", { ascending: true })
      .order("created_at", { ascending: true });
    if (error !== null) {
      throw dbError("listReviews failed", error);
    }
    return (data ?? []) as ReviewRow[];
  }
}
