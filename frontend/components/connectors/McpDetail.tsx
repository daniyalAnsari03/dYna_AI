"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import PageShell from "@/components/chat/PageShell";
import { Expand } from "@/components/shell/PanelRow";
import ConfirmDialog, { type ConfirmState } from "@/components/ui/ConfirmDialog";
import Icon from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import { friendlyErrorMessage } from "@/lib/api";
import type { ToolGroup } from "@/lib/connectorsApi";
import { refreshMcpConnector, type McpAuth, type McpDetail as Detail } from "@/lib/mcpApi";
import { refreshConnectors } from "@/lib/useConnectors";
import {
  CopyButton,
  KeyValue,
  LoadingBody,
  PermissionsTab,
  SectionTabs,
  TITLE,
  type Tab,
} from "./ConnectorDetail";
import { McpTile } from "./ConnectorLogo";
import { askMcpDisconnect, askMcpRemove } from "./mcpActions";
import McpModal from "./McpModal";
import { McpToolRow } from "./McpPermissionsSheet";
import { connectionSubtitle, DOTS, ErrorNote, formatDateTime, StatusText } from "./shared";
import { useMcpDetail } from "./useMcpDetail";

/** The page of an own MCP server (docs/custom-mcp-design 3). */

const AUTHORIZATION: Record<McpAuth, string> = {
  none: "None",
  key: "Key (encrypted)",
  oauth: "Browser login (encrypted)",
};

function Overview({ detail }: { detail: Detail }) {
  const { connection, tools } = detail;
  const [expanded, setExpanded] = useState(true);
  const names = (group: ToolGroup) =>
    tools.filter((tool) => tool.group === group).map((tool) => tool.name).join(", ") || "None";
  return (
    <div className="ui-fade-in flex gap-7 max-lg:flex-col">
      <div className="min-w-0 flex-[2]">
        <h2 className={`mb-2.5 ${TITLE}`}>Connectors</h2>
        <div className="ui-tile !border-card-line !bg-card">
          <button
            type="button"
            aria-expanded={expanded}
            title={`Last tested: ${formatDateTime(connection.last_tested_at)}`}
            onClick={() => setExpanded((value) => !value)}
            className="ui-focus flex w-full items-center gap-3 rounded-md text-left text-[14px]"
          >
            <Icon name="node" size={18} className="text-text-secondary" />
            <span className="min-w-0 flex-1 truncate font-medium">{connection.name}</span>
            {connection.status === "connected" ? (
              <span className="flex items-center gap-1.5 text-[13px] text-text-secondary">
                <Icon name="check" size={15} />
                Connected
              </span>
            ) : (
              <StatusText status={connection.status} />
            )}
          </button>
          <Expand open={expanded}>
            <div className="mb-2 mt-3.5 border-t border-card-line" />
            <KeyValue label="Server">{connection.host}</KeyValue>
            <KeyValue label="Read-only tools">{names("read")}</KeyValue>
            <KeyValue label="Write/delete tools">{names("write")}</KeyValue>
          </Expand>
        </div>
      </div>
      <div className="min-w-0 flex-1 text-[13px] leading-normal max-lg:order-first">
        <p className="text-text-secondary">Provider</p>
        <div className="mb-[18px] mt-[5px]">
          <span className="ui-chip !inline-block">Custom MCP</span>
        </div>
        <p className="text-text-secondary">Safety and access</p>
        <p className="mb-[18px] mt-[5px] [overflow-wrap:anywhere]">Can use the tools of {connection.host}</p>
        <p className="text-text-secondary">Authorization</p>
        <p className="mt-[5px]">
          {connection.status === "disconnected"
            ? "Not saved (disconnected)"
            : AUTHORIZATION[connection.auth]}
        </p>
      </div>
    </div>
  );
}

export function McpDetailRoute() {
  const { id } = useParams<{ id?: string | string[] }>();
  return typeof id === "string" && id !== "" ? <McpDetail key={id} id={id} /> : null;
}

