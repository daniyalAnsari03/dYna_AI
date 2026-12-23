import { isApiError, tsRequest } from "./api";
import {
  listConnectors,
  type Connection,
  type ConnectionStatus,
  type GroupSetting,
  type PermissionSetting,
  type ToolGroup,
} from "./connectorsApi";

/**
 * Client of "Add custom MCP": servers the user adds with a link. No response
 * ever carries the link, the key or the login; they are stored encrypted.
 */

export type McpAuth = "none" | "key" | "oauth";

export type McpConnection = {
  id: string;
  kind: "mcp";
  name: string;
  host: string;
  auth: McpAuth;
  status: ConnectionStatus;
  tool_count: number;
  last_tested_at: string | null;
  created_at: string;
};

export type McpTool = {
  name: string;
  group: ToolGroup;
  title: string | null;
  description: string;
  setting: PermissionSetting;
};

export type McpDetail = {
  connection: McpConnection;
  tools: McpTool[];
  groups: Record<ToolGroup, GroupSetting>;
};

export type McpSignIn = { url: string; auth: McpAuth; key?: string };

export type McpAddResult =
  | { ok: true; connection: McpConnection; tool_count: number }
  | { ok: true; connection: McpConnection; authorize_url: string }
  | { ok: false; code: string; reason: string };

export type McpRefreshResult = { ok: boolean; code?: string; reason?: string; detail: McpDetail };

/** A row of the Connectors page: a database or an own MCP server. */
export type AnyConnection = Connection | McpConnection;

export function isMcp(row: AnyConnection): row is McpConnection {
  return "kind" in row && row.kind === "mcp";
}

export function connectorPath(row: AnyConnection): string {
  return `/connectors/${isMcp(row) ? "mcp/" : ""}${encodeURIComponent(row.id)}`;
}

export function toolsFound(count: number): string {
  return `${count} ${count === 1 ? "tool" : "tools"} found`;
}

/** Only a normal web page may open for a browser login. */
export function loginPage(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

const base = (id: string) => `/mcp-connectors/${encodeURIComponent(id)}`;
const send = (method: string, body: unknown = {}): RequestInit => ({ method, body: JSON.stringify(body) });

export async function listMcpConnectors(signal?: AbortSignal): Promise<McpConnection[]> {
  try {
    return await tsRequest<McpConnection[]>("/mcp-connectors", signal ? { signal } : undefined);
  } catch (reason) {
    // a backend without this feature has no such servers
    if (isApiError(reason) && reason.status === 404) return [];
    throw reason;
  }
}

/** Databases first, then the user's own servers. */
export async function listAllConnectors(signal?: AbortSignal): Promise<AnyConnection[]> {
  const [databases, servers] = await Promise.all([listConnectors(signal), listMcpConnectors(signal)]);
  return [...databases, ...servers];
}

export function getMcpConnector(id: string, signal?: AbortSignal): Promise<McpDetail> {
  return tsRequest<McpDetail>(base(id), signal ? { signal } : undefined);
}

export function addMcpConnector(input: { name: string } & McpSignIn): Promise<McpAddResult> {
  return tsRequest<McpAddResult>("/mcp-connectors", send("POST", input));
}

export function reconnectMcpConnector(id: string, input: McpSignIn): Promise<McpAddResult> {
  return tsRequest<McpAddResult>(`${base(id)}/reconnect`, send("POST", input));
}

export function finishMcpLogin(input: {
  state: string;
  code?: string;
  error?: string;
  iss?: string;
}): Promise<McpAddResult> {
  return tsRequest<McpAddResult>("/mcp-connectors/oauth/finish", send("POST", input));
}

export function refreshMcpConnector(id: string): Promise<McpRefreshResult> {
  return tsRequest<McpRefreshResult>(`${base(id)}/refresh`, send("POST"));
}

export function disconnectMcpConnector(id: string): Promise<McpConnection> {
  return tsRequest<McpConnection>(`${base(id)}/disconnect`, send("POST"));
}

export function removeMcpConnector(id: string): Promise<{ ok: true }> {
  return tsRequest<{ ok: true }>(base(id), { method: "DELETE" });
}

export function setMcpPermissions(
  id: string,
  tools: { tool_name: string; setting: PermissionSetting }[],
): Promise<McpDetail> {
  return tsRequest<McpDetail>(`${base(id)}/permissions`, send("PUT", { tools }));
}
