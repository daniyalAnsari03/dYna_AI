import { AIS, aiChoiceShape, type AiChoice } from "../aiChoice.js";
import { MAX_IMAGES, MAX_IMAGE_BYTES, readUploads, saveUploads } from "../files/uploads.js";
import { chatText } from "../engine/chatMemory.js";
import { mentionsFile, requestedFiles, type RequestedFiles } from "../memory/taskKind.js";
import type { FastifyPluginAsync } from "fastify";
import type { Model } from "@openai/agents";
import type { AgentNotesRepository } from "../memory/agentNotes.js";
import { z } from "zod";
import { CHAT_NAME_USAGE, type ChatNamer } from "../agents/chatName.js";
import type { TeamPlanner } from "../agents/teamPlan.js";
import {
  asApprovalStatus,
  effectiveApprovalStatus,
} from "../db/approvalView.js";
import {
  finishedMs,
  type SubtaskRow,
  type TaskDetail,
  type TaskDetailFile,
  type TaskRepository,
  type TaskStatus,
} from "../db/repository.js";
import type { TaskEvent, TaskEventBus } from "../engine/events.js";
import {
  runTask,
  type ApprovalRunRegistry,
} from "../engine/runTask.js";
import type { EmailSender } from "../email/emailSender.js";
import type { MarketplaceRepository } from "../marketplace/repository.js";
import type { MemoryRetrievalDeps } from "../memory/retrieval.js";
import type { SuggestionDeps } from "../memory/suggestRunner.js";
import type { UsageRecorder } from "../usage/recorder.js";
import type { FileStorage } from "../storage/fileStorage.js";
import type { ConnectorService } from "../connectors/service.js";
import type { McpService } from "../mcp/service.js";
import { settleStaleRun, SharedTaskEventBus, sleep, type SharedRuns } from "../engine/sharedRuns.js";

/**
 * Task routes (E0.3), mirroring the Python /tasks API shapes
 * (backend/app/api/tasks.py): create + run in background, list, detail and
 * the SSE live stream.
 */

/** Messages looked at; chatText keeps as many as fit. */
const MAX_EARLIER_TURNS = 100;
const FILE_KINDS = ["pdf", "xlsx", "md"] as const;

/**
 * "urdu script" answers a question about a PDF without naming it. These are
 * the files one of the last three messages asked for and that were not made
 * since, so a team and its writer know that a file is still expected.
 */
async function filesStillMissing(repo: TaskRepository, userId: string, conversationId: string): Promise<RequestedFiles | undefined> {
  try {
    const recent = (await repo.listConversation(userId, conversationId)).slice(-3);
    const asked = recent.map((task) => requestedFiles(task.goal));
    const made = await Promise.all(recent.map((task) => repo.listFiles(task.id)));
    const missing = (kind: (typeof FILE_KINDS)[number]): boolean => {
      const at = asked.map((files) => files[kind]).lastIndexOf(true);
      return at !== -1 && !made.slice(at).flat().some((file) => file.name.toLowerCase().endsWith(`.${kind}`));
    };
    return { pdf: missing("pdf"), xlsx: missing("xlsx"), md: missing("md") };
  } catch {
    return undefined; // the question itself matters more
  }
}

/** Allowed enabled_tools values, same as the Python engine. */
const ALLOWED_TOOLS = ["Web search", "Files", "Code", "Email"] as const;

const MAX_GOAL_CHARS = 5000;
const MAX_INPUT_SUMMARY = 200;
const MAX_TEXT = 300;
const KEEP_ALIVE_MS = 15_000;

/** base64 of one photo of MAX_IMAGE_BYTES */
const MAX_IMAGE_TEXT = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;
const createBodySchema = z.object({
  goal: z
    .string()
    .trim()
    .min(1)
    .max(MAX_GOAL_CHARS),
  tools: z.array(z.enum(ALLOWED_TOOLS)).default([]),
  timezone: z.string().trim().min(1).optional(),
  parent_task_id: z.string().uuid().optional(),
  /** One of the user's own database connectors for this chat (plan B6). */
  connector_id: z.string().uuid().optional(),
  /** Connections the user switched off in the "+" menu: never auto-attached. */
  disabled_connector_ids: z.array(z.string().uuid()).max(50).default([]),
  /** Photos sent with the message (specs/chat-images.md). */
  images: z.array(z.object({ name: z.string().max(200).optional(), data: z.string().min(1).max(MAX_IMAGE_TEXT) })).max(MAX_IMAGES).default([]),
  /** The AI and how much it thinks, chosen in the input; missing: as set for the app. */
  ...aiChoiceShape,
});

