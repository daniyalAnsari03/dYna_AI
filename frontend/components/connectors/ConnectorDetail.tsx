"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import PageShell from "@/components/chat/PageShell";
import { Expand } from "@/components/shell/PanelRow";
import ConfirmDialog, { type ConfirmState } from "@/components/ui/ConfirmDialog";
import Icon from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import { friendlyErrorMessage } from "@/lib/api";
import {
  disconnectConnector,
  getConnector,
  refreshConnector,
  removeConnector,
  setConnectorPermissions,
  tableDisplayName,
  updateConnectorTable,
  type ConnectorDetail as Detail,
  type ConnectorTable,
  type ConnectorTool,
  type GroupSetting,
  type PermissionSetting,
  type ToolGroup,
} from "@/lib/connectorsApi";
import { refreshConnectors } from "@/lib/useConnectors";
import ConnectModal from "./ConnectModal";
import {
  connectionSubtitle,
  DOTS,
  ErrorNote,
  formatDateTime,
  GROUP_BOX,
  GROUP_LINE,
  LogoBox,
  SettingMenu,
  StatusText,
} from "./shared";

export type Tab = "overview" | "permissions";

type LoadState =
  | { kind: "loading" }
  | { kind: "ready"; detail: Detail }
  | { kind: "missing" }
  | { kind: "error"; message: string };

const GROUP_TITLES: Record<ToolGroup, string> = {
  read: "Read-only tools",
  write: "Write/delete tools",
};

export const TITLE = "text-[14px] font-semibold";
export const NOTE = "text-[13px] leading-[1.55] text-text-secondary";

export function KeyValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex py-[7px] text-[13px] leading-normal max-lg:flex-col">
      <span className="w-[140px] shrink-0 text-text-secondary">{label}</span>
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</div>
    </div>
  );
}

function Code({ children }: { children: ReactNode }) {
  return <span className="rounded-md bg-sel px-1.5 py-px font-mono text-[12px]">{children}</span>;
}

/** The icon turns into a check for a moment after copying. */
export function CopyButton({
  text,
  label,
  icon,
  size,
  className = "",
}: {
  text: () => string;
  label: string;
  icon: "copy" | "share";
  size: number;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard may be blocked; the text stays selectable
    }
  };
  return (
    <button
      type="button"
      aria-label={copied ? "Copied" : label}
      title={label}
      onClick={() => void copy()}
      className={`${DOTS} ${className}`}
    >
      <Icon name={copied ? "check" : icon} size={size} className={copied ? "text-ok" : ""} />
    </button>
  );
}

function OverviewTab({
  detail,
  onChangeTable,
  tableError,
}: {
  detail: Detail;
  onChangeTable: (table: ConnectorTable, patch: { hidden?: boolean; user_note?: string | null }) => Promise<void>;
  tableError: string | null;
}) {
  const { connection, tools } = detail;
  const [expanded, setExpanded] = useState(true);
  const address = `${connection.host}:${connection.port}/${connection.database}`;
  const names = (group: ToolGroup) =>
    tools.filter((tool) => tool.group === group).map((tool) => tool.name).join(", ");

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
            <Icon name="database" size={18} className="text-text-secondary" />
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
            <KeyValue label="Database">
              <span className="group/address inline-flex items-center gap-2">
                <span className="break-all">{address}</span>
                <CopyButton
                  text={() => address}
                  label="Copy address"
                  icon="copy"
                  size={13}
                  className="!py-0 opacity-0 transition-opacity focus-visible:opacity-100 group-hover/address:opacity-100 max-lg:opacity-100"
                />
              </span>
            </KeyValue>
            <KeyValue label="Read-only tools">{names("read")}</KeyValue>
            <KeyValue label="Write/delete tools">{names("write")}</KeyValue>
          </Expand>
        </div>
        <TablesPanel detail={detail} onChange={onChangeTable} error={tableError} />
      </div>
      <div className="min-w-0 flex-1 text-[13px] leading-normal max-lg:order-first">
        <p className="text-text-secondary">Provider</p>
        <div className="mb-[18px] mt-[5px]">
          <span className="ui-chip !inline-block">{connection.provider_label}</span>
        </div>
        <p className="text-text-secondary">Safety and access</p>
        <p className="mb-[18px] mt-[5px] [overflow-wrap:anywhere]">
          Can read and change data in {connection.host}
        </p>
        <p className="text-text-secondary">Authorization</p>
        <p className="mt-[5px]">
          {connection.status === "disconnected"
            ? "Not saved (disconnected)"
            : "Connection string (encrypted)"}
        </p>
      </div>
    </div>
  );
}

