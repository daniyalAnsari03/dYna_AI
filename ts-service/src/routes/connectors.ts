import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { PROVIDERS } from "../connectors/connectionString.js";
import { buildDbSchemas, visibleTables } from "../connectors/dbTools.js";
import type { PermissionSetting, TableRow } from "../connectors/repository.js";
import { toConnectionView, type ConnectorService } from "../connectors/service.js";
import type { VisibleTable } from "../connectors/sqlBuilder.js";
import {
  DB_TOOL_DESCRIPTIONS,
  DB_TOOL_NAMES,
  DB_TOOL_TITLES,
  PERMISSION_SETTINGS,
  effectiveSettings,
  groupLabel,
  toolGroup,
  type DbToolName,
} from "../connectors/toolSpecs.js";

/**
 * Connector API (plan B9.1 to B9.8). The org is the logged-in user (from the
 * token). No response ever contains the connection string or its cipher
 * text; not-owned ids are 404, never 403.
 */

export type ConnectorsRouteOptions = {
  deps: { service: ConnectorService } | (() => { service: ConnectorService });
};

const idParams = z.object({ id: z.string().uuid() });
const tableParams = z.object({ id: z.string().uuid(), tableId: z.string().uuid() });

const testBody = z
  .object({
    name: z.string().trim().min(1).max(60),
    provider: z.enum(PROVIDERS).optional(),
    connection_string: z.string().min(1).max(2000),
  })
  .strict();

const reconnectBody = z.object({ connection_string: z.string().min(1).max(2000) }).strict();

const tableBody = z
  .object({
    hidden: z.boolean().optional(),
    user_note: z.string().trim().max(200).nullable().optional(),
  })
  .strict()
  .refine((value) => value.hidden !== undefined || value.user_note !== undefined, {
    message: "nothing to change",
  });

const permissionsBody = z
  .object({
    tools: z
      .array(
        z
          .object({
            tool_name: z.enum(DB_TOOL_NAMES),
            setting: z.enum(PERMISSION_SETTINGS),
          })
          .strict(),
      )
      .min(1)
      .max(DB_TOOL_NAMES.length),
  })
  .strict();

const historyQuery = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) });

/** Placeholder table so a tool's schema can be shown before any table exists. */
const EXAMPLE_TABLE: VisibleTable = {
  display: "table_name",
  schema: "public",
  name: "table_name",
  columns: [
    { name: "id", type: "integer", nullable: false, is_primary_key: true },
    { name: "column_name", type: "text", nullable: true, is_primary_key: false },
  ],
  primaryKey: "id",
  note: null,
};

type ToolInputView = { name: string; type: string; description: string };

function jsonType(schema: Record<string, unknown>): string {
  if (typeof schema.type === "string") return schema.type;
  if (Array.isArray(schema.anyOf)) {
    const types = (schema.anyOf as Record<string, unknown>[])
      .map((entry) => jsonType(entry))
      .filter((entry) => entry !== "null");
    return [...new Set(types)].join(" or ") || "null";
  }
  return "value";
}

export function toolViews(tables: readonly TableRow[], settings: Record<DbToolName, PermissionSetting>) {
  const visible = visibleTables(tables);
  const real = buildDbSchemas(visible);
  const example = buildDbSchemas([EXAMPLE_TABLE]);
  return DB_TOOL_NAMES.map((name) => {
    const schema = real[name] ?? example[name]!;
    const json = z.toJSONSchema(schema) as Record<string, unknown>;
    const properties = (json.properties ?? {}) as Record<string, Record<string, unknown>>;
    const inputs: ToolInputView[] = Object.entries(properties).map(([key, value]) => ({
      name: key,
      type: jsonType(value),
      description: typeof value.description === "string" ? value.description : "",
    }));
    return {
      name,
      group: toolGroup(name),
      title: DB_TOOL_TITLES[name].title,
      summary: DB_TOOL_TITLES[name].summary,
      description: DB_TOOL_DESCRIPTIONS[name],
      setting: settings[name],
      available: real[name] !== undefined,
      inputs,
      schema: json,
    };
  });
}

function tableView(row: TableRow) {
  return {
    id: row.id,
    schema_name: row.schema_name,
    table_name: row.table_name,
    column_count: row.columns.length,
    primary_key_column: row.primary_key_column,
    hidden: row.hidden,
    user_note: row.user_note,
    missing: row.missing,
    refreshed_at: row.refreshed_at,
  };
}

