import { tsRequest } from "./api";

/**
 * Database connector client (Part B). Talks only to the TypeScript service.
 * No response ever carries the connection string: it is sent once, on
 * Test connection / Reconnect, and stored encrypted by the backend.
 */

export type ProviderKey = "supabase" | "neon" | "postgresql" | "railway" | "render" | "amazon_rds";
export type PermissionSetting = "always_allow" | "needs_approval" | "always_ask" | "blocked";
export type GroupSetting = PermissionSetting | "mixed";
export type ToolGroup = "read" | "write";
export type ConnectionStatus = "connected" | "failed" | "disconnected";

export type Connection = {
  id: string;
  name: string;
  provider: ProviderKey;
  provider_label: string;
  host: string;
  port: number;
  database: string;
  status: ConnectionStatus;
  last_tested_at: string | null;
  created_at: string;
};

export type ConnectorTable = {
  id: string;
  schema_name: string;
  table_name: string;
  column_count: number;
  primary_key_column: string | null;
  hidden: boolean;
  user_note: string | null;
  missing: boolean;
  refreshed_at: string;
};

export type ConnectorTool = {
  name: string;
  group: ToolGroup;
  title: string;
  summary: string;
  description: string;
  setting: PermissionSetting;
  available: boolean;
  inputs: { name: string; type: string; description: string }[];
  schema: Record<string, unknown>;
};

export type ConnectorDetail = {
  connection: Connection;
  tables: ConnectorTable[];
  tools: ConnectorTool[];
  groups: Record<ToolGroup, GroupSetting>;
};

export type TestResult =
  | { ok: true; connection: Connection; table_count: number }
  | { ok: false; code: string; reason: string };

export type RefreshResult = {
  ok: boolean;
  code?: string;
  reason?: string;
  detail: ConnectorDetail | null;
};

export type HistoryEntry = {
  id: string;
  task_id: string | null;
  agent_name: string | null;
  tool_name: string;
  table_name: string | null;
  row_key: string | null;
  input_summary: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  result_summary: string | null;
  status: "ok" | "failed" | "rejected" | "blocked";
  approved: boolean;
  approved_by_you: boolean;
  created_at: string;
};

export const PROVIDER_OPTIONS: ReadonlyArray<{
  key: ProviderKey;
  label: string;
  blurb: string;
}> = [
  { key: "supabase", label: "Supabase", blurb: "Connect with your connection string" },
  { key: "neon", label: "Neon", blurb: "Connect with your connection string" },
  { key: "postgresql", label: "PostgreSQL", blurb: "Any Postgres database" },
  { key: "railway", label: "Railway", blurb: "Connect with your connection string" },
  { key: "render", label: "Render", blurb: "Connect with your connection string" },
  { key: "amazon_rds", label: "Amazon RDS", blurb: "Connect with your connection string" },
];

export const SETTING_OPTIONS: ReadonlyArray<{
  value: PermissionSetting;
  label: string;
  hint: string | null;
}> = [
  { value: "always_allow", label: "Always allow", hint: null },
  { value: "needs_approval", label: "Needs approval", hint: "dYna asks before each use" },
  {
    value: "always_ask",
    label: "Always ask",
    hint: "dYna asks before each use, even when running on its own",
  },
  { value: "blocked", label: "Blocked", hint: null },
];

export function settingLabel(value: GroupSetting): string {
  if (value === "mixed") return "Mixed";
  return SETTING_OPTIONS.find((option) => option.value === value)?.label ?? value;
}

const withSignal = (signal?: AbortSignal): RequestInit | undefined =>
  signal ? { signal } : undefined;

const base = (id: string) => `/connectors/${encodeURIComponent(id)}`;

export function listConnectors(signal?: AbortSignal): Promise<Connection[]> {
  return tsRequest<Connection[]>("/connectors", withSignal(signal));
}

export function getConnector(id: string, signal?: AbortSignal): Promise<ConnectorDetail> {
  return tsRequest<ConnectorDetail>(base(id), withSignal(signal));
}

export function testConnection(input: {
  name: string;
  provider: ProviderKey;
  connection_string: string;
}): Promise<TestResult> {
  return tsRequest<TestResult>("/connectors/test", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function refreshConnector(id: string): Promise<RefreshResult> {
  return tsRequest<RefreshResult>(`${base(id)}/refresh`, { method: "POST", body: "{}" });
}

export function disconnectConnector(id: string): Promise<Connection> {
  return tsRequest<Connection>(`${base(id)}/disconnect`, { method: "POST", body: "{}" });
}

export function reconnectConnector(id: string, connectionString: string): Promise<TestResult> {
  return tsRequest<TestResult>(`${base(id)}/reconnect`, {
    method: "POST",
    body: JSON.stringify({ connection_string: connectionString }),
  });
}

export function removeConnector(id: string): Promise<{ ok: true }> {
  return tsRequest<{ ok: true }>(base(id), { method: "DELETE" });
}

export function updateConnectorTable(
  id: string,
  tableId: string,
  patch: { hidden?: boolean; user_note?: string | null },
): Promise<ConnectorTable> {
  return tsRequest<ConnectorTable>(`${base(id)}/tables/${encodeURIComponent(tableId)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function setConnectorPermissions(
  id: string,
  tools: { tool_name: string; setting: PermissionSetting }[],
): Promise<ConnectorDetail> {
  return tsRequest<ConnectorDetail>(`${base(id)}/permissions`, {
    method: "PUT",
    body: JSON.stringify({ tools }),
  });
}

export function getConnectorHistory(
  id: string,
  limit = 50,
  signal?: AbortSignal,
): Promise<HistoryEntry[]> {
  return tsRequest<HistoryEntry[]>(`${base(id)}/history?limit=${limit}`, withSignal(signal));
}

/** "orders" for the public schema, "schema.table" otherwise. */
export function tableDisplayName(table: Pick<ConnectorTable, "schema_name" | "table_name">): string {
  return table.schema_name === "public" ? table.table_name : `${table.schema_name}.${table.table_name}`;
}
