"use client";

import Link from "@/components/ui/PageLink";
import { useState } from "react";
import { useShell } from "@/components/shell/shellContext";
import MobilePage, { RoundButton, SearchBar } from "@/components/shell/MobilePage";
import BrandLogo from "@/components/ui/BrandLogo";
import Icon from "@/components/ui/icons";
import PopMenu, { type PopMenuItem } from "@/components/ui/PopMenu";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import { PROVIDER_OPTIONS, type ProviderKey } from "@/lib/connectorsApi";
import { connectorPath, isMcp, type AnyConnection, type McpConnection } from "@/lib/mcpApi";
import AddConnectorMenu from "./AddConnectorMenu";
import ConnectorLogo from "./ConnectorLogo";
import McpPermissionsSheet from "./McpPermissionsSheet";
import { ErrorNote } from "./shared";

const ROW = "m-row !h-16 !gap-[15px]";
const LABEL = "mx-6 mb-[9px] text-[15px] text-text-secondary";
const GROUP = "m-group !mb-4";

type PhoneConnectorsProps = {
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  connections: AnyConnection[];
  hasAny: boolean;
  popular: (typeof PROVIDER_OPTIONS)[number][];
  query: string;
  onQuery: (value: string) => void;
  notice: { tone: "ok" | "error"; text: string } | null;
  actionsFor: (row: AnyConnection) => PopMenuItem[];
  onConnect: (provider: ProviderKey) => void;
  onMcp: () => void;
};

function subtitle(row: AnyConnection) {
  const label = isMcp(row) ? "Custom MCP" : row.provider_label;
  if (row.status === "connected") return label;
  return (
    <>
      {`${label} · `}
      <span className={row.status === "failed" ? "text-bad" : ""}>
        {row.status === "failed" ? "Connection failed" : "Disconnected"}
      </span>
    </>
  );
}

/** The Connectors page of a phone (docs/ui-final 50). */
export default function PhoneConnectors({
  loading,
  error,
  onRetry,
  connections,
  hasAny,
  popular,
  query,
  onQuery,
  notice,
  actionsFor,
  onConnect,
  onMcp,
}: PhoneConnectorsProps) {
  const { openDrawer } = useShell();
  const [searching, setSearching] = useState(false);
  const [tools, setTools] = useState<McpConnection | null>(null);
  // a list that came after the page fades in; one that was known comes with the page
  const [late, setLate] = useState(loading);
  const fade = late ? "ui-fade-in" : "";

  return (
    <MobilePage
      nav="connectors"
      bar={
        searching ? (
          <>
            <RoundButton icon="menu" label="Open sidebar" onClick={openDrawer} />
            <SearchBar
              closeLabel="Close search"
              onClose={() => {
                setSearching(false);
                onQuery("");
              }}
              autoFocus
              value={query}
              onChange={(event) => onQuery(event.target.value)}
              placeholder="Search"
              aria-label="Search connectors"
            />
          </>
        ) : (
          <>
            <RoundButton icon="menu" label="Open sidebar" onClick={openDrawer} />
            <span className="flex-1" />
            <RoundButton icon="search" label="Search connectors" onClick={() => setSearching(true)} />
            <AddConnectorMenu
              label="Add a connector"
              triggerClassName="ui-focus m-round is-main"
              onDatabase={onConnect}
              onMcp={onMcp}
            >
              <Icon name="plus" size={21} />
            </AddConnectorMenu>
          </>
        )
      }
    >
      <h1 className="mb-[18px] px-[17px] text-[27px] font-bold">Connectors</h1>
      {notice !== null && (
        <div className="mx-3 mb-4">
          {notice.tone === "ok" ? (
            <p role="status" className="px-3 text-[14px] text-ok">
              {notice.text}
            </p>
          ) : (
            <ErrorNote message={notice.text} />
          )}
        </div>
      )}
      <section aria-labelledby="your-connectors" aria-busy={loading}>
        <h2 id="your-connectors" className={LABEL}>
          Your connectors
        </h2>
        {loading ? (
          <DelayedSkeleton>
            <div className={GROUP}>
              {[0, 1].map((row) => (
                <div key={row} className={ROW}>
                  <Skeleton className="size-[27px]" />
                  <div>
                    <Skeleton className="h-3.5 w-[92px]" />
                    <Skeleton className="mt-2 h-3 w-[64px]" />
                  </div>
                </div>
              ))}
            </div>
          </DelayedSkeleton>
        ) : error !== null ? (
          <div className="mx-3 mb-4">
            <ErrorNote message={error} onRetry={onRetry} />
          </div>
        ) : connections.length === 0 ? (
          <p className="mx-6 mb-4 text-[14px] leading-[1.5] text-text-secondary">
            {hasAny
              ? "No connectors match your search."
              : "No connectors yet. Pick a database below to connect it."}
          </p>
        ) : (
          <ul className={`${GROUP} ${fade}`}>
            {connections.map((row) => (
              <li key={row.id} className={ROW}>
                <Link
                  href={connectorPath(row)}
                  onClick={(event) => {
                    // the tools of an own server open right here
                    if (!isMcp(row)) return;
                    event.preventDefault();
                    setTools(row);
                  }}
                  className="ui-focus flex h-full min-w-0 flex-1 items-center gap-[15px] rounded-md"
                >
                  <ConnectorLogo row={row} size={27} />
                  <span className="min-w-0">
                    <span className="block truncate">{row.name}</span>
                    <span className="mt-[3px] block truncate text-[13px] text-text-secondary">
                      {subtitle(row)}
                    </span>
                  </span>
                </Link>
                <PopMenu
                  label={`Actions for ${row.name}`}
                  triggerClassName="ui-focus relative shrink-0 rounded-md text-text-secondary before:absolute before:-inset-3"
                  width={190}
                  items={actionsFor(row)}
                >
                  <Icon name="dotsVertical" size={18} />
                </PopMenu>
              </li>
            ))}
          </ul>
        )}
      </section>
      {/* its place is known when the list above it is there, so it never moves */}
      <section aria-labelledby="popular-databases" className={loading ? "invisible" : fade}
        onAnimationEnd={() => setLate(false)}
      >
        <h2 id="popular-databases" className={LABEL}>
          Popular databases
        </h2>
        <div className={GROUP}>
          {popular.map((option) => (
            <button
              key={option.key}
              type="button"
              onClick={() => onConnect(option.key)}
              className={`ui-focus focus-visible:-outline-offset-2 ${ROW}`}
            >
              <BrandLogo provider={option.key} size={27} />
              <span className="min-w-0">
                <span className="block truncate">{option.label}</span>
                <span className="mt-[3px] block truncate text-[13px] text-text-secondary">
                  {option.blurb}
                </span>
              </span>
            </button>
          ))}
        </div>
      </section>
      <McpPermissionsSheet connection={tools} onClose={() => setTools(null)} />
    </MobilePage>
  );
}
