import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { PERMISSION_SETTINGS } from "../connectors/toolSpecs.js";
import type { McpService } from "../mcp/service.js";
import { groupSetting, settingOf } from "../mcp/tools.js";
import { MCP_AUTH_KINDS, toMcpView, type McpConnectionRow } from "../mcp/types.js";

/**
 * API of "Add custom MCP" (specs/custom-mcp.md). The owner is the logged-in
 * user. No response holds the link, the key or the login; not-owned = 404.
 */

export type McpRouteOptions = { deps: () => { service: McpService; origins: readonly string[] } };

const idParams = z.object({ id: z.string().uuid() });
const sign = {
  url: z.string().trim().min(1).max(2000),
  auth: z.enum(MCP_AUTH_KINDS),
  key: z.string().max(4000).optional(),
};
const addBody = z.object({ name: z.string().trim().min(1).max(60), ...sign }).strict();
const reconnectBody = z.object(sign).strict();
const finishBody = z.object({
  state: z.string().min(1).max(200),
  code: z.string().min(1).max(4000).optional(),
  error: z.string().max(200).optional(),
  iss: z.string().max(2000).optional(),
}).strict();
const permissionsBody = z.object({
  tools: z.array(z.object({ tool_name: z.string().min(1).max(128), setting: z.enum(PERMISSION_SETTINGS) }).strict()).min(1).max(100),
}).strict();

export function mcpDetail(row: McpConnectionRow) {
  return {
    connection: toMcpView(row),
    tools: row.tools.map((tool) => ({
      name: tool.name,
      group: tool.group,
      title: tool.title,
      description: tool.description,
      setting: settingOf(tool, row.settings),
    })),
    groups: { read: groupSetting(row.tools, row.settings, "read"), write: groupSetting(row.tools, row.settings, "write") },
  };
}

export const mcpConnectorsRoutes: FastifyPluginAsync<McpRouteOptions> = async (app, options) => {
  /** The return page on the site that asks; only a site of ours. */
  const returnUrl = (request: FastifyRequest): string | null => {
    const { origin } = request.headers;
    const { origins } = options.deps();
    const known = origin === undefined ? origins[0] : origins.find((entry) => entry === origin);
    return known === undefined ? null : `${known.replace(/\/$/u, "")}/connectors/callback`;
  };

  app.get("/mcp-connectors", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const rows = await options.deps().service.repo.list(request.user.id);
    // a login that was never finished is no connector yet
    return rows.filter((row) => row.status !== "pending").map(toMcpView);
  });

  app.post("/mcp-connectors", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const body = addBody.safeParse(request.body);
    const back = returnUrl(request);
    if (!body.success || back === null) return reply.code(400).send({ error: "invalid_request" });
    const { key, ...rest } = body.data;
    return options.deps().service.add(request.user.id, { ...rest, ...(key === undefined ? {} : { key }) }, back);
  });

  app.post("/mcp-connectors/oauth/finish", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const body = finishBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "invalid_request" });
    const { state, code, error, iss } = body.data;
    return options.deps().service.finishLogin(request.user.id, {
      state,
      ...(code === undefined ? {} : { code }),
      ...(error === undefined ? {} : { error }),
      ...(iss === undefined ? {} : { iss }),
    });
  });

  app.get("/mcp-connectors/:id", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const params = idParams.safeParse(request.params);
    const row = params.success ? await options.deps().service.repo.get(request.user.id, params.data.id) : null;
    if (row === null) return reply.code(404).send({ error: "not_found" });
    return mcpDetail(row);
  });

  app.post("/mcp-connectors/:id/refresh", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const params = idParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: "not_found" });
    const { service } = options.deps();
    const result = await service.refresh(request.user.id, params.data.id);
    const row = await service.repo.get(request.user.id, params.data.id);
    if (row === null) return reply.code(404).send({ error: "not_found" });
    return { ok: result.ok, ...(result.ok ? {} : { code: result.code, reason: result.reason }), detail: mcpDetail(row) };
  });

  app.post("/mcp-connectors/:id/disconnect", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const params = idParams.safeParse(request.params);
    const view = params.success ? await options.deps().service.disconnect(request.user.id, params.data.id) : null;
    if (view === null) return reply.code(404).send({ error: "not_found" });
    return view;
  });

  app.post("/mcp-connectors/:id/reconnect", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const params = idParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: "not_found" });
    const body = reconnectBody.safeParse(request.body);
    const back = returnUrl(request);
    if (!body.success || back === null) return reply.code(400).send({ error: "invalid_request" });
    const { key, ...rest } = body.data;
    const result = await options.deps().service.reconnect(request.user.id, params.data.id, { ...rest, ...(key === undefined ? {} : { key }) }, back);
    if (!result.ok && result.code === "not_found") return reply.code(404).send({ error: "not_found" });
    return result;
  });

  app.delete("/mcp-connectors/:id", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const params = idParams.safeParse(request.params);
    const removed = params.success && await options.deps().service.remove(request.user.id, params.data.id);
    if (!removed) return reply.code(404).send({ error: "not_found" });
    return { ok: true };
  });

  app.put("/mcp-connectors/:id/permissions", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const params = idParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: "not_found" });
    const body = permissionsBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "invalid_request" });
    const row = await options.deps().service.setPermissions(request.user.id, params.data.id, body.data.tools);
    if (row === null) return reply.code(404).send({ error: "not_found" });
    return mcpDetail(row);
  });
};
