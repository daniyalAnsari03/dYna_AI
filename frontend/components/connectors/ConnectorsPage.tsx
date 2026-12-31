"use client";

import Link from "@/components/ui/PageLink";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import PageShell from "@/components/chat/PageShell";
import BrandLogo from "@/components/ui/BrandLogo";
import ConfirmDialog, { type ConfirmState } from "@/components/ui/ConfirmDialog";
import Icon from "@/components/ui/icons";
import PopMenu, { type PopMenuItem } from "@/components/ui/PopMenu";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import { friendlyErrorMessage } from "@/lib/api";
import {
  PROVIDER_OPTIONS,
  disconnectConnector,
  refreshConnector,
  removeConnector,
  type ProviderKey,
} from "@/lib/connectorsApi";
import { connectorPath, isMcp, listAllConnectors, refreshMcpConnector, type AnyConnection } from "@/lib/mcpApi";
import { onPhone } from "@/lib/phoneGo";
import { knownConnectors, rememberConnectors } from "@/lib/useConnectors";
import AddConnectorMenu from "./AddConnectorMenu";
import ConnectorLogo from "./ConnectorLogo";
import ConnectModal from "./ConnectModal";
import { askMcpDisconnect, askMcpRemove } from "./mcpActions";
import McpModal, { type McpModalMode } from "./McpModal";
import PhoneConnectors from "./PhoneConnectors";
import { connectionSubtitle, DOTS, ErrorNote, StatusText } from "./shared";

type Filter = "all" | "databases" | "mcp";
const FILTERS: readonly { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "databases", label: "Databases" },
  { value: "mcp", label: "MCP" },
];

type LoadState =
  | { kind: "loading" }
  | { kind: "ready"; rows: AnyConnection[] }
  | { kind: "error"; message: string };

const ROW = "flex min-w-0 flex-1 items-center gap-3 border-side-line pb-[13px] pt-3.5";

function SectionHead({ id, title, onShowAll }: { id: string; title: string; onShowAll: () => void }) {
  return (
    <div className="mb-2 mt-[34px] flex justify-between text-[14px]">
      <h2 id={id} className="font-semibold">
        {title}
      </h2>
      <button
        type="button"
        onClick={onShowAll}
        className="ui-focus flex items-center gap-1.5 rounded-md transition-opacity duration-150 hover:opacity-75"
      >
        Show all
        <Icon name="arrowRight" size={16} />
      </button>
    </div>
  );
}

function Logo({ children }: { children: ReactNode }) {
  return <span className="pt-[18px]">{children}</span>;
}

