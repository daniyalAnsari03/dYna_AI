import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { ApprovalRow, JsonValue, TaskRepository } from "../db/repository.js";
import type { TaskEventBus } from "../engine/events.js";
import type { ApprovalRunRegistry } from "../engine/runTask.js";
import {
  executeDbTool,
  isDbApprovalPayload,
  parseStoredInput,
  recordRejectedDbAction,
  visibleTables,
  type DbApprovalPayload,
} from "../connectors/dbTools.js";
import type { ConnectorService } from "../connectors/service.js";
import { executeMcpTool, isMcpApprovalPayload, withoutWindowNote } from "../mcp/chatTools.js";
import type { McpService } from "../mcp/service.js";
import type { EmailSender } from "../email/emailSender.js";
import { runTakesDecision, type SharedRuns } from "../engine/sharedRuns.js";
import type { FileStorage } from "../storage/fileStorage.js";
import { SEND_EMAIL_TOOL_NAME, sendStoredEmail } from "../tools/sendEmail.js";
import { effectiveSettings } from "../connectors/toolSpecs.js";

/**
 * Approval decisions and the Approval Center read API.
 *
 * Ownership failures are 404 (never 403). A decision is applied atomically by
 * the paused run; if the run is gone (server restart) the approval is expired
 * and the task fails instead of sending anything. Read-time expiry is computed
 * from stored data and persisted only with a conditional pending update.
 */

const decisionBodySchema = z.object({
  decision: z.enum(["approve", "reject", "request_changes"]),
  comment: z.string().trim().max(500).optional(),
});

const approvalParamsSchema = z.object({ id: z.string().min(1) });