const taskIdParamsSchema = z.object({ id: z.string().min(1) });
const subtaskIdParamsSchema = z.object({
  id: z.string().min(1),
  subtaskId: z.string().min(1),
});

/** Injected dependencies; tests pass the memory repository + test bus. */
export type TasksDeps = {
  repo: TaskRepository;
  bus: TaskEventBus;
  /** Test model (ScriptedModel); overrides modelName when present. */
  model?: Model;
  /** OPENAI_MODEL from the config, used when no test model is injected. */
  modelName?: string;
  /** ENGINE_MAX_TURNS; the engine falls back to its own default. */
  maxTurns?: number;
  /** TAVILY_API_KEY; enables web_search when "Web search" is requested. */
  tavilyApiKey?: string;
  /** Private task-output bucket storage for the file tools (E0.6a). */
  fileStorage?: FileStorage;
  /** Email transport seam for the E0.6b approval-gated tool. */
  emailSender?: EmailSender;
  /** Shared with the approvals route so decisions can resume paused runs. */
  approvalRegistry?: ApprovalRunRegistry;
  /** Approval timeout in ms; tests use a short value. */
  approvalTimeoutMs?: number;
  /** Optional dynamic-team planner; omitted keeps the single-Manager flow. */
  teamPlanner?: TeamPlanner;
  /** Short name for a new chat; omitted keeps the question as its name. */
  chatNamer?: ChatNamer;
  marketplace?: MarketplaceRepository;
  /** MARKETPLACE_ENABLED; false keeps marketplace agents out of planning. */
  marketplaceEnabled?: boolean;
  /** ENABLE_TEAM_ENGINE; false ignores even an injected planner. */
  enableTeamEngine?: boolean;
  /** ENGINE_SUBTASK_TIMEOUT_MS; the engine uses its 120 s default when absent. */
  subtaskTimeoutMs?: number;
  /** Memory retrieval seam; omitted keeps memory off for the run. */
  memory?: MemoryRetrievalDeps;
  /** The own memory of each agent; omitted turns it off. */
  agentNotes?: AgentNotesRepository;
  /** Suggestion store seam; omitted creates no suggestions for the run. */
  suggestions?: SuggestionDeps;
  /** Best-effort usage recorder; omitted records nothing. */
  usageRecorder?: UsageRecorder;
  /** Database connectors (plan B6); omitted turns database tools off. */
  connectors?: ConnectorService;
  /** MCP servers the user added (specs/custom-mcp.md). */
  mcp?: McpService;
  /** Hosts without shared memory (Vercel; specs/vercel-only.md). */
  shared?: SharedRuns;
};

export type TasksRouteOptions = {
  /** Fixed deps (tests) or a factory called on first use (default wiring). */
  deps: TasksDeps | (() => TasksDeps);
};

function resolveDeps(options: TasksRouteOptions): TasksDeps {
  return typeof options.deps === "function" ? options.deps() : options.deps;
}

/** Whitespace-collapsed truncation like the Python _short helper. */
function shortText(text: string, limit = MAX_TEXT): string {
  const value = text
    .split(/\s+/)
    .filter((part) => part.length > 0)
    .join(" ");
  return value.length <= limit ? value : `${value.slice(0, limit)}...`;
}

/** Tool input summary for the snapshot, like the Python _input_summary. */
function inputSummary(value: TaskDetail["tool_calls"][number]["input"]): string {
  if (value === null) {
    return "";
  }
  let text: string;
  if (typeof value === "string") {
    text = value;
  } else {
    try {
      text = JSON.stringify(value);
    } catch {
      text = String(value);
    }
  }
  return shortText(text ?? String(value), MAX_INPUT_SUMMARY);
}

/** Runs beside the answer; a chat without a name shows its first question. */
async function nameChat(
  deps: TasksDeps,
  task: { id: string; userId: string; goal: string },
): Promise<void> {
  if (deps.chatNamer === undefined) return;
  const name = await deps.chatNamer(task.goal, (usage) => {
    void deps.usageRecorder?.recordModel({
      task_id: task.id,
      user_id: task.userId,
      agent_name: CHAT_NAME_USAGE,
      model: deps.modelName ?? "unknown",
      usage,
    });
  });
  if (name !== null) await deps.repo.setTaskTitle(task.id, task.userId, name);
}

