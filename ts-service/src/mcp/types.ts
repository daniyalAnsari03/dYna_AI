import type { PermissionSetting } from "../connectors/repository.js";
import type { McpSettings, McpTool } from "./tools.js";

export const MCP_AUTH_KINDS = ["none", "key", "oauth"] as const;
export type McpAuthKind = (typeof MCP_AUTH_KINDS)[number];
export type McpStatus = "pending" | "connected" | "failed" | "disconnected";
export type GroupLabelSetting = PermissionSetting | "mixed";

export type McpSecretColumns = {
  secret_ciphertext: string | null;
  secret_iv: string | null;
  secret_tag: string | null;
  key_id: string | null;
};

export type McpConnectionRow = McpSecretColumns & {
  id: string;
  org_id: string;
  created_by: string;
  name: string;
  host: string;
  auth: McpAuthKind;
  status: McpStatus;
  tools: McpTool[];
  settings: McpSettings;
  last_tested_at: string | null;
  created_at: string;
  updated_at: string;
};

export type McpConnectionInsert = Omit<McpConnectionRow, "id" | "created_at" | "updated_at">;
export type McpConnectionPatch = Partial<Omit<McpConnectionInsert, "org_id" | "created_by">>;

/** Without the secret; what the pages get. */
export type McpConnectionView = {
  id: string;
  kind: "mcp";
  name: string;
  host: string;
  auth: McpAuthKind;
  status: McpStatus;
  tool_count: number;
  last_tested_at: string | null;
  created_at: string;
};

export function toMcpView(row: McpConnectionRow): McpConnectionView {
  return {
    id: row.id,
    kind: "mcp",
    name: row.name,
    host: row.host,
    auth: row.auth,
    status: row.status,
    tool_count: row.tools.length,
    last_tested_at: row.last_tested_at,
    created_at: row.created_at,
  };
}