const listQuerySchema = z.object({
  status: z
    .enum(["pending", "approved", "rejected", "changes_requested", "expired"])
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type ApprovalsDeps = {
  repo: TaskRepository;
  bus: TaskEventBus;
  registry: ApprovalRunRegistry;
  /** Database connectors: approved actions survive a restart (plan B9.5b). */
  connectors?: ConnectorService;
  /** MCP servers of the user: an approved call survives a restart as well. */
  mcp?: McpService;
  /** Hosts without shared memory (Vercel): decisions go through the database. */
  shared?: SharedRuns;
  /** Used with `shared`: an approved email whose run is gone is still sent. */
  emailSender?: EmailSender;
  fileStorage?: FileStorage;
  /** Used with `shared`: resolves when the published events are saved. */
  drain?: (taskId: string) => Promise<void>;
};

/**
 * Plan B9.5b: a database approval is complete in the database (connection,
 * tool, validated input, payload hash). When its run is gone (restart, other
 * server instance) an approved action still runs from the stored row, after
 * the same checks: the user's own connection, the tool not Blocked now, the
 * input valid against today's tables, and the approved row claimed once.
 */
async function executeStoredDbAction(
  service: ConnectorService,
  repo: TaskRepository,
  userId: string,
  taskId: string,
  payload: DbApprovalPayload,
): Promise<string> {
  const connection = await service.repo.getConnection(userId, payload.connection_id);
  if (connection === null) return "Error: the connector no longer exists. Nothing was done.";
  const [tables, permissions] = await Promise.all([
    service.repo.listTables(userId, connection.id),
    service.repo.listPermissions(userId, connection.id),
  ]);
  const settings = effectiveSettings(permissions);
  if (settings[payload.tool] === "blocked") {
    return `Error: ${payload.tool} is blocked now. Nothing was done.`;
  }
  const visible = visibleTables(tables);
  const input = parseStoredInput(visible, payload.tool, payload.input);
  if (input === null) {
    return "Error: the table or columns changed since the approval. Nothing was done.";
  }
  return executeDbTool(
    {
      service,
      orgId: userId,
      userId,
      connection,
      tables: visible,
      settings,
      timeZone: "UTC",
      taskId,
      repo,
    },
    payload.tool,
    input,
    { approvalRequired: true },
  );
}

export type ApprovalsRouteOptions = {
  deps: ApprovalsDeps | (() => ApprovalsDeps);
};

/** Carries out (or drops) a decided action whose run is gone; the text for the chat. */
async function actWithoutRun(
  deps: ApprovalsDeps,
  userId: string,
  approval: ApprovalRow,
  approved: boolean,
): Promise<string> {
  const { payload, task_id: taskId } = approval;
  if (deps.mcp !== undefined && isMcpApprovalPayload(payload)) {
    if (!approved) return `You did not allow it, so nothing was changed in ${payload.connection_name}.`;
    const result = withoutWindowNote(await executeMcpTool({ service: deps.mcp, userId, taskId, repo: deps.repo }, payload.connection_id, payload.tool, payload.arguments, { approved: true }));
    return result.startsWith("Error:")
      ? `The approved action in ${payload.connection_name} could not run: ${result.slice(7).trim()}`
      // the first line is for the agents only
      : `Done after your approval. Answer of ${payload.connection_name}:\n\n${result.slice(result.indexOf("\n") + 1).slice(0, 4_000)}`;
  }
  if (deps.connectors !== undefined && isDbApprovalPayload(payload)) {
    if (!approved) {
      await recordRejectedDbAction(deps.connectors, userId, taskId, payload);
      return "You rejected the database action, so nothing was changed.";
    }
    const result = await executeStoredDbAction(deps.connectors, deps.repo, userId, taskId, payload);
    return result.startsWith("Error:")
      ? `The approved database action could not run: ${result.slice(7).trim()}`
      : `Done after your approval: ${result}`;
  }
  if (!approved) return "You did not approve the email, so it was not sent.";
  const result = await sendStoredEmail(
    { userId, taskId, repo: deps.repo, storage: deps.fileStorage, sender: deps.emailSender },
    approval,
  );
  return result.startsWith("Error:")
    ? `The approved email was not sent: ${result.slice(7).trim()}`
    : `Done after your approval: ${result}`;
}

function withExpiredReason(payload: JsonValue | null): JsonValue {
  if (payload !== null && typeof payload === "object" && !Array.isArray(payload)) {
    return { ...payload, reason: "run_unavailable" };
  }
  return { reason: "run_unavailable" };
}

async function failRun(
  repo: TaskRepository,
  bus: TaskEventBus,
  taskId: string,
  decidedAt: string,
  message: string,
): Promise<void> {
  try {
    await repo.setTaskError(taskId, message);
    await repo.setTaskStatus(taskId, "failed", { finished_at: decidedAt });
    bus.publish(taskId, {
      name: "task_failed",
      data: { task_id: taskId, error: message },
    });
  } catch {
    // The persisted decision is the security-critical part.
  }
}

export const approvalsRoutes: FastifyPluginAsync<ApprovalsRouteOptions> = async (
  app,
  options,
) => {
  const getDeps = (): ApprovalsDeps =>
    typeof options.deps === "function" ? options.deps() : options.deps;

  app.get("/approvals", async (request, reply) => {
    if (!request.user) {
      void reply.code(401).send({ error: "unauthorized" });
      return;
    }
    const query = listQuerySchema.safeParse(request.query);
    if (!query.success) {
      void reply.code(400).send({ error: "invalid_request" });
      return;
    }
    const rows = await getDeps().repo.listApprovals(request.user.id, {
      ...(query.data.status === undefined ? {} : { status: query.data.status }),
      limit: query.data.limit,
    });
    const isClosed = await app.chatAccess.isClosedTask(request);
    return rows.filter((row) => !isClosed(row.task_id));
  });

  app.get("/approvals/:id", async (request, reply) => {
    if (!request.user) {
      void reply.code(401).send({ error: "unauthorized" });
      return;
    }
    const params = approvalParamsSchema.safeParse(request.params);
    if (!params.success) {
      void reply.code(400).send({ error: "invalid_request" });
      return;
    }
    const detail = await getDeps().repo.getApprovalDetail(
      request.user.id,
      params.data.id,
    );
    if (detail === null) {
      void reply.code(404).send({ error: "not_found" });
      return;
    }
    if (await app.chatAccess.refuseTask(request, reply, detail.task_id)) return;
    return detail;
  });

  app.post("/approvals/:id", async (request, reply) => {
    if (!request.user) {
      void reply.code(401).send({ error: "unauthorized" });
      return;
    }
    const params = approvalParamsSchema.safeParse(request.params);
    const body = decisionBodySchema.safeParse(request.body);
    if (!params.success || !body.success) {
      void reply.code(400).send({ error: "invalid_request" });
      return;
    }

    const deps = getDeps();
    const approval = await deps.repo.getApproval(
      params.data.id,
      request.user.id,
    );
    const detail = await deps.repo.getApprovalDetail(
      request.user.id,
      params.data.id,
    );
    if (approval === null || detail === null) {
      void reply.code(404).send({ error: "not_found" });
      return;
    }
    if (await app.chatAccess.refuseTask(request, reply, approval.task_id)) return;
    if (detail.status === "expired") {
      void reply.code(409).send({
        error: "approval_expired",
        message: "This approval is no longer active.",
      });
      return;
    }
    if (detail.status !== "pending") {
      void reply.code(409).send({ error: "approval_not_pending" });
      return;
    }

    const decision = body.data.decision;
    const comment = body.data.comment;
    const commentPresent = comment !== undefined && comment.length > 0;
    const isDatabase = deps.connectors !== undefined && isDbApprovalPayload(approval.payload);
    const isMcp = deps.mcp !== undefined && isMcpApprovalPayload(approval.payload);
    if (deps.shared !== undefined && (isDatabase || isMcp || approval.action === SEND_EMAIL_TOOL_NAME)) {
      const status = decision === "approve" ? "approved" : decision === "request_changes" ? "changes_requested" : "rejected";
      const task = await deps.repo.getTask(approval.task_id, request.user.id);
      const saved = task !== null && await deps.repo.decideApproval(approval.id, {
        status,
        decided_by: request.user.id,
        decided_at: new Date().toISOString(),
        ...(commentPresent ? { comment } : {}),
      });
      if (!saved) {
        void reply.code(409).send({ error: "approval_not_pending" });
        return;
      }
      const answer = { approval_id: approval.id, decision: status };
      if (await runTakesDecision(deps.shared, task, approval.id)) return answer;

      // The run ended while it waited: the approved action runs from its row.
      deps.bus.publish(approval.task_id, {
        name: "approval_decided",
        data: { approval_id: approval.id, decision: status === "changes_requested" ? "request_changes" : status },
      });
      const message = await actWithoutRun(deps, request.user.id, approval, status === "approved");
      await deps.repo.setTaskSummary(approval.task_id, message);
      await deps.repo.setTaskStatus(approval.task_id, "completed", { finished_at: new Date().toISOString() });
      deps.bus.publish(approval.task_id, { name: "task_completed", data: { task_id: approval.task_id } });
      await deps.drain?.(approval.task_id);
      return { ...answer, message };
    }

    const handled = await deps.registry.decide(
      approval.task_id,
      approval.id,
      decision,
      request.user.id,
      comment,
    );
    if (handled) {
      return {
        approval_id: approval.id,
        decision:
          decision === "approve"
            ? "approved"
            : decision === "request_changes"
              ? "changes_requested"
              : "rejected",
      };
    }

    const decidedAt = new Date().toISOString();
    if (isDatabase || isMcp) {
      const approved = decision === "approve";
      const updated = await deps.repo.decideApproval(approval.id, {
        status: approved ? "approved" : decision === "request_changes" ? "changes_requested" : "rejected",
        decided_by: request.user.id,
        decided_at: decidedAt,
        ...(commentPresent ? { comment } : {}),
      });
      if (!updated) {
        void reply.code(409).send({ error: "approval_not_pending" });
        return;
      }
      deps.bus.publish(approval.task_id, {
        name: "approval_decided",
        data: {
          approval_id: approval.id,
          decision: approved ? "approved" : decision === "request_changes" ? "request_changes" : "rejected",
        },
      });
      const summary = await actWithoutRun(deps, request.user.id, approval, approved);
      try {
        await deps.repo.setTaskSummary(approval.task_id, summary);
        await deps.repo.setTaskStatus(approval.task_id, "completed", { finished_at: new Date().toISOString() });
        deps.bus.publish(approval.task_id, { name: "task_completed", data: { task_id: approval.task_id } });
      } catch {
        // The decision and history are the important parts.
      }
      return {
        approval_id: approval.id,
        decision: approved ? "approved" : decision === "request_changes" ? "changes_requested" : "rejected",
        message: summary,
      };
    }

    // No live paused run (for example after a restart): never resume or send.
    const requestChanges = decision === "request_changes";
    const updated = await deps.repo.decideApproval(approval.id, {
      status: requestChanges ? "changes_requested" : "expired",
      decided_by: requestChanges ? request.user.id : null,
      decided_at: decidedAt,
      payload: requestChanges ? undefined : withExpiredReason(approval.payload),
      ...(commentPresent ? { comment } : {}),
    });
    if (!updated) {
      void reply.code(409).send({ error: "approval_not_pending" });
      return;
    }

    deps.bus.publish(approval.task_id, {
      name: "approval_decided",
      data: {
        approval_id: approval.id,
        decision: requestChanges ? "request_changes" : "rejected",
        ...(commentPresent ? { comment_present: true } : {}),
      },
    });
    const message =
      "The run for this approval is no longer available; the email was not sent.";
    await failRun(deps.repo, deps.bus, approval.task_id, decidedAt, message);

    void reply.code(409).send({ error: "run_unavailable" });
    return;
  });
};
