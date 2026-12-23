import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "../db/client.js";
import type { Provider, SslMode } from "./connectionString.js";

/**
 * dYna's own connector tables (plan B3). Every method takes `orgId` from the
 * login token (never from tool input) and filters by it, because the
 * service-role client bypasses RLS.
 */

export type ConnectionStatus = "connected" | "failed" | "disconnected";

export type ConnectionRow = {
  id: string;
  org_id: string;
  created_by: string;
  name: string;
  provider: Provider;
  host: string;
  port: number;
  database: string;
  ssl_mode: SslMode;
  secret_ciphertext: string | null;
  secret_iv: string | null;
  secret_tag: string | null;
  key_id: string | null;
  status: ConnectionStatus;
  last_tested_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ConnectionInsert = Omit<ConnectionRow, "id" | "created_at" | "updated_at">;
export type ConnectionPatch = Partial<
  Pick<
    ConnectionRow,
    | "name"
    | "status"
    | "last_tested_at"
    | "secret_ciphertext"
    | "secret_iv"
    | "secret_tag"
    | "key_id"
  >
>;

export type ColumnInfo = {
  name: string;
  type: string;
  nullable: boolean;
  is_primary_key: boolean;
};

export type TableRow = {
  id: string;
  connection_id: string;
  org_id: string;
  schema_name: string;
  table_name: string;
  columns: ColumnInfo[];
  primary_key_column: string | null;
  hidden: boolean;
  user_note: string | null;
  missing: boolean;
  refreshed_at: string;
};

export type TableSnapshot = Pick<
  TableRow,
  "schema_name" | "table_name" | "columns" | "primary_key_column"
>;

export type PermissionSetting =
  | "always_allow"
  | "needs_approval"
  | "always_ask"
  | "blocked";

export type PermissionRow = {
  id: string;
  org_id: string;
  connection_id: string;
  tool_name: string;
  setting: PermissionSetting;
  updated_by: string;
  updated_at: string;
};

export type HistoryStatus = "ok" | "failed" | "rejected" | "blocked";

export type HistoryRow = {
  id: string;
  org_id: string;
  connection_id: string;
  connection_name: string | null;
  task_id: string | null;
  agent_name: string | null;
  tool_name: string;
  table_name: string | null;
  row_key: string | null;
  input_summary: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  result_summary: string | null;
  status: HistoryStatus;
  approved_by: string | null;
  created_at: string;
};

export type HistoryInsert = Omit<HistoryRow, "id" | "created_at">;

export interface ConnectorRepository {
  createConnection(input: ConnectionInsert): Promise<ConnectionRow>;
  listConnections(orgId: string): Promise<ConnectionRow[]>;
  getConnection(orgId: string, id: string): Promise<ConnectionRow | null>;
  updateConnection(orgId: string, id: string, patch: ConnectionPatch): Promise<ConnectionRow | null>;
  /** Deletes the connection, its tables and permissions; history stays. */
  deleteConnection(orgId: string, id: string): Promise<boolean>;
  listTables(orgId: string, connectionId: string): Promise<TableRow[]>;
  /**
   * Writes a fresh catalog snapshot: new tables are added, existing ones get
   * new columns but keep hidden + note, tables gone from the database are
   * marked missing (never deleted, so notes survive a short outage).
   */
  replaceTables(orgId: string, connectionId: string, snapshot: readonly TableSnapshot[]): Promise<TableRow[]>;
  updateTable(
    orgId: string,
    connectionId: string,
    tableId: string,
    patch: { hidden?: boolean; user_note?: string | null },
  ): Promise<TableRow | null>;
  listPermissions(orgId: string, connectionId: string): Promise<PermissionRow[]>;
  setPermissions(
    orgId: string,
    connectionId: string,
    userId: string,
    entries: ReadonlyArray<{ tool_name: string; setting: PermissionSetting }>,
  ): Promise<PermissionRow[]>;
  insertHistory(input: HistoryInsert): Promise<HistoryRow>;
  listHistory(orgId: string, connectionId: string, limit: number): Promise<HistoryRow[]>;
  /** Database tool calls of this org since `sinceIso` (rate limit, B4). */
  countRecentCalls(orgId: string, sinceIso: string): Promise<number>;
}

function nowIso(): string {
  return new Date().toISOString();
}

function mergeSnapshot(
  existing: readonly TableRow[],
  snapshot: readonly TableSnapshot[],
  orgId: string,
  connectionId: string,
  at: string,
): TableRow[] {
  const byKey = new Map(existing.map((row) => [`${row.schema_name}.${row.table_name}`, row]));
  const seen = new Set<string>();
  const rows: TableRow[] = [];
  for (const table of snapshot) {
    const key = `${table.schema_name}.${table.table_name}`;
    seen.add(key);
    const old = byKey.get(key);
    rows.push({
      id: old?.id ?? randomUUID(),
      connection_id: connectionId,
      org_id: orgId,
      schema_name: table.schema_name,
      table_name: table.table_name,
      columns: table.columns,
      primary_key_column: table.primary_key_column,
      hidden: old?.hidden ?? false,
      user_note: old?.user_note ?? null,
      missing: false,
      refreshed_at: at,
    });
  }
  for (const old of existing) {
    if (!seen.has(`${old.schema_name}.${old.table_name}`)) {
      rows.push({ ...old, missing: true, refreshed_at: at });
    }
  }
  return rows;
}

function sortTables(rows: TableRow[]): TableRow[] {
  return rows.sort(
    (a, b) =>
      a.schema_name.localeCompare(b.schema_name) || a.table_name.localeCompare(b.table_name),
  );
}

/** In-memory implementation for tests and local development. */
export class MemoryConnectorRepository implements ConnectorRepository {
  readonly connections = new Map<string, ConnectionRow>();
  readonly tables = new Map<string, TableRow>();
  readonly permissions = new Map<string, PermissionRow>();
  readonly history: HistoryRow[] = [];

  async createConnection(input: ConnectionInsert): Promise<ConnectionRow> {
    const at = nowIso();
    const row: ConnectionRow = { ...input, id: randomUUID(), created_at: at, updated_at: at };
    this.connections.set(row.id, row);
    return { ...row };
  }

  async listConnections(orgId: string): Promise<ConnectionRow[]> {
    return [...this.connections.values()]
      .filter((row) => row.org_id === orgId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((row) => ({ ...row }));
  }

  async getConnection(orgId: string, id: string): Promise<ConnectionRow | null> {
    const row = this.connections.get(id);
    return row !== undefined && row.org_id === orgId ? { ...row } : null;
  }

  async updateConnection(orgId: string, id: string, patch: ConnectionPatch): Promise<ConnectionRow | null> {
    const row = this.connections.get(id);
    if (row === undefined || row.org_id !== orgId) return null;
    const next = { ...row, ...patch, updated_at: nowIso() };
    this.connections.set(id, next);
    return { ...next };
  }

  async deleteConnection(orgId: string, id: string): Promise<boolean> {
    const row = this.connections.get(id);
    if (row === undefined || row.org_id !== orgId) return false;
    this.connections.delete(id);
    for (const [key, table] of this.tables) if (table.connection_id === id) this.tables.delete(key);
    for (const [key, perm] of this.permissions) if (perm.connection_id === id) this.permissions.delete(key);
    return true;
  }

  async listTables(orgId: string, connectionId: string): Promise<TableRow[]> {
    return sortTables(
      [...this.tables.values()]
        .filter((row) => row.org_id === orgId && row.connection_id === connectionId)
        .map((row) => ({ ...row, columns: [...row.columns] })),
    );
  }

  async replaceTables(orgId: string, connectionId: string, snapshot: readonly TableSnapshot[]): Promise<TableRow[]> {
    const existing = await this.listTables(orgId, connectionId);
    for (const row of mergeSnapshot(existing, snapshot, orgId, connectionId, nowIso())) {
      this.tables.set(row.id, row);
    }
    return this.listTables(orgId, connectionId);
  }

  async updateTable(
    orgId: string,
    connectionId: string,
    tableId: string,
    patch: { hidden?: boolean; user_note?: string | null },
  ): Promise<TableRow | null> {
    const row = this.tables.get(tableId);
    if (row === undefined || row.org_id !== orgId || row.connection_id !== connectionId) return null;
    const next = { ...row, ...patch };
    this.tables.set(tableId, next);
    return { ...next };
  }

  async listPermissions(orgId: string, connectionId: string): Promise<PermissionRow[]> {
    return [...this.permissions.values()]
      .filter((row) => row.org_id === orgId && row.connection_id === connectionId)
      .map((row) => ({ ...row }));
  }

  async setPermissions(
    orgId: string,
    connectionId: string,
    userId: string,
    entries: ReadonlyArray<{ tool_name: string; setting: PermissionSetting }>,
  ): Promise<PermissionRow[]> {
    for (const entry of entries) {
      const key = `${connectionId}:${entry.tool_name}`;
      const old = this.permissions.get(key);
      this.permissions.set(key, {
        id: old?.id ?? randomUUID(),
        org_id: orgId,
        connection_id: connectionId,
        tool_name: entry.tool_name,
        setting: entry.setting,
        updated_by: userId,
        updated_at: nowIso(),
      });
    }
    return this.listPermissions(orgId, connectionId);
  }

  async insertHistory(input: HistoryInsert): Promise<HistoryRow> {
    const row: HistoryRow = { ...input, id: randomUUID(), created_at: nowIso() };
    this.history.push(row);
    return { ...row };
  }

  async listHistory(orgId: string, connectionId: string, limit: number): Promise<HistoryRow[]> {
    return this.history
      .filter((row) => row.org_id === orgId && row.connection_id === connectionId)
      .slice()
      .reverse()
      .slice(0, limit);
  }

  async countRecentCalls(orgId: string, sinceIso: string): Promise<number> {
    return this.history.filter((row) => row.org_id === orgId && row.created_at >= sinceIso).length;
  }
}

class ConnectorDbError extends Error {
  constructor(operation: string, cause: { message?: string; code?: string }) {
    super(`${operation} failed${cause.code ? ` (${cause.code})` : ""}`);
    this.name = "ConnectorDbError";
  }
}

const CONNECTION_COLUMNS =
  "id,org_id,created_by,name,provider,host,port,database,ssl_mode,secret_ciphertext,secret_iv,secret_tag,key_id,status,last_tested_at,created_at,updated_at";
const TABLE_COLUMNS =
  "id,connection_id,org_id,schema_name,table_name,columns,primary_key_column,hidden,user_note,missing,refreshed_at";

/** Service-role Supabase implementation. */
export class SupabaseConnectorRepository implements ConnectorRepository {
  constructor(private readonly client: SupabaseClient) {}

  async createConnection(input: ConnectionInsert): Promise<ConnectionRow> {
    const { data, error } = await this.client
      .from("database_connections")
      .insert(input)
      .select(CONNECTION_COLUMNS)
      .single();
    if (error !== null) throw new ConnectorDbError("createConnection", error);
    return data as ConnectionRow;
  }

  async listConnections(orgId: string): Promise<ConnectionRow[]> {
    const { data, error } = await this.client
      .from("database_connections")
      .select(CONNECTION_COLUMNS)
      .eq("org_id", orgId)
      .order("created_at", { ascending: false });
    if (error !== null) throw new ConnectorDbError("listConnections", error);
    return (data ?? []) as ConnectionRow[];
  }

  async getConnection(orgId: string, id: string): Promise<ConnectionRow | null> {
    const { data, error } = await this.client
      .from("database_connections")
      .select(CONNECTION_COLUMNS)
      .eq("org_id", orgId)
      .eq("id", id)
      .maybeSingle();
    if (error !== null) throw new ConnectorDbError("getConnection", error);
    return (data as ConnectionRow | null) ?? null;
  }

  async updateConnection(orgId: string, id: string, patch: ConnectionPatch): Promise<ConnectionRow | null> {
    const { data, error } = await this.client
      .from("database_connections")
      .update({ ...patch, updated_at: nowIso() })
      .eq("org_id", orgId)
      .eq("id", id)
      .select(CONNECTION_COLUMNS)
      .maybeSingle();
    if (error !== null) throw new ConnectorDbError("updateConnection", error);
    return (data as ConnectionRow | null) ?? null;
  }

  async deleteConnection(orgId: string, id: string): Promise<boolean> {
    const { data, error } = await this.client
      .from("database_connections")
      .delete()
      .eq("org_id", orgId)
      .eq("id", id)
      .select("id");
    if (error !== null) throw new ConnectorDbError("deleteConnection", error);
    return (data ?? []).length > 0;
  }

  async listTables(orgId: string, connectionId: string): Promise<TableRow[]> {
    const { data, error } = await this.client
      .from("database_tables")
      .select(TABLE_COLUMNS)
      .eq("org_id", orgId)
      .eq("connection_id", connectionId);
    if (error !== null) throw new ConnectorDbError("listTables", error);
    return sortTables((data ?? []) as TableRow[]);
  }

  async replaceTables(orgId: string, connectionId: string, snapshot: readonly TableSnapshot[]): Promise<TableRow[]> {
    const existing = await this.listTables(orgId, connectionId);
    const rows = mergeSnapshot(existing, snapshot, orgId, connectionId, nowIso());
    if (rows.length > 0) {
      const { error } = await this.client
        .from("database_tables")
        .upsert(rows, { onConflict: "connection_id,schema_name,table_name" });
      if (error !== null) throw new ConnectorDbError("replaceTables", error);
    }
    return this.listTables(orgId, connectionId);
  }

  async updateTable(
    orgId: string,
    connectionId: string,
    tableId: string,
    patch: { hidden?: boolean; user_note?: string | null },
  ): Promise<TableRow | null> {
    const { data, error } = await this.client
      .from("database_tables")
      .update(patch)
      .eq("org_id", orgId)
      .eq("connection_id", connectionId)
      .eq("id", tableId)
      .select(TABLE_COLUMNS)
      .maybeSingle();
    if (error !== null) throw new ConnectorDbError("updateTable", error);
    return (data as TableRow | null) ?? null;
  }

  async listPermissions(orgId: string, connectionId: string): Promise<PermissionRow[]> {
    const { data, error } = await this.client
      .from("tool_permissions")
      .select("id,org_id,connection_id,tool_name,setting,updated_by,updated_at")
      .eq("org_id", orgId)
      .eq("connection_id", connectionId);
    if (error !== null) throw new ConnectorDbError("listPermissions", error);
    return (data ?? []) as PermissionRow[];
  }

  async setPermissions(
    orgId: string,
    connectionId: string,
    userId: string,
    entries: ReadonlyArray<{ tool_name: string; setting: PermissionSetting }>,
  ): Promise<PermissionRow[]> {
    if (entries.length > 0) {
      const at = nowIso();
      const { error } = await this.client.from("tool_permissions").upsert(
        entries.map((entry) => ({
          org_id: orgId,
          connection_id: connectionId,
          tool_name: entry.tool_name,
          setting: entry.setting,
          updated_by: userId,
          updated_at: at,
        })),
        { onConflict: "connection_id,tool_name" },
      );
      if (error !== null) throw new ConnectorDbError("setPermissions", error);
    }
    return this.listPermissions(orgId, connectionId);
  }

  async insertHistory(input: HistoryInsert): Promise<HistoryRow> {
    const { data, error } = await this.client
      .from("database_history")
      .insert(input)
      .select("*")
      .single();
    if (error !== null) throw new ConnectorDbError("insertHistory", error);
    return data as HistoryRow;
  }

  async listHistory(orgId: string, connectionId: string, limit: number): Promise<HistoryRow[]> {
    const { data, error } = await this.client
      .from("database_history")
      .select("*")
      .eq("org_id", orgId)
      .eq("connection_id", connectionId)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error !== null) throw new ConnectorDbError("listHistory", error);
    return (data ?? []) as HistoryRow[];
  }

  async countRecentCalls(orgId: string, sinceIso: string): Promise<number> {
    const { count, error } = await this.client
      .from("database_history")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .gte("created_at", sinceIso);
    if (error !== null) throw new ConnectorDbError("countRecentCalls", error);
    return count ?? 0;
  }
}