export default function ConnectorsPage() {
  const router = useRouter();
  const [state, setState] = useState<LoadState>(() => {
    // a phone shows the known list at once; the fresh one takes its place
    const rows = knownConnectors();
    return rows === null || !onPhone() ? { kind: "loading" } : { kind: "ready", rows };
  });
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [connectFor, setConnectFor] = useState<ProviderKey | null>(null);
  const [mcpMode, setMcpMode] = useState<McpModalMode | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void listAllConnectors(controller.signal)
      .then((rows) => {
        if (controller.signal.aborted) return;
        setState({ kind: "ready", rows });
        rememberConnectors(rows);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setState({ kind: "error", message: friendlyErrorMessage(reason) });
        }
      });
    return () => controller.abort();
  }, [attempt]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  const showAll = () => {
    setQuery("");
    setFilter("all");
  };

  const needle = query.trim().toLowerCase();
  const connections = useMemo(() => {
    if (state.kind !== "ready") return [];
    return state.rows.filter(
      (row) =>
        (filter === "all" || isMcp(row) === (filter === "mcp")) &&
        (needle.length === 0 ||
          `${row.name} ${isMcp(row) ? "Custom MCP" : row.provider_label} ${row.host}`
            .toLowerCase()
            .includes(needle)),
    );
  }, [state, needle, filter]);
  const popular = useMemo(
    () =>
      PROVIDER_OPTIONS.filter(
        (option) => needle.length === 0 || option.label.toLowerCase().includes(needle),
      ),
    [needle],
  );

  const runRefresh = async (row: AnyConnection) => {
    setNotice(null);
    try {
      const result = await (isMcp(row) ? refreshMcpConnector(row.id) : refreshConnector(row.id));
      setNotice(
        result.ok
          ? { tone: "ok", text: `Tools list refreshed for ${row.name}.` }
          : { tone: "error", text: result.reason ?? "Could not refresh." },
      );
      reload();
    } catch (reason) {
      setNotice({ tone: "error", text: friendlyErrorMessage(reason) });
    }
  };

  const askDisconnect = (row: AnyConnection) =>
    setConfirm(isMcp(row) ? askMcpDisconnect(row, reload) : {
      title: `Disconnect ${row.name}?`,
      body: "dYna deletes the saved connection string. Your tables, notes, permissions and history stay here. You can reconnect later.",
      confirmLabel: "Disconnect",
      run: async () => {
        await disconnectConnector(row.id);
        reload();
      },
    });

  const askRemove = (row: AnyConnection) =>
    setConfirm(isMcp(row) ? askMcpRemove(row, reload) : {
      title: `Remove ${row.name}?`,
      body: "This deletes the connection, its saved tables, notes and permissions from dYna. Nothing in your database is changed. The history of past actions is kept.",
      confirmLabel: "Remove",
      run: async () => {
        await removeConnector(row.id);
        reload();
      },
    });

  const actionsFor = (row: AnyConnection): PopMenuItem[] => [
    ...(isMcp(row) && row.status !== "connected"
      ? [{ label: "Reconnect", onSelect: () => setMcpMode({ kind: "reconnect", connection: row }) }]
      : []),
    {
      label: "Refresh tools list",
      onSelect: () => void runRefresh(row),
      disabled: row.status === "disconnected",
    },
    {
      label: "Disconnect",
      onSelect: () => askDisconnect(row),
      disabled: row.status === "disconnected",
    },
    { label: "Remove", onSelect: () => askRemove(row) },
  ];

  const dialogs = (
    <>
      <ConnectModal
        mode={connectFor === null ? null : { kind: "create", provider: connectFor }}
        onClose={() => setConnectFor(null)}
        onConnected={(connection) => {
          reload();
          router.prefetch(`/connectors/${connection.id}`);
        }}
      />
      <McpModal
        mode={mcpMode}
        onClose={() => setMcpMode(null)}
        onConnected={(connection) => {
          reload();
          router.prefetch(connectorPath(connection));
        }}
      />
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
    </>
  );

  return (
    <PageShell
      dialogs={dialogs}
      phonePage={
        <PhoneConnectors
          loading={state.kind === "loading"}
          error={state.kind === "error" ? state.message : null}
          onRetry={reload}
          connections={connections}
          hasAny={state.kind === "ready" && state.rows.length > 0}
          popular={popular}
          query={query}
          onQuery={setQuery}
          notice={notice}
          actionsFor={actionsFor}
          onConnect={setConnectFor}
          onMcp={() => setMcpMode({ kind: "create" })}
        />
      }
    >
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[26px] font-semibold">Connectors</h1>
        <PopMenu label="Page actions" triggerClassName={DOTS} items={[{ label: "Refresh", onSelect: reload }]}>
          <Icon name="dots" size={18} />
        </PopMenu>
      </div>

      <div className="mt-5 flex items-center gap-2 text-[14px] max-lg:flex-wrap">
        <label className="flex h-[30px] min-w-0 flex-1 items-center gap-3 rounded-lg bg-card px-[13px] text-text-secondary max-lg:basis-full">
          <Icon name="search" size={15} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search"
            aria-label="Search connectors"
            className="min-w-0 flex-1 bg-transparent text-text outline-none placeholder:text-text-secondary placeholder:opacity-100"
          />
        </label>
        <div role="tablist" aria-label="Filter" className="flex h-[30px] shrink-0 rounded-lg bg-card">
          {FILTERS.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={filter === item.value}
              onClick={() => setFilter(item.value)}
              className={`ui-focus h-[30px] rounded-lg px-[13px] transition-colors duration-150 ${
                filter === item.value ? "bg-sel" : ""
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <PopMenu
          label="Filter connectors"
          triggerClassName={DOTS}
          items={FILTERS.map((item) => ({
            label: item.label,
            checked: filter === item.value,
            onSelect: () => setFilter(item.value),
          }))}
        >
          <Icon name="filter" size={18} />
        </PopMenu>
        <AddConnectorMenu
          triggerClassName="ui-btn ml-1.5"
          onDatabase={setConnectFor}
          onMcp={() => setMcpMode({ kind: "create" })}
        >
          Add
          <Icon name="chevronDown" size={14} />
        </AddConnectorMenu>
      </div>

      {notice !== null && (
        <div className="mt-4">
          {notice.tone === "ok" ? (
            <p role="status" className="text-[13px] text-ok">
              {notice.text}
            </p>
          ) : (
            <ErrorNote message={notice.text} />
          )}
        </div>
      )}

      <section aria-labelledby="your-connectors" aria-busy={state.kind === "loading"}>
        <SectionHead id="your-connectors" title="Your connectors" onShowAll={showAll} />
        {state.kind === "loading" && (
          <DelayedSkeleton>
            {[0, 1].map((row) => (
              <div key={row} className="flex gap-3.5">
                <Logo>
                  <Skeleton className="size-7 !rounded-[10px]" />
                </Logo>
                <div className={`${ROW} ${row === 0 ? "border-b" : ""}`}>
                  <div className="flex-1">
                    <Skeleton className="my-[2px] h-[13px] w-[90px]" />
                    <Skeleton className="mb-[2px] mt-[10px] h-3 w-[290px] max-w-full" />
                  </div>
                </div>
              </div>
            ))}
          </DelayedSkeleton>
        )}
        {state.kind === "error" && (
          <div className="mt-3">
            <ErrorNote message={state.message} onRetry={reload} />
          </div>
        )}
        {state.kind === "ready" && connections.length === 0 && (
          <p className="py-3.5 text-[13px] text-text-secondary">
            {needle.length > 0
              ? "No connectors match your search."
              : filter === "mcp"
                ? "No custom MCP yet. Press Add to connect your own server."
                : "No connectors yet. Pick a database below to connect it."}
          </p>
        )}
        {state.kind === "ready" && connections.length > 0 && (
          <ul className="ui-fade-in">
            {connections.map((row, index) => (
              <li key={row.id} className="flex gap-3.5">
                <Logo>
                  <ConnectorLogo row={row} size={28} />
                </Logo>
                <div className={`${ROW} ${index < connections.length - 1 ? "border-b" : ""}`}>
                  <Link
                    href={connectorPath(row)}
                    className="ui-focus min-w-0 flex-1 rounded-md"
                  >
                    <span className="flex items-center gap-2 text-[14px] font-medium">
                      <span className="truncate">{row.name}</span>
                      {row.status !== "connected" && (
                        <span className="-my-1 shrink-0 font-normal">
                          <StatusText status={row.status} />
                        </span>
                      )}
                    </span>
                    <span className="mt-1.5 block truncate text-[13px] text-text-secondary">
                      {connectionSubtitle(row)}
                    </span>
                  </Link>
                  <PopMenu
                    label={`Actions for ${row.name}`}
                    triggerClassName={DOTS}
                    width={190}
                    gap={27}
                    items={actionsFor(row)}
                  >
                    <Icon name="dots" size={18} />
                  </PopMenu>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {filter !== "mcp" && (
      <section aria-labelledby="popular-databases">
        <SectionHead id="popular-databases" title="Popular databases" onShowAll={showAll} />
        <div className="grid grid-cols-2 gap-x-10 max-lg:grid-cols-1">
          {popular.map((option, index) => (
            <button
              key={option.key}
              type="button"
              onClick={() => setConnectFor(option.key)}
              className="ui-focus flex gap-3.5 rounded-md text-left"
            >
              <Logo>
                <BrandLogo provider={option.key} size={28} />
              </Logo>
              <span
                className={`${ROW} ${
                  index < popular.length - (popular.length % 2 === 0 ? 2 : 1)
                    ? "border-b"
                    : index < popular.length - 1
                      ? "max-lg:border-b"
                      : ""
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-medium">{option.label}</span>
                  <span className="mt-1.5 block text-[13px] text-text-secondary">{option.blurb}</span>
                  <span className="mt-1.5 block text-[13px] text-text-secondary">
                    Connector · PostgreSQL
                  </span>
                </span>
              </span>
            </button>
          ))}
        </div>
      </section>
      )}
    </PageShell>
  );
}