function TablesPanel({
  detail,
  onChange,
  error,
}: {
  detail: Detail;
  onChange: (table: ConnectorTable, patch: { hidden?: boolean; user_note?: string | null }) => Promise<void>;
  error: string | null;
}) {
  return (
    <section aria-labelledby="tables-heading" className="mt-[34px]">
      <h2 id="tables-heading" className={TITLE}>
        Tables dYna can use
      </h2>
      <p className={`mb-2.5 mt-1.5 ${NOTE}`}>
        Hide a table to keep dYna away from it. A short note helps dYna pick the right table.
      </p>
      {error !== null && (
        <div className="mb-2.5">
          <ErrorNote message={error} />
        </div>
      )}
      {detail.tables.length === 0 ? (
        <p className={NOTE}>No tables were found in this database.</p>
      ) : (
        <ul className={GROUP_BOX}>
          {detail.tables.map((table) => (
            <TableRowItem key={table.id} table={table} onChange={onChange} />
          ))}
        </ul>
      )}
    </section>
  );
}

function TableRowItem({
  table,
  onChange,
}: {
  table: ConnectorTable;
  onChange: (table: ConnectorTable, patch: { hidden?: boolean; user_note?: string | null }) => Promise<void>;
}) {
  const [note, setNote] = useState(table.user_note ?? "");
  const [busy, setBusy] = useState(false);
  const [savedNote, setSavedNote] = useState(table.user_note ?? "");

  const toggle = async () => {
    setBusy(true);
    try {
      await onChange(table, { hidden: !table.hidden });
    } catch {
      // the message is shown above the list
    } finally {
      setBusy(false);
    }
  };
  const saveNote = async () => {
    const next = note.trim();
    if (next === savedNote) return;
    setBusy(true);
    try {
      await onChange(table, { user_note: next.length === 0 ? null : next });
      setSavedNote(next);
    } catch {
      setNote(savedNote);
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className={`flex items-center gap-3 px-4 py-2.5 max-lg:flex-wrap ${GROUP_LINE}`}>
      <div className={`min-w-0 flex-1 ${table.hidden || table.missing ? "opacity-60" : ""}`}>
        <p className="truncate text-[13.5px] font-medium">{tableDisplayName(table)}</p>
        <p className="mt-1 text-[12px] text-text-secondary">
          {table.column_count} columns
          {table.primary_key_column ? ` · key ${table.primary_key_column}` : " · no single key (read only)"}
          {table.missing ? " · no longer in the database" : ""}
        </p>
      </div>
      <input
        type="text"
        value={note}
        maxLength={200}
        disabled={busy}
        onChange={(event) => setNote(event.target.value)}
        onBlur={() => void saveNote()}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
        aria-label={`Note for ${tableDisplayName(table)}`}
        placeholder="Add a note"
        className="ui-field !w-[230px] shrink-0 !bg-transparent !py-[7px] !text-[13px] max-lg:order-last max-lg:!w-full"
      />
      <button
        type="button"
        onClick={() => void toggle()}
        disabled={busy}
        aria-pressed={table.hidden}
        className="ui-ghost w-[74px]"
      >
        {table.hidden ? "Hidden" : "Visible"}
      </button>
    </li>
  );
}

function ToolRow({
  tool,
  busy,
  onChange,
}: {
  tool: ConnectorTool;
  busy: boolean;
  onChange: (value: PermissionSetting) => void;
}) {
  const [open, setOpen] = useState(false);
  const [rawSchema, setRawSchema] = useState(false);
  return (
    <li className={`first:pt-px ${GROUP_LINE}`}>
      <div className="flex min-h-[47px] items-center gap-3 px-4 text-[13.5px]">
        <button
          type="button"
          aria-expanded={open}
          title={`${open ? "Hide" : "Show"} details of ${tool.title}`}
          onClick={() => setOpen((value) => !value)}
          className="ui-focus flex min-h-[47px] min-w-0 flex-1 items-center gap-3 rounded-md text-left max-lg:flex-col max-lg:items-start max-lg:gap-1 max-lg:py-2.5"
        >
          <span className="w-[150px] shrink-0 font-medium max-lg:w-auto">{tool.title}</span>
          <span className="min-w-0 flex-1 text-[13px] text-text-secondary">
            {tool.summary}
            {!tool.available && " Not available for this database right now."}
          </span>
        </button>
        <SettingMenu value={tool.setting} onChange={onChange} disabled={busy} label={tool.title} />
      </div>
      <Expand open={open}>
        <div className="px-4 pb-3">
          <KeyValue label="Tool name">
            <Code>{tool.name}</Code>
          </KeyValue>
          <KeyValue label="Inputs">
            <span className="flex flex-col gap-1">
              {tool.inputs.map((input) => (
                <span key={input.name}>
                  <Code>{input.name}</Code> <i className="text-text-secondary">{input.type}</i>
                  {input.description ? ` ${input.description}` : ""}
                </span>
              ))}
            </span>
          </KeyValue>
          <KeyValue label="Schema">
            <button
              type="button"
              aria-expanded={rawSchema}
              onClick={() => setRawSchema((value) => !value)}
              className="ui-focus inline-flex items-center gap-1 rounded underline underline-offset-2"
            >
              <Icon
                name="chevronRight"
                size={13}
                className={`transition-transform duration-150 ease-out ${rawSchema ? "rotate-90" : ""}`}
              />
              Raw schema
            </button>
            {rawSchema && (
              <pre className="chat-scrollbar mt-2 max-h-[240px] overflow-auto rounded-[10px] bg-bg p-3 font-mono text-[12px] leading-relaxed text-text-secondary">
                {JSON.stringify(tool.schema, null, 2)}
              </pre>
            )}
          </KeyValue>
        </div>
      </Expand>
    </li>
  );
}

/** Tools with their settings; every kind of connector draws its own rows. */
export function PermissionsTab<Tool extends { name: string; group: ToolGroup }>({
  detail,
  onApply,
  busy,
  error,
  note = true,
  row,
}: {
  detail: { tools: Tool[]; groups: Record<ToolGroup, GroupSetting> };
  /** false: without the sentence above the groups */
  note?: boolean;
  row: (tool: Tool, onChange: (setting: PermissionSetting) => void) => ReactNode;
  onApply: (tools: { tool_name: string; setting: PermissionSetting }[]) => Promise<void>;
  busy: boolean;
  error: string | null;
}) {
  const [collapsed, setCollapsed] = useState<Record<ToolGroup, boolean>>({ read: false, write: false });
  const groups: ToolGroup[] = ["read", "write"];
  return (
    <div className="ui-fade-in">
      {note && (
        <p className={NOTE}>
          Choose when dYna is allowed to use these tools. Tools set to “Needs approval” ask you before each use.
        </p>
      )}
      {error !== null && (
        <div className="mt-3">
          <ErrorNote message={error} />
        </div>
      )}
      {groups.map((group) => {
        const tools = detail.tools.filter((tool) => tool.group === group);
        if (tools.length === 0) return null;
        const value: GroupSetting = detail.groups[group];
        return (
          <section key={group} aria-label={GROUP_TITLES[group]}>
            <div className="mb-2.5 mt-[18px] flex items-center justify-between">
              <button
                type="button"
                aria-expanded={!collapsed[group]}
                onClick={() => setCollapsed((current) => ({ ...current, [group]: !current[group] }))}
                className={`ui-focus rounded ${TITLE}`}
              >
                {GROUP_TITLES[group]}
              </button>
              <SettingMenu
                value={value}
                showMixed
                disabled={busy}
                label={`${GROUP_TITLES[group]} (all)`}
                onChange={(setting) =>
                  void onApply(tools.map((tool) => ({ tool_name: tool.name, setting })))
                }
              />
            </div>
            <Expand open={!collapsed[group]}>
              <ul className={GROUP_BOX}>
                {tools.map((tool) => (
                  <Fragment key={tool.name}>
                    {row(tool, (setting) => void onApply([{ tool_name: tool.name, setting }]))}
                  </Fragment>
                ))}
              </ul>
            </Expand>
          </section>
        );
      })}
    </div>
  );
}

export function LoadingBody() {
  return (
    <DelayedSkeleton>
      <div className="mb-[18px] mt-5 flex items-center gap-4">
        <Skeleton className="size-[50px] !rounded-[10px]" />
        <div className="flex-1">
          <Skeleton className="h-5 w-[130px]" />
          <Skeleton className="mt-2.5 h-3 w-[320px] max-w-full" />
        </div>
        <Skeleton className="h-8 w-[94px] !rounded-[9px]" />
      </div>
      <div className="mb-5 flex gap-[22px] border-b border-side-line pb-3 pt-2.5">
        <Skeleton className="h-3.5 w-[62px]" />
        <Skeleton className="h-3.5 w-[80px]" />
      </div>
      <Skeleton className="mb-3 h-3.5 w-[80px]" />
      <div className="ui-tile w-[calc((100%-28px)*2/3)] !border-card-line !bg-card max-lg:w-full">
        <Skeleton className="h-4 w-[120px]" />
        <Skeleton className="mt-8 h-3 w-[70%]" />
        <Skeleton className="mt-5 h-3 w-[85%]" />
        <Skeleton className="mt-5 h-3 w-[60%]" />
      </div>
    </DelayedSkeleton>
  );
}

export function SectionTabs({ tab, onTab }: { tab: Tab; onTab: (tab: Tab) => void }) {
  return (
    <div role="tablist" aria-label="Connector sections" className="mb-5 flex border-b border-side-line">
      {(["overview", "permissions"] as const).map((value) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={tab === value}
          onClick={() => onTab(value)}
          className={`ui-focus mr-[22px] border-b-2 py-[9px] text-[14px] transition-colors duration-150 focus-visible:-outline-offset-2 ${
            tab === value ? "border-text" : "border-transparent text-text-secondary hover:text-text"
          }`}
        >
          {value === "overview" ? "Overview" : "Permissions"}
        </button>
      ))}
    </div>
  );
}

