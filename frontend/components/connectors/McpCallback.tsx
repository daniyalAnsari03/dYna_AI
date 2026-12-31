"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import PageShell from "@/components/chat/PageShell";
import Icon from "@/components/ui/icons";
import { friendlyErrorMessage } from "@/lib/api";
import { connectorPath, finishMcpLogin, type McpAddResult } from "@/lib/mcpApi";
import { refreshConnectors } from "@/lib/useConnectors";
import { LoadingBody } from "./ConnectorDetail";
import { ErrorNote } from "./shared";

/** A login code works once, also when React runs the effect twice. */
const started = new Map<string, Promise<McpAddResult>>();

/** The login page of an own MCP server sends the user back here (proxy.ts names the values). */
export default function McpCallback() {
  const router = useRouter();
  const params = useSearchParams();
  const state = params.get("mcp_state");
  const code = params.get("mcp_code");
  const denied = params.get("mcp_error");
  const iss = params.get("mcp_iss");
  const [failed, setFailed] = useState<string | null>(null);
  const error = state === null ? "This login is not complete. Please add the server again." : failed;

  useEffect(() => {
    if (state === null) return;
    let active = true;
    let run = started.get(state);
    if (run === undefined) {
      run = finishMcpLogin({
        state,
        ...(code === null ? {} : { code }),
        ...(denied === null ? {} : { error: denied.slice(0, 200) }),
        ...(iss === null ? {} : { iss }),
      });
      started.set(state, run);
    }
    run
      .then((result) => {
        if (!active) return;
        if (!result.ok) {
          setFailed(result.reason);
          return;
        }
        void refreshConnectors();
        router.replace(connectorPath(result.connection));
      })
      .catch((reason: unknown) => {
        if (active) setFailed(friendlyErrorMessage(reason));
      });
    return () => {
      active = false;
    };
  }, [code, denied, iss, router, state]);

  return (
    <PageShell>
      <Link
        href="/connectors"
        className="ui-focus flex w-fit items-center gap-2 rounded text-[13px] text-text-secondary transition-colors duration-150 hover:text-text max-lg:hidden"
      >
        <Icon name="arrowLeft" size={15} />
        Your connectors
      </Link>
      {error === null ? (
        <LoadingBody />
      ) : (
        <div className="mt-5">
          <ErrorNote message={error} />
        </div>
      )}
    </PageShell>
  );
}