/** GET /tasks/:id/result body (frontend TaskResult contract). */
export type TaskResultResponse = {
  task_id: string;
  summary: string;
  status: TaskStatus;
  time_ms: number | null;
  tools_used: number;
  files: TaskDetailFile[];
};

/** Latest produced file per logical name, like the Python _task_files helper. */
function latestFilesByName(files: readonly TaskDetailFile[]): TaskDetailFile[] {
  const latest = new Map<string, TaskDetailFile>();
  for (const file of files) {
    latest.set(file.name, file);
  }
  return [...latest.values()];
}

/** Builds the snapshot event from a task detail, like the Python stream. */
export function buildSnapshotEvent(detail: TaskDetail): TaskEvent {
  const stepAgentById = new Map<string, string>();
  for (const step of detail.steps) {
    stepAgentById.set(step.id, step.agent);
  }

  return {
    name: "snapshot",
    data: {
      task_id: detail.id,
      status: detail.status,
      agents: [...new Set(detail.steps.map((step) => step.agent))],
      steps: detail.steps.map((step) => ({
        agent: step.agent,
        step_index: step.step_index,
        status: step.status,
        message: step.message === null ? "" : shortText(step.message),
      })),
      tools: detail.tool_calls.map((call) => ({
        agent:
          (call.step_id === null
            ? undefined
            : stepAgentById.get(call.step_id)) ?? "",
        tool_name: shortText(call.tool_name, 100),
        status: call.status,
        input: inputSummary(call.input),
      })),
      started_at: detail.started_at,
      finished_at: detail.finished_at,
      elapsed_ms: detail.elapsed_ms,
      texts: detail.steps
        .filter((step) => step.message !== null)
        .map((step) => ({
          agent: step.agent,
          step_index: step.step_index,
          text: shortText(step.message ?? ""),
          done: step.status === "done",
        })),
      approvals: detail.approvals.map((approval) => ({
        id: approval.id,
        action: shortText(approval.action ?? ""),
        status: approval.status ?? "pending",
        decided_at: approval.decided_at,
        effective_status:
          approval.effective_status ??
          (approval.created_at === undefined
            ? (approval.status ?? "pending")
            : effectiveApprovalStatus(
                {
                  status: asApprovalStatus(approval.status),
                  created_at: approval.created_at,
                  payload: approval.payload ?? null,
                },
                detail.status,
              )),
        execution_status: approval.execution_status ?? null,
        execution_error: approval.execution_error ?? null,
        ...(approval.status === "pending"
          ? {
              payload:
                detail.pending_approval !== null &&
                detail.pending_approval.id === approval.id
                  ? detail.pending_approval.payload
                  : null,
            }
          : {}),
      })),
    },
  };
}

/** Looks at the task itself after this many looks without a new event. */
const EMPTY_LOOKS = 10;

/**
 * The live stream of a run that may work in another copy of the service: its
 * saved events in order. Ends with the run, or before the host ends the call
 * (the page then connects again).
 */
async function sendSavedEvents(
  shared: SharedRuns,
  repo: TaskRepository,
  detail: TaskDetail,
  userId: string,
  send: (event: TaskEvent) => void,
  isClosed: () => boolean,
): Promise<void> {
  const until = Date.now() + shared.runLimitMs;
  let task: Pick<TaskDetail, "status" | "error_message"> = detail;
  let last = 0;
  let empty = 0;
  while (!isClosed() && Date.now() < until) {
    const rows = await shared.store.after(detail.id, last).catch(() => []);
    for (const row of rows) {
      last = row.id;
      if (isClosed()) return;
      send(row.event);
    }
    if (rows.length > 0) {
      empty = 0;
    } else {
      // the last event may be missing: removed, or never saved
      if (task.status === "completed" || task.status === "failed") {
        send({
          name: task.status === "completed" ? "task_completed" : "task_failed",
          data: {
            task_id: detail.id,
            ...(task.status === "failed" && task.error_message !== null ? { error: shortText(task.error_message) } : {}),
          },
        });
        return;
      }
      empty += 1;
      if (empty % EMPTY_LOOKS === 0) {
        task = (await repo.getTask(detail.id, userId).catch(() => null)) ?? task;
      }
    }
    await sleep(shared.pollMs);
  }
}