export const connectorsRoutes: FastifyPluginAsync<ConnectorsRouteOptions> = async (app, options) => {
  const service = (): ConnectorService =>
    (typeof options.deps === "function" ? options.deps() : options.deps).service;

  const detail = async (orgId: string, id: string) => {
    const svc = service();
    const row = await svc.repo.getConnection(orgId, id);
    if (row === null) return null;
    const [tables, permissions] = await Promise.all([
      svc.repo.listTables(orgId, id),
      svc.repo.listPermissions(orgId, id),
    ]);
    const settings = effectiveSettings(permissions);
    return {
      connection: toConnectionView(row),
      tables: tables.map(tableView),
      tools: toolViews(tables, settings),
      groups: { read: groupLabel(settings, "read"), write: groupLabel(settings, "write") },
    };
  };

  app.get("/connectors", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const svc = service();
    const rows = await svc.repo.listConnections(request.user.id);
    return rows.map(toConnectionView);
  });

  app.post("/connectors/test", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const body = testBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "invalid_request" });
    const result = await service().testAndCreate(request.user.id, request.user.id, {
      name: body.data.name,
      ...(body.data.provider === undefined ? {} : { provider: body.data.provider }),
      connectionString: body.data.connection_string,
    });
    // A failed test is a normal answer (200) with a plain reason.
    return result;
  });

  app.get("/connectors/:id", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const params = idParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: "not_found" });
    const body = await detail(request.user.id, params.data.id);
    if (body === null) return reply.code(404).send({ error: "not_found" });
    return body;
  });

  app.post("/connectors/:id/refresh", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const params = idParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: "not_found" });
    const result = await service().refresh(request.user.id, params.data.id);
    if (!result.ok && result.code === "not_found") return reply.code(404).send({ error: "not_found" });
    const body = await detail(request.user.id, params.data.id);
    return { ok: result.ok, ...(result.ok ? {} : { code: result.code, reason: result.reason }), detail: body };
  });

  app.post("/connectors/:id/disconnect", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const params = idParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: "not_found" });
    const view = await service().disconnect(request.user.id, params.data.id);
    if (view === null) return reply.code(404).send({ error: "not_found" });
    return view;
  });

  app.post("/connectors/:id/reconnect", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const params = idParams.safeParse(request.params);
    const body = reconnectBody.safeParse(request.body);
    if (!params.success) return reply.code(404).send({ error: "not_found" });
    if (!body.success) return reply.code(400).send({ error: "invalid_request" });
    const result = await service().reconnect(request.user.id, params.data.id, body.data.connection_string);
    if (!result.ok && result.code === "not_found") return reply.code(404).send({ error: "not_found" });
    return result;
  });

  app.delete("/connectors/:id", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const params = idParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: "not_found" });
    const removed = await service().remove(request.user.id, params.data.id);
    if (!removed) return reply.code(404).send({ error: "not_found" });
    return { ok: true };
  });

  app.patch("/connectors/:id/tables/:tableId", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const params = tableParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: "not_found" });
    const body = tableBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "invalid_request" });
    const patch: { hidden?: boolean; user_note?: string | null } = {};
    if (body.data.hidden !== undefined) patch.hidden = body.data.hidden;
    if (body.data.user_note !== undefined) {
      patch.user_note = body.data.user_note === null || body.data.user_note.length === 0 ? null : body.data.user_note;
    }
    const row = await service().repo.updateTable(request.user.id, params.data.id, params.data.tableId, patch);
    if (row === null) return reply.code(404).send({ error: "not_found" });
    return tableView(row);
  });

  app.put("/connectors/:id/permissions", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const params = idParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send({ error: "not_found" });
    const body = permissionsBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "invalid_request" });
    const svc = service();
    const row = await svc.repo.getConnection(request.user.id, params.data.id);
    if (row === null) return reply.code(404).send({ error: "not_found" });
    await svc.repo.setPermissions(request.user.id, params.data.id, request.user.id, body.data.tools);
    return detail(request.user.id, params.data.id);
  });

  app.get("/connectors/:id/history", async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: "unauthorized" });
    const params = idParams.safeParse(request.params);
    const query = historyQuery.safeParse(request.query);
    if (!params.success) return reply.code(404).send({ error: "not_found" });
    if (!query.success) return reply.code(400).send({ error: "invalid_request" });
    const svc = service();
    const row = await svc.repo.getConnection(request.user.id, params.data.id);
    if (row === null) return reply.code(404).send({ error: "not_found" });
    const rows = await svc.repo.listHistory(request.user.id, params.data.id, query.data.limit);
    return rows.map((entry) => ({
      id: entry.id,
      task_id: entry.task_id,
      agent_name: entry.agent_name,
      tool_name: entry.tool_name,
      table_name: entry.table_name,
      row_key: entry.row_key,
      input_summary: entry.input_summary,
      old_values: entry.old_values,
      new_values: entry.new_values,
      result_summary: entry.result_summary,
      status: entry.status,
      approved: entry.approved_by !== null,
      approved_by_you: entry.approved_by === request.user?.id,
      created_at: entry.created_at,
    }));
  });
};
