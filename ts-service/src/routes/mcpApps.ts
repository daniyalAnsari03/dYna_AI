import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { JsonValue, TaskRepository, ToolCallRow } from "../db/repository.js";
import { summarizeToolInput, summarizeToolResult } from "../engine/toolGuards.js";
import { shownConnectorInput } from "../engine/runTask.js";
import { MCP_CALL, callMcpTool, mcpArguments, mcpPayloadHash, withoutWindowNote, type McpAppView, type McpApprovalPayload } from "../mcp/chatTools.js";
import { toMcpFailure, type McpService } from "../mcp/service.js";
import { settingOf } from "../mcp/tools.js";

/**
 * The windows of the user's own servers (MCP Apps, specs/custom-mcp.md). A
 * window belongs to one saved step of one of the user's own chats: connector,
 * page and result come from that step, never from the request.
 */

export type McpAppsRouteOptions = { deps: () => { service: McpService; repo: TaskRepository } };

const params = z.object({ taskId: z.string().uuid(), callId: z.string().uuid() });
const callBody = z.object({
  tool: z.string().min(1).max(128),
  arguments: z.record(z.string(), z.unknown()).default({}),
  /** The hash of exactly the values the user saw and allowed. */
  approved: z.string().length(64).optional(),
}).strict();
const MAX_ARGUMENT_CHARS = 20_000;

function appOf(call: ToolCallRow | null): McpAppView | null {
  const output = call?.output;
  if (call?.tool_name !== MCP_CALL || typeof output !== "object" || output === null || Array.isArray(output)) return null;
  const app = output.app as unknown as McpAppView | undefined;
  return app !== undefined && typeof app.connection_id === "string" && typeof app.uri === "string" ? app : null;
}

export const mcpAppsRoutes: FastifyPluginAsync<McpAppsRouteOptions> = async (app, options) => {
  /** The window with its connector, or null when the request is answered already. */
  const open = async (request: FastifyRequest, reply: FastifyReply) => {
    const none = (code: number, error: string) => {
      void reply.code(code).send({ error });
      return null;
    };
    if (!request.user) return none(401, "unauthorized");
    const ids = params.safeParse(request.params);
    if (!ids.success) return none(404, "not_found");
    const { service, repo } = options.deps();
    const { taskId, callId } = ids.data;
    const task = await repo.getTask(taskId, request.user.id);
    if (task === null || task.history_deleted_at) return none(404, "not_found");
    if (await app.chatAccess.refuseTask(request, reply, taskId)) return null;
    const call = await repo.getToolCall(taskId, callId);
    const view = appOf(call);
    if (view === null) return none(404, "not_found");
    const row = await service.repo.get(request.user.id, view.connection_id);
    if (row === null || row.status !== "connected") return none(409, "connector_off");
    return { userId: request.user.id, taskId, call: call!, view, row, service, repo };
  };

  app.get("/tasks/:taskId/apps/:callId", async (request, reply) => {
    const found = await open(request, reply);
    if (found === null) return reply;
    const { view, row, service, userId } = found;
    // the server may have taken the window away in the meantime
    if (!row.tools.some((tool) => tool.ui === view.uri)) return reply.code(409).send({ error: "window_gone" });
    try {
      const page = await service.readApp(userId, row.id, view.uri);
      return { ...page, connection: row.name, tool: view.tool, arguments: view.arguments, result: view.result };
    } catch (error) {
      return reply.code(502).send({ error: "window_failed", reason: toMcpFailure(error).message });
    }
  });

  app.post("/tasks/:taskId/apps/:callId/call", async (request, reply) => {
    const found = await open(request, reply);
    if (found === null) return reply;
    const body = callBody.safeParse(request.body);
    if (!body.success || JSON.stringify(body.data.arguments).length > MAX_ARGUMENT_CHARS) return reply.code(400).send({ error: "invalid_request" });
    const { row, service, repo, taskId, userId, call } = found;
    const tool = row.tools.find((entry) => entry.name === body.data.tool);
    // a window reaches only the tools its server made for windows
    if (tool === undefined || tool.app === false) return reply.code(403).send({ error: "tool_not_allowed" });
    const setting = settingOf(tool, row.settings);
    if (setting === "blocked") return reply.code(403).send({ error: "tool_blocked" });
    const args = mcpArguments(body.data.arguments);
    const hash = mcpPayloadHash(row.id, tool.name, args);
    const asks = setting !== "always_allow";
    if (asks && body.data.approved !== hash) {
      return { needs_approval: true, hash, tool: tool.name, title: tool.title, connection: row.name, arguments: args };
    }
    if (asks) {
      const payload = { kind: "mcp", connection_id: row.id, connection_name: row.name, tool: tool.name, title: tool.title, arguments: args } satisfies McpApprovalPayload;
      const approval = await repo.insertApproval({
        task_id: taskId, action: MCP_CALL, payload: payload as unknown as JsonValue, payload_hash: hash, status: "pending", user_id: userId,
        action_type: MCP_CALL, agent_name: "Manager", reason: `Asked for in the window of ${row.name}.`,
      });
      await repo.decideApproval(approval.id, { status: "approved", decided_by: userId, decided_at: new Date().toISOString() });
    }
    const done = await callMcpTool({ service, userId, taskId, repo }, row.id, tool.name, args, { approved: asks });
    const text = withoutWindowNote(done.text);
    if (tool.group === "write") {
      // the next message of the chat knows what was done here
      const input = JSON.parse(shownConnectorInput({ connectionId: row.id, connection: row.name, tool: tool.name }, JSON.stringify(args))) as Record<string, JsonValue>;
      await repo.insertToolCall({
        task_id: taskId, step_id: call.step_id, tool_name: MCP_CALL, input: { ...input, from_app: true }, agent_name: "Manager",
        input_summary: summarizeToolInput(MCP_CALL, JSON.stringify(input)),
      }).then((saved) => repo.updateToolCall(saved.id, {
        status: text.startsWith("Error:") ? "failed" : "ok", result_summary: summarizeToolResult(MCP_CALL, text), output: { kept: text },
      })).catch(() => request.log.warn("The step of a window could not be saved"));
    }
    return { result: done.app ?? { content: [{ type: "text", text }], isError: text.startsWith("Error:") } };
  });
};