export default function ConnectorDetail({ id }: { id: string }) {
  const router = useRouter();
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState<Tab>("overview");
  const [busy, setBusy] = useState(false);
  const [permError, setPermError] = useState<string | null>(null);
  const [tableError, setTableError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void getConnector(id, controller.signal)
      .then((detail) => {
        if (!controller.signal.aborted) setState({ kind: "ready", detail });
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        const status = (reason as { status?: number } | null)?.status;
        setState(
          status === 404
            ? { kind: "missing" }
            : { kind: "error", message: friendlyErrorMessage(reason) },
        );
      });
    return () => controller.abort();
  }, [id, attempt]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  const applyPermissions = useCallback(
    async (tools: { tool_name: string; setting: PermissionSetting }[]) => {
      setBusy(true);
      setPermError(null);
      try {
        const next = await setConnectorPermissions(id, tools);
        setState({ kind: "ready", detail: next });
      } catch (reason) {
        setPermError(friendlyErrorMessage(reason));
      } finally {
        setBusy(false);
      }
    },
    [id],
  );

  const changeTable = useCallback(
    async (table: ConnectorTable, patch: { hidden?: boolean; user_note?: string | null }) => {
      setTableError(null);
      try {
        const updated = await updateConnectorTable(id, table.id, patch);
        setState((current) =>
          current.kind === "ready"
            ? {
                kind: "ready",
                detail: {
                  ...current.detail,
                  tables: current.detail.tables.map((row) => (row.id === updated.id ? updated : row)),
                },
              }
            : current,
        );
        // The tools' table lists depend on hidden tables, so re-read quietly.
        if (patch.hidden !== undefined) reload();
      } catch (reason) {
        setTableError(friendlyErrorMessage(reason));
        throw reason;
      }
    },
    [id, reload],
  );

  const runRefresh = async () => {
    setNotice(null);
    try {
      const result = await refreshConnector(id);
      if (result.detail) setState({ kind: "ready", detail: result.detail });
      setNotice(
        result.ok
          ? { tone: "ok", text: "Tools list refreshed." }
          : { tone: "error", text: result.reason ?? "Could not refresh." },
      );
    } catch (reason) {
      setNotice({ tone: "error", text: friendlyErrorMessage(reason) });
    }
  };

  const detail = state.kind === "ready" ? state.detail : null;

  const connected = detail?.connection.status === "connected";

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

      {detail !== null && (
        <div className="ui-fade-in">
          <div className="mb-[18px] mt-5 flex items-center gap-4 max-lg:flex-wrap">
            <LogoBox provider={detail.connection.provider} size={50} logo={28} />
            <div className="min-w-0 flex-1 max-lg:basis-[calc(100%-66px)]">
              <h1 className="truncate text-[21px] font-semibold">{detail.connection.name}</h1>
              <p className="mt-[5px] truncate text-[13px] text-text-secondary">
                {connectionSubtitle(detail.connection)}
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
                  disabled: detail.connection.status === "disconnected",
                },
                {
                  label: "History",
                  onSelect: () => router.push(`/connectors/${encodeURIComponent(id)}/history`),
                },
                {
                  label: "Disconnect",
                  disabled: detail.connection.status === "disconnected",
                  onSelect: () =>
                    setConfirm({
                      title: `Disconnect ${detail.connection.name}?`,
                      body: "dYna deletes the saved connection string. Your tables, notes, permissions and history stay here. You can reconnect later.",
                      confirmLabel: "Disconnect",
                      run: async () => {
                        await disconnectConnector(id);
                        void refreshConnectors();
                        reload();
                      },
                    }),
                },
                {
                  label: "Remove",
                  onSelect: () =>
                    setConfirm({
                      title: `Remove ${detail.connection.name}?`,
                      body: "This deletes the connection, its saved tables, notes and permissions from dYna. Nothing in your database is changed. The history of past actions is kept.",
                      confirmLabel: "Remove",
                      run: async () => {
                        await removeConnector(id);
                        void refreshConnectors();
                        router.push("/connectors");
                      },
                    }),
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
              {detail.connection.status === "disconnected"
                ? "This connector is disconnected, so dYna cannot use it. Reconnect with the same host and database to continue."
                : "The last connection test failed. Reconnect to try again."}
            </p>
          )}

          <SectionTabs tab={tab} onTab={setTab} />

          {tab === "overview" ? (
            <OverviewTab detail={detail} onChangeTable={changeTable} tableError={tableError} />
          ) : (
            <PermissionsTab
              detail={detail}
              onApply={applyPermissions}
              busy={busy}
              error={permError}
              row={(tool, onChange) => <ToolRow tool={tool} busy={busy} onChange={onChange} />}
            />
          )}
        </div>
      )}

      <ConnectModal
        mode={reconnecting && detail ? { kind: "reconnect", connection: detail.connection } : null}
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