/** The task with its details; a run whose call is over is brought to its end first. */
async function readDetail(deps: TasksDeps, taskId: string, userId: string): Promise<TaskDetail | null> {
  const detail = await deps.repo.getTaskDetail(taskId, userId);
  if (detail === null || deps.shared === undefined) return detail;
  return (await settleStaleRun(deps.repo, deps.shared, detail)) ? deps.repo.getTaskDetail(taskId, userId) : detail;
}

export const tasksRoutes: FastifyPluginAsync<TasksRouteOptions> = async (
  app,
  options,
) => {
  const getDeps = () => resolveDeps(options);

  app.post(
    "/tasks",
    // room for the photos; the host takes about 4.5 MB per call
    { bodyLimit: 5 * 1024 * 1024 },
    async (
      request,
      reply,
    ): Promise<{ id: string } | undefined> => {
      if (!request.user) {
        void reply.code(401).send({ error: "unauthorized" });
        return undefined;
      }
      const parsed = createBodySchema.safeParse(request.body);
      if (!parsed.success) {
        void reply.code(400).send({ error: "invalid_request" });
        return undefined;
      }

      const deps = getDeps();
      const images = readUploads(parsed.data.images);
      if (images === null || (images.length > 0 && deps.fileStorage === undefined)) {
        void reply.code(400).send({ error: "invalid_image" });
        return undefined;
      }
      let connectorId = parsed.data.connector_id;
      if (connectorId === undefined && deps.connectors !== undefined) {
        // A normal chat also reaches the user's connected database: the newest
        // working connection is used when the page did not name one. A
        // connection the user switched off stays saved but is not used.
        const disabled = new Set(parsed.data.disabled_connector_ids);
        try {
          const own = await deps.connectors.repo.listConnections(request.user.id);
          connectorId = own.find(
            (row) => row.status === "connected" && !disabled.has(row.id),
          )?.id;
        } catch {
          connectorId = undefined;
        }
      }
      if (connectorId !== undefined && parsed.data.connector_id !== undefined) {
        // The connector must be the user's own; never another company's.
        const owned =
          deps.connectors === undefined
            ? null
            : await deps.connectors.repo.getConnection(request.user.id, connectorId);
        if (owned === null) {
          void reply.code(404).send({ error: "connector_not_found" });
          return undefined;
        }
      }
      // every own MCP server that is connected and not switched off is used
      let mcpIds: string[] = [];
      let mcpOff: string[] = [];
      if (deps.mcp !== undefined) {
        try {
          const off = new Set(parsed.data.disabled_connector_ids);
          const servers = (await deps.mcp.repo.list(request.user.id)).filter((row) => row.status === "connected");
          mcpIds = servers.filter((row) => !off.has(row.id)).map((row) => row.id);
          mcpOff = servers.filter((row) => off.has(row.id)).map((row) => row.name);
        } catch {
          mcpIds = [];
        }
      }
      let conversationId: string | undefined;
      let conversationContext: string | undefined;
      let pendingFiles: RequestedFiles | undefined;
      let earlierGoals: string[] = [];
      let fileChat = false;
      let earlierTaskIds: string[] = [];
      let chatGoals: string[] = [];
      let lastAnswer: string | undefined;
      if (parsed.data.parent_task_id) {
        const parent = await deps.repo.getTask(parsed.data.parent_task_id, request.user.id);
        if (!parent || parent.history_deleted_at) {
          void reply.code(404).send({error:"not_found"});
          return undefined;
        }
        if (await app.chatAccess.refuse(request, reply, parent.conversation_id)) return undefined;
        conversationId = parent.conversation_id;
        if (!conversationId) {
          void reply.code(503).send({error:"chat_migration_required"});
          return undefined;
        }
        const turns = (await deps.repo.listConversation(request.user.id, conversationId)).slice(-MAX_EARLIER_TURNS);
        conversationContext = chatText(turns);
        earlierTaskIds = turns.map(({ id }) => id);
        chatGoals = turns.map(({ goal }) => goal);
        earlierGoals = chatGoals.slice(-4);
        lastAnswer = turns.at(-1)?.summary ?? undefined;
        fileChat = turns.slice(-6).some(({ goal }) => mentionsFile(goal));
        if (fileChat) pendingFiles = await filesStillMissing(deps.repo, request.user.id, conversationId);
      }
      // require_approval is ALWAYS true (owner decision): the client value
      // is ignored, like the Python backend.
      const task = await deps.repo.createTask({
        ...(conversationId ? {conversation_id: conversationId} : {}),
        goal: parsed.data.goal,
        enabled_tools: parsed.data.tools,
        require_approval: true,
        user_id: request.user.id,
      });

      if (images.length > 0) {
        try {
          await saveUploads(deps.repo, deps.fileStorage!, request.user.id, task.id, images);
        } catch (error) {
          app.log.error({ err: error instanceof Error ? error.message : String(error) }, "photos were not saved");
          await deps.repo.setTaskStatus(task.id, "failed", { error_message: "The images could not be saved. Please send them again.", finished_at: new Date().toISOString() });
          return { id: task.id };
        }
      }

      // Every agent of this answer follows the choice; the name of the chat is always made by the usual AI.
      const choice: AiChoice = { ai: parsed.data.ai, thinking: parsed.data.thinking };
      const planner = deps.teamPlanner;
      // Background run: not awaited; errors are caught inside runTask and
      // this extra guard only covers wiring bugs (logged, never surfaced).
      const work = runTask(
        {
          taskId: task.id,
          conversationContext,
          pendingFiles,
          earlierGoals,
          chatGoals,
          lastAnswer,
          conversationId: task.conversation_id ?? conversationId,
          fileChat,
          earlierTaskIds,
          userId: request.user.id,
          goal: parsed.data.goal,
          enabledTools: parsed.data.tools,
          webSearchEnabled: parsed.data.tools.includes("Web search"),
          timezone: parsed.data.timezone,
          ...(connectorId === undefined ? {} : { connectorId }),
          mcpIds,
          mcpOff,
        },
        {
          repo: deps.repo,
          bus: deps.bus,
          model: deps.model,
          modelName: choice.ai === undefined ? deps.modelName : AIS[choice.ai],
          ...(choice.thinking === undefined ? {} : { thinking: choice.thinking }),
          maxTurns: deps.maxTurns,
          tavilyApiKey: deps.tavilyApiKey,
          fileStorage: deps.fileStorage,
          emailSender: deps.emailSender,
          approvalRegistry: deps.approvalRegistry,
          approvalTimeoutMs: deps.approvalTimeoutMs,
          teamPlanner: planner === undefined ? undefined : (input) => planner({ ...input, choice }),
          marketplace: deps.marketplace,
          marketplaceEnabled: deps.marketplaceEnabled,
          enableTeamEngine: deps.enableTeamEngine,
          subtaskTimeoutMs: deps.subtaskTimeoutMs,
          memory: deps.memory,
          agentNotes: deps.agentNotes,
          lockedChats: (userId) => app.chatAccess.chats.listLocks(userId),
          suggestions: deps.suggestions,
          usageRecorder: deps.usageRecorder,
          managerFirst: true,
          ...(deps.connectors === undefined ? {} : { connectors: deps.connectors }),
          ...(deps.mcp === undefined ? {} : { mcp: deps.mcp }),
          ...(deps.shared === undefined ? {} : { shared: deps.shared }),
        },
      ).catch((error: unknown) => {
        app.log.error(
          { err: error instanceof Error ? error.message : String(error) },
          "runTask crashed outside of its own error handling",
        );
      });
      deps.shared?.keepAlive(deps.bus instanceof SharedTaskEventBus ? work.then(() => (deps.bus as SharedTaskEventBus).drain(task.id)) : work);

      // only the first question names a chat
      if (conversationId === undefined) {
        const naming = nameChat(deps, { id: task.id, userId: request.user.id, goal: parsed.data.goal }).catch(
          (error: unknown) => {
            app.log.warn(
              { err: error instanceof Error ? error.message : String(error) },
              "chat name was not saved",
            );
          },
        );
        deps.shared?.keepAlive(naming);
      }

      return { id: task.id };
    },
  );

  app.get(
    "/tasks",
    async (
      request,
      reply,
    ): Promise<
      Array<{
        id: string;
        goal: string;
        status: string;
        created_at: string;
        agent_count: number;
      }>
      | undefined
    > => {
      if (!request.user) {
        void reply.code(401).send({ error: "unauthorized" });
        return undefined;
      }
      // locked chats have their own list (GET /locks/chats), also while open
      const [rows, locks] = await Promise.all([
        getDeps().repo.listTasks(request.user.id),
        app.chatAccess.chats.listLocks(request.user.id),
      ]);
      if (locks.length === 0) return rows;
      const locked = new Set(locks);
      return rows.filter((row) => row.conversation_id === undefined || !locked.has(row.conversation_id));
    },
  );

  app.post("/tasks/history/delete", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const parsed = z.object({
      conversation_ids: z.array(z.string().uuid()).min(1),
      confirmed: z.literal(true),
    }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    const ids = parsed.data.conversation_ids;
    const closed = await app.chatAccess.closedChats(request);
    if (ids.some((id) => closed.has(id))) return reply.code(423).send({ error: "chat_locked" });
    // the public link ends first, so it can never outlive the chat
    await app.chatAccess.chats.deleteShares(request.user.id, ids);
    await getDeps().repo.hideConversations(request.user.id, ids);
    await app.chatAccess.chats.deleteLocks(request.user.id, ids);
    return { ok: true };
  });

  app.get(
    "/tasks/:id",
    async (request, reply): Promise<TaskDetail | undefined> => {
      if (!request.user) {
        void reply.code(401).send({ error: "unauthorized" });
        return undefined;
      }
      const params = taskIdParamsSchema.safeParse(request.params);
      if (!params.success) {
        void reply.code(404).send({ error: "not_found" });
        return undefined;
      }
      // Not found or not this user's task -> 404 (never 403).
      const { shared } = getDeps();
      const detail = await readDetail(getDeps(), params.data.id, request.user.id);
      if (detail === null || detail.history_deleted_at) {
        void reply.code(404).send({ error: "not_found" });
        return undefined;
      }
      if (await app.chatAccess.refuse(request, reply, detail.conversation_id)) return undefined;
      const saved = await shared?.store.latest(params.data.id, "memory_used").catch(() => null);
      const events = shared === undefined ? getDeps().bus.replay(params.data.id) : saved ? [saved] : [];
      for (let index = events.length - 1; index >= 0; index -= 1) {
        const event = events[index];
        if (event.name === "memory_used") {
          return {
            ...detail,
            memory_used: {
              count: event.data.count,
              categories: [...event.data.categories],
            },
          };
        }
      }
      return detail;
    },
  );

  app.get(
    "/tasks/:id/subtasks",
    async (request, reply): Promise<SubtaskRow[] | undefined> => {
      if (!request.user) {
        void reply.code(401).send({ error: "unauthorized" });
        return undefined;
      }
      const params = taskIdParamsSchema.safeParse(request.params);
      if (!params.success) {
        void reply.code(404).send({ error: "not_found" });
        return undefined;
      }
      const deps = getDeps();
      // Ownership is checked through the task row; never 403.
      const task = await deps.repo.getTask(params.data.id, request.user.id);
      if (task === null) {
        void reply.code(404).send({ error: "not_found" });
        return undefined;
      }
      if (await app.chatAccess.refuse(request, reply, task.conversation_id)) return undefined;
      return deps.repo.listSubtasks(task.id);
    },
  );

  app.get(
    "/tasks/:id/subtasks/:subtaskId",
    async (request, reply): Promise<SubtaskRow | undefined> => {
      if (!request.user) {
        void reply.code(401).send({ error: "unauthorized" });
        return undefined;
      }
      const params = subtaskIdParamsSchema.safeParse(request.params);
      if (!params.success) {
        void reply.code(404).send({ error: "not_found" });
        return undefined;
      }
      // Ownership is checked through the task row; never 403.
      const subtask = await getDeps().repo.getSubtaskForUser(
        params.data.subtaskId,
        request.user.id,
      );
      if (subtask === null || subtask.task_id !== params.data.id) {
        void reply.code(404).send({ error: "not_found" });
        return undefined;
      }
      if (await app.chatAccess.refuseTask(request, reply, subtask.task_id)) return undefined;
      return subtask;
    },
  );

  app.get(
    "/tasks/:id/result",
    async (request, reply): Promise<TaskResultResponse | undefined> => {
      if (!request.user) {
        void reply.code(401).send({ error: "unauthorized" });
        return undefined;
      }
      const params = taskIdParamsSchema.safeParse(request.params);
      if (!params.success) {
        void reply.code(404).send({ error: "not_found" });
        return undefined;
      }
      // Not found or not this user's task -> 404 (never 403).
      const detail = await getDeps().repo.getTaskDetail(
        params.data.id,
        request.user.id,
      );
      if (detail === null) {
        void reply.code(404).send({ error: "not_found" });
        return undefined;
      }
      if (await app.chatAccess.refuse(request, reply, detail.conversation_id)) return undefined;
      return {
        task_id: detail.id,
        summary: detail.summary ?? "",
        status: detail.status,
        time_ms: finishedMs(detail.started_at, detail.finished_at),
        tools_used: detail.tool_calls.length,
        files: latestFilesByName(detail.files),
      };
    },
  );

  app.get("/tasks/:id/stream", async (request, reply) => {
    if (!request.user) {
      void reply.code(401).send({ error: "unauthorized" });
      return;
    }
    const params = taskIdParamsSchema.safeParse(request.params);
    if (!params.success) {
      void reply.code(404).send({ error: "not_found" });
      return;
    }
    const deps = getDeps();
    const detail = await readDetail(deps, params.data.id, request.user.id);
    // 404 before any event is sent: not found or not this user's task.
    if (detail === null) {
      void reply.code(404).send({ error: "not_found" });
      return;
    }

    if (await app.chatAccess.refuse(request, reply, detail.conversation_id)) return;

    // Keep the CORS headers @fastify/cors put on the reply: a hijacked raw
    // response would otherwise lose them.
    const corsOrigin = reply.getHeader("access-control-allow-origin");
    const corsHeaders: Record<string, string> =
      typeof corsOrigin === "string"
        ? { "access-control-allow-origin": corsOrigin }
        : {};

    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      connection: "keep-alive",
      ...corsHeaders,
    });

    let finished = false;
    const finish = (): void => {
      if (finished) {
        return;
      }
      finished = true;
      unsubscribe();
      clearInterval(keepAlive);
      raw.end();
    };

    const write = (event: TaskEvent): void => {
      raw.write(`event: ${event.name}\ndata: ${JSON.stringify(event.data)}\n\n`);
    };

    const writeUntilTerminal = (event: TaskEvent): void => {
      write(event);
      if (event.name === "task_completed" || event.name === "task_failed") {
        finish();
      }
    };

    // Subscribe first (synchronously) so nothing can slip between the
    // replay buffer read and the live subscription; no event can be
    // published in between on the single-threaded runtime.
    const { shared } = deps;
    const unsubscribe = shared !== undefined ? () => undefined : deps.bus.subscribe(
      params.data.id,
      (event) => {
        if (finished) {
          return;
        }
        writeUntilTerminal(event);
      },
    );

    const keepAlive = setInterval(() => {
      raw.write(": keep-alive\n\n");
      // locked in another window, or the PIN time is over: the stream ends
      void app.chatAccess
        .closedChats(request)
        .then((closed) => {
          if (detail.conversation_id !== undefined && closed.has(detail.conversation_id)) finish();
        })
        .catch(() => undefined);
    }, KEEP_ALIVE_MS);
    keepAlive.unref();

    write(buildSnapshotEvent(detail));
    if (shared !== undefined) {
      raw.on("close", finish);
      await sendSavedEvents(shared, deps.repo, detail, request.user.id, writeUntilTerminal, () => finished);
      finish();
      return;
    }
    for (const event of deps.bus.replay(params.data.id)) {
      if (finished) {
        break;
      }
      writeUntilTerminal(event);
    }

    // The task finished before anyone subscribed: the replay buffer is
    // dropped a few minutes after a terminal event, so synthesize one.
    if (!finished && (detail.status === "completed" || detail.status === "failed")) {
      writeUntilTerminal({
        name: detail.status === "completed" ? "task_completed" : "task_failed",
        data: {
          task_id: detail.id,
          ...(detail.status === "failed" && detail.error_message !== null
            ? { error: shortText(detail.error_message) }
            : {}),
        },
      });
    }

    raw.on("close", () => {
      finish();
    });
  });
};