export default function McpDetail({ id }: { id: string }) {
  const router = useRouter();
  const { state, reload, show, busy, permError, applyPermissions } = useMcpDetail(id);
  const [tab, setTab] = useState<Tab>("overview");
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  const detail = state.kind === "ready" ? state.detail : null;
  const connection = detail?.connection ?? null;
  const connected = connection?.status === "connected";

  const runRefresh = async () => {
    setNotice(null);
    try {
      const result = await refreshMcpConnector(id);
      show(result.detail);
      setNotice(
        result.ok
          ? { tone: "ok", text: "Tools list refreshed." }
          : { tone: "error", text: result.reason ?? "Could not refresh." },
      );
    } catch (reason) {
      setNotice({ tone: "error", text: friendlyErrorMessage(reason) });
    }
  };

  return (
    <PageShell>
      <Link
        href="/connectors"
        className="ui-focus flex w-fit items-center gap-2 rounded text-[13px] text-text-secondary transition-colors duration-150 hover:text-text max-lg:hidden"
      >
        <Icon name="arrowLeft" size={15} />
        Your connectors
      </Link>

      {state.kind === "loading" && <LoadingBody />}
      {state.kind === "missing" && (
        <p className="mt-5 text-[13px] text-text-secondary">
          This connector does not exist, or it was removed.
        </p>
      )}
      {state.kind === "error" && (
        <div className="mt-5">
          <ErrorNote message={state.message} onRetry={reload} />
        </div>
      )}

      {detail !== null && connection !== null && (
        <div className="ui-fade-in">
          <div className="mb-[18px] mt-5 flex items-center gap-4 max-lg:flex-wrap">
            <McpTile size={50} />
            <div className="min-w-0 flex-1 max-lg:basis-[calc(100%-66px)]">
              <h1 className="truncate text-[21px] font-semibold">{connection.name}</h1>
              <p className="mt-[5px] truncate text-[13px] text-text-secondary">
                {connectionSubtitle(connection)}
              </p>
            </div>
            {connected ? (
              <span className="flex items-center gap-1.5 text-[13px] text-ok">
                <Icon name="check" size={16} />
                Added
              </span>
            ) : (
              <button type="button" onClick={() => setReconnecting(true)} className="ui-ghost">
                Reconnect
              </button>
            )}
            <CopyButton
              text={() => window.location.href}
              label="Copy link to this page"
              icon="share"
              size={17}
            />
            <PopMenu
              label="More actions"
              triggerClassName={DOTS}
              width={190}
              gap={8}
              items={[
                {
                  label: "Refresh tools list",
                  onSelect: () => void runRefresh(),
                  disabled: connection.status === "disconnected",
                },
                {
                  label: "Disconnect",
                  disabled: connection.status === "disconnected",
                  onSelect: () =>
                    setConfirm(
                      askMcpDisconnect(connection, () => {
                        void refreshConnectors();
                        reload();
                      }),
                    ),
                },
                {
                  label: "Remove",
                  onSelect: () =>
                    setConfirm(
                      askMcpRemove(connection, () => {
                        void refreshConnectors();
                        router.push("/connectors");
                      }),
                    ),
                },
              ]}
            >
              <Icon name="dots" size={18} />
            </PopMenu>
            <Link
              href={`/new?connector=${encodeURIComponent(id)}`}
              aria-disabled={!connected}
              tabIndex={connected ? undefined : -1}
              className={`ui-btn ${connected ? "" : "pointer-events-none opacity-50"}`}
            >
              Try in chat
            </Link>
          </div>

          {notice !== null && (
            <div className="mb-2">
              {notice.tone === "ok" ? (
                <p role="status" className="text-[13px] text-ok">
                  {notice.text}
                </p>
              ) : (
                <ErrorNote message={notice.text} />
              )}
            </div>
          )}
          {!connected && (
            <p className="mb-2 text-[13px] text-text-secondary">
              {connection.status === "disconnected"
                ? "This connector is disconnected, so dYna cannot use it. Reconnect with the link of the same server to continue."
                : "The last connection test failed. Reconnect to try again."}
            </p>
          )}

          <SectionTabs tab={tab} onTab={setTab} />
          {tab === "overview" ? (
            <Overview detail={detail} />
          ) : (
            <PermissionsTab
              detail={detail}
              onApply={applyPermissions}
              busy={busy}
              error={permError}
              row={(tool, onChange) => <McpToolRow tool={tool} busy={busy} onChange={onChange} />}
            />
          )}
        </div>
      )}

      <McpModal
        mode={reconnecting && connection !== null ? { kind: "reconnect", connection } : null}
        onClose={() => setReconnecting(false)}
        onConnected={() => {
          void refreshConnectors();
          reload();
        }}
      />
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
    </PageShell>
  );
}
