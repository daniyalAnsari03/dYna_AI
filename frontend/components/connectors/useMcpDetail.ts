import { useCallback, useEffect, useState } from "react";
import { friendlyErrorMessage, isApiError } from "@/lib/api";
import type { PermissionSetting } from "@/lib/connectorsApi";
import { getMcpConnector, setMcpPermissions, type McpDetail } from "@/lib/mcpApi";

export type McpLoadState =
  | { kind: "loading" }
  | { kind: "ready"; detail: McpDetail }
  | { kind: "missing" }
  | { kind: "error"; message: string };

/** One own MCP server with its tools, for the page and for the phone sheet. */
export function useMcpDetail(id: string) {
  const [state, setState] = useState<McpLoadState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [permError, setPermError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void getMcpConnector(id, controller.signal)
      .then((detail) => {
        if (!controller.signal.aborted) setState({ kind: "ready", detail });
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setState(
          isApiError(reason) && reason.status === 404
            ? { kind: "missing" }
            : { kind: "error", message: friendlyErrorMessage(reason) },
        );
      });
    return () => controller.abort();
  }, [id, attempt]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  const show = useCallback((detail: McpDetail) => setState({ kind: "ready", detail }), []);
  const applyPermissions = useCallback(
    async (tools: { tool_name: string; setting: PermissionSetting }[]) => {
      setBusy(true);
      setPermError(null);
      try {
        // the backend takes at most 100 settings at once
        for (let start = 0; start < tools.length; start += 100) {
          show(await setMcpPermissions(id, tools.slice(start, start + 100)));
        }
      } catch (reason) {
        setPermError(friendlyErrorMessage(reason));
      } finally {
        setBusy(false);
      }
    },
    [id, show],
  );

  return { state, reload, show, busy, permError, applyPermissions };
}
