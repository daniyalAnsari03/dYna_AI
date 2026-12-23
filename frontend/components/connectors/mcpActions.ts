import type { ConfirmState } from "@/components/ui/ConfirmDialog";
import { disconnectMcpConnector, removeMcpConnector, type McpConnection } from "@/lib/mcpApi";

/** The two questions before an own MCP server is disconnected or removed. */
export function askMcpDisconnect(row: McpConnection, done: () => void): ConfirmState {
  return {
    title: `Disconnect ${row.name}?`,
    body: "dYna deletes the saved link and sign-in. Your permissions stay here. You can reconnect later.",
    confirmLabel: "Disconnect",
    run: async () => {
      await disconnectMcpConnector(row.id);
      done();
    },
  };
}

export function askMcpRemove(row: McpConnection, done: () => void): ConfirmState {
  return {
    title: `Remove ${row.name}?`,
    body: "This deletes the connection and its permissions from dYna. Nothing on the server is changed.",
    confirmLabel: "Remove",
    run: async () => {
      await removeMcpConnector(row.id);
      done();
    },
  };
}
