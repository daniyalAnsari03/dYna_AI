"use client";

import { Bot, CheckCheck, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import PageShell from "@/components/chat/PageShell";
import Switch from "@/components/ui/Switch";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import SectionLayout, {
  resolveSectionId,
  type SectionLayoutItem,
} from "@/components/layout/SectionLayout";
import { friendlyErrorMessage, isApiError } from "@/lib/api";
import {
  installMarketplaceAgent,
  listInstalledAgents,
  listMarketplaceAgents,
  removeMarketplaceInstall,
  updateMarketplaceInstall,
  type CatalogAgent,
  type InstalledAgent,
  type MarketplaceCategory,
} from "@/lib/marketplaceApi";
import AgentDetailModal from "./AgentDetailModal";
import CustomInstructionsModal from "./CustomInstructionsModal";

type SectionId = "catalog" | "installed";

const SECTIONS: SectionLayoutItem[] = [
  { id: "catalog", label: "Browse", icon: Bot },
  { id: "installed", label: "Installed", icon: CheckCheck },
];

const EMPTY_CATALOG: CatalogAgent[] = [];
const EMPTY_INSTALLED: InstalledAgent[] = [];

type ViewState<T> =
  | { kind: "loading" }
  | { kind: "ready"; data: T }
  | { kind: "error"; message: string };

type Loaded<T> = {
  attempt: number;
  data: T;
  error: string | null;
};

type ActionError = { key: string; message: string };

function messageFor(reason: unknown): string {
  if (isApiError(reason) && reason.status === 409) {
    return "This agent is already in your workspace.";
  }
  return friendlyErrorMessage(reason);
}

function byName<T extends { name: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.name.localeCompare(b.name));
}

function chipClass(active: boolean): string {
  return `min-h-9 rounded-full border-[0.5px] px-3 text-[12px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue motion-reduce:transition-none ${
    active
      ? "border-border-strong bg-chip-bg text-chip-text"
      : "border-border text-text-secondary hover:bg-hover-fill hover:text-text-heading"
  }`;
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="rounded-xl border-[0.5px] border-amber-divider bg-amber-bg px-4 py-[14px]"
    >
      <p className="text-sm text-amber-text">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 min-h-11 rounded-[10px] border-[0.5px] border-border-strong px-3.5 py-2 text-text-secondary transition-colors hover:bg-hover-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
      >
        Retry
      </button>
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="rounded-xl border-[0.5px] border-border bg-bg/40 px-4 py-[14px]">
      <p className="text-sm text-text-secondary">{message}</p>
    </div>
  );
}

function CatalogLoading() {
  return (
    <DelayedSkeleton>
      <div
        className="grid grid-cols-1 gap-5 md:grid-cols-[repeat(auto-fill,minmax(300px,1fr))]"
      >
        {[0, 1, 2, 3, 4, 5].map((row) => (
          <div
            key={row}
            className="flex h-full flex-col rounded-xl border-[0.5px] border-border bg-card p-5"
          >
            <Skeleton className="h-4 w-[55%]" />
            <Skeleton className="mt-3 h-3 w-full" />
            <Skeleton className="mt-2 h-3 w-[80%]" />
            <div className="mt-auto border-t-[0.5px] border-border pt-4">
              <Skeleton className="h-6 w-[60%]" />
            </div>
          </div>
        ))}
      </div>
    </DelayedSkeleton>
  );
}

function InstalledLoading() {
  return (
    <DelayedSkeleton>
      <div className="space-y-3">
        {[0, 1, 2].map((row) => (
          <div
            key={row}
            className="rounded-xl border-[0.5px] border-border bg-bg/40 p-4"
          >
            <Skeleton className="h-4 w-[40%]" />
            <Skeleton className="mt-3 h-3 w-[75%]" />
            <Skeleton className="mt-4 h-9 w-[45%]" />
          </div>
        ))}
      </div>
    </DelayedSkeleton>
  );
}

function SwitchRow({
  label,
  checked,
  disabled,
  onToggle,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onToggle}
      disabled={disabled}
      className="flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-[12px] text-text-secondary transition-colors hover:bg-hover-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue disabled:pointer-events-none disabled:opacity-50"
    >
      <span>{checked ? "Enabled" : "Disabled"}</span>
      <Switch on={checked} />
    </button>
  );
}

export default function MarketplacePage() {
  const [activeSection, setActiveSection] = useState<SectionId>(
    () => resolveSectionId(SECTIONS, null) as SectionId,
  );
  const [catalogLoad, setCatalogLoad] = useState<Loaded<CatalogAgent[]> | null>(null);
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [installedLoad, setInstalledLoad] = useState<Loaded<InstalledAgent[]> | null>(null);
  const [installedAttempt, setInstalledAttempt] = useState(0);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<MarketplaceCategory | "All">("All");
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const [instructionsKey, setInstructionsKey] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ActionError | null>(null);
  const [confirmKey, setConfirmKey] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void listMarketplaceAgents({}, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) {
          setCatalogLoad({ attempt: catalogAttempt, data: rows, error: null });
        }
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setCatalogLoad({
            attempt: catalogAttempt,
            data: [],
            error: messageFor(reason),
          });
        }
      });
    return () => controller.abort();
  }, [catalogAttempt]);

  useEffect(() => {
    const controller = new AbortController();
    void listInstalledAgents(controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) {
          setInstalledLoad({ attempt: installedAttempt, data: rows, error: null });
        }
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setInstalledLoad({
            attempt: installedAttempt,
            data: [],
            error: messageFor(reason),
          });
        }
      });
    return () => controller.abort();
  }, [installedAttempt]);

  const catalogState: ViewState<CatalogAgent[]> =
    catalogLoad?.attempt === catalogAttempt
      ? catalogLoad.error !== null
        ? { kind: "error", message: catalogLoad.error }
        : { kind: "ready", data: catalogLoad.data }
      : { kind: "loading" };

  const installedState: ViewState<InstalledAgent[]> =
    installedLoad?.attempt === installedAttempt
      ? installedLoad.error !== null
        ? { kind: "error", message: installedLoad.error }
        : { kind: "ready", data: installedLoad.data }
      : { kind: "loading" };

  const catalogRows = catalogState.kind === "ready" ? catalogState.data : EMPTY_CATALOG;
  const installedRows = installedState.kind === "ready" ? installedState.data : EMPTY_INSTALLED;
  const installedKeys = useMemo(
    () => new Set(installedRows.map((row) => row.key)),
    [installedRows],
  );
  const categories = useMemo(
    () =>
      Array.from(new Set(catalogRows.map((agent) => agent.category))).sort((a, b) =>
        a.localeCompare(b),
      ),
    [catalogRows],
  );
  const normalizedSearch = search.trim().toLowerCase();
  const visibleCatalog = useMemo(
    () =>
      catalogRows.filter((agent) => {
        const matchesCategory = category === "All" || agent.category === category;
        const matchesSearch =
          normalizedSearch.length === 0 ||
          [agent.name, agent.key, agent.category, agent.description].some((value) =>
            value.toLowerCase().includes(normalizedSearch),
          );
        return matchesCategory && matchesSearch;
      }),
    [catalogRows, category, normalizedSearch],
  );
  const sections = useMemo(
    () =>
      SECTIONS.map((section) =>
        section.id === "installed"
          ? { ...section, badge: installedRows.length }
          : section,
      ),
    [installedRows.length],
  );
  const instructionsAgent =
    instructionsKey === null
      ? null
      : installedRows.find((row) => row.key === instructionsKey) ?? null;
  const detailInstalled = detailKey !== null && installedKeys.has(detailKey);

  const replaceInstalled = useCallback(
    (row: InstalledAgent) => {
      setInstalledLoad((previous) => {
        const current =
          previous?.attempt === installedAttempt ? previous.data : EMPTY_INSTALLED;
        return {
          attempt: installedAttempt,
          data: byName([...current.filter((item) => item.key !== row.key), row]),
          error: null,
        };
      });
    },
    [installedAttempt],
  );

  const handleInstall = useCallback(
    async (key: string) => {
      if (busyKey !== null) return;
      setBusyKey(key);
      setActionError(null);
      try {
        const row = await installMarketplaceAgent(key);
        replaceInstalled(row);
        setDetailKey(null);
      } catch (reason: unknown) {
        setActionError({ key, message: messageFor(reason) });
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey, replaceInstalled],
  );

  const handleToggle = useCallback(
    async (row: InstalledAgent, enabled: boolean) => {
      if (busyKey !== null) return;
      setBusyKey(row.key);
      setActionError(null);
      try {
        replaceInstalled(await updateMarketplaceInstall(row.key, { enabled }));
      } catch (reason: unknown) {
        setActionError({ key: row.key, message: messageFor(reason) });
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey, replaceInstalled],
  );

  const handleSaveInstructions = useCallback(
    async (key: string, text: string) => {
      if (busyKey !== null) return;
      setBusyKey(key);
      setActionError(null);
      const trimmed = text.trim();
      try {
        replaceInstalled(
          await updateMarketplaceInstall(key, {
            custom_instructions: trimmed.length > 0 ? trimmed : null,
          }),
        );
        setInstructionsKey(null);
      } catch (reason: unknown) {
        setActionError({ key, message: messageFor(reason) });
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey, replaceInstalled],
  );

  const handleRemove = useCallback(
    async (key: string) => {
      if (busyKey !== null) return;
      setBusyKey(key);
      setActionError(null);
      try {
        await removeMarketplaceInstall(key);
        setInstalledLoad((previous) => {
          const current =
            previous?.attempt === installedAttempt ? previous.data : EMPTY_INSTALLED;
          return {
            attempt: installedAttempt,
            data: current.filter((row) => row.key !== key),
            error: null,
          };
        });
        setConfirmKey(null);
      } catch (reason: unknown) {
        setActionError({ key, message: messageFor(reason) });
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey, installedAttempt],
  );

  const openDetail = useCallback((key: string) => {
    setActionError(null);
    setConfirmKey(null);
    setDetailKey(key);
  }, []);

  const openInstructions = useCallback((key: string) => {
    setActionError(null);
    setConfirmKey(null);
    setInstructionsKey(key);
  }, []);

  const handleSectionChange = useCallback((id: string) => {
    setActiveSection(resolveSectionId(SECTIONS, id) as SectionId);
  }, []);

  return (
    <PageShell>
      <SectionLayout
        title="AI Marketplace"
        subtitle="Browse curated specialists and add them to your workspace."
        sections={sections}
        activeId={activeSection}
        onChange={handleSectionChange}
        panelTitle={sections.find((section) => section.id === activeSection)?.label}
        panelActions={
          activeSection === "catalog" && catalogState.kind === "ready" ? (
            <span className="text-[12px] text-text-muted">
              {`${visibleCatalog.length} shown`}
            </span>
          ) : null
        }
      >
        {activeSection === "catalog" ? (
          <div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative w-full sm:max-w-[320px]">
                <Search
                  size={16}
                  strokeWidth={1.6}
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-faint"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  aria-label="Search marketplace agents"
                  placeholder="Search agents"
                  className="min-h-11 w-full rounded-[10px] border-[0.5px] border-border bg-bg/40 py-2 pl-9 pr-3 text-[13px] text-text placeholder:text-text-faint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
                />
              </div>
            </div>

            <div
              role="group"
              aria-label="Filter by category"
              className="mt-4 flex flex-wrap gap-2"
            >
              <button type="button" onClick={() => setCategory("All")} className={chipClass(category === "All")}>
                All
              </button>
              {categories.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setCategory(item)}
                  className={chipClass(category === item)}
                >
                  {item}
                </button>
              ))}
            </div>

            <div className="mt-5">
              {catalogState.kind === "loading" ? (
                <CatalogLoading />
              ) : catalogState.kind === "error" ? (
                <ErrorState
                  message={catalogState.message}
                  onRetry={() => setCatalogAttempt((value) => value + 1)}
                />
              ) : visibleCatalog.length === 0 ? (
                <EmptyState
                  message={
                    normalizedSearch.length > 0 || category !== "All"
                      ? "No marketplace agents match your search or category."
                      : "No marketplace agents are available yet."
                  }
                />
              ) : (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-[repeat(auto-fill,minmax(300px,1fr))]">
                  {visibleCatalog.map((agent) => (
                    <button
                      key={agent.key}
                      type="button"
                      onClick={() => openDetail(agent.key)}
                      className="flex h-full w-full flex-col rounded-xl border-[0.5px] border-border bg-card p-5 text-left transition-colors hover:bg-hover-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="min-w-0 text-[15px] font-semibold leading-snug text-text-heading">
                          {agent.name}
                        </h3>
                        {installedKeys.has(agent.key) ? (
                          <span className="shrink-0 rounded-md bg-successBg px-2 py-1 text-[10px] text-green">
                            Installed
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1.5 text-[11px] uppercase tracking-[0.06em] text-text-faint">
                        {agent.category}
                      </p>
                      <p className="mt-3 text-[13px] leading-relaxed text-text-secondary">
                        {agent.description}
                      </p>
                      <div className="mt-auto border-t-[0.5px] border-border pt-4">
                        <div className="flex w-full gap-2 overflow-x-auto whitespace-nowrap">
                          {agent.allowed_tools.map((tool) => (
                            <span
                              key={tool}
                              className="shrink-0 rounded-md bg-chip-bg px-2 py-1 text-[11px] text-chip-text"
                            >
                              {tool}
                            </span>
                          ))}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div>
            {installedState.kind === "loading" ? (
              <InstalledLoading />
            ) : installedState.kind === "error" ? (
              <ErrorState
                message={installedState.message}
                onRetry={() => setInstalledAttempt((value) => value + 1)}
              />
            ) : installedRows.length === 0 ? (
              <EmptyState message="No agents are installed yet. Browse the catalog to add one." />
            ) : (
              <div className="space-y-3">
                {installedRows.map((row) => (
                  <article
                    key={row.key}
                    className="rounded-xl border-[0.5px] border-border bg-bg/40 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="text-[15px] font-semibold leading-snug text-text-heading">
                          {row.name}
                        </h3>
                        <p className="mt-1 text-[12px] text-text-faint">
                          {`${row.category} · Installed v${row.installed_version}${
                            row.stale ? ` · Catalog v${row.catalog_version}` : ""
                          }`}
                        </p>
                      </div>
                      <SwitchRow
                        label={`${row.enabled ? "Disable" : "Enable"} ${row.name}`}
                        checked={row.enabled}
                        disabled={busyKey !== null}
                        onToggle={() => void handleToggle(row, !row.enabled)}
                      />
                    </div>

                    {row.stale ? (
                      <p className="mt-3 rounded-lg border-[0.5px] border-amber-divider bg-amber-bg px-3 py-2 text-[12px] text-amber-text">
                        A newer catalog version is available.
                      </p>
                    ) : null}

                    <p className="mt-3 line-clamp-2 text-[12px] leading-relaxed text-text-secondary">
                      {row.custom_instructions ?? "No custom instructions yet."}
                    </p>

                    {actionError?.key === row.key ? (
                      <p
                        role="alert"
                        className="mt-3 rounded-lg border-[0.5px] border-amber-divider bg-amber-bg px-3 py-2 text-[12px] text-amber-text"
                      >
                        {actionError.message}
                      </p>
                    ) : null}

                    {confirmKey === row.key ? (
                      <div
                        role="alert"
                        className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border-[0.5px] border-amber-divider bg-amber-bg px-3 py-2.5"
                      >
                        <span className="min-w-0 flex-1 text-[12px] text-amber-text">
                          {`Remove ${row.name} from your workspace?`}
                        </span>
                        <button
                          type="button"
                          onClick={() => setConfirmKey(null)}
                          className="min-h-11 rounded-[10px] border-[0.5px] border-border-strong px-3.5 py-2 text-[12px] text-text-secondary transition-colors hover:bg-hover-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleRemove(row.key)}
                          className="min-h-11 rounded-[10px] bg-blue px-3.5 py-2 text-[12px] text-btn-text transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
                        >
                          {busyKey === row.key ? "Removing…" : "Confirm remove"}
                        </button>
                      </div>
                    ) : (
                      <div className="mt-4 flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => openInstructions(row.key)}
                          className="min-h-11 rounded-[10px] border-[0.5px] border-border-strong px-3.5 py-2 text-[12px] text-text-secondary transition-colors hover:bg-hover-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Edit instructions
                        </button>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => {
                            setActionError(null);
                            setConfirmKey(row.key);
                          }}
                          className="min-h-11 rounded-[10px] border-[0.5px] border-border px-3.5 py-2 text-[12px] text-text-secondary transition-colors hover:bg-hover-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </SectionLayout>

      <AgentDetailModal
        key={detailKey ?? "closed"}
        agentKey={detailKey}
        installed={detailInstalled}
        busy={busyKey !== null}
        installError={
          actionError !== null && actionError.key === detailKey
            ? actionError.message
            : null
        }
        onClose={() => setDetailKey(null)}
        onInstall={(key) => void handleInstall(key)}
      />
      <CustomInstructionsModal
        agent={instructionsAgent}
        busy={instructionsKey !== null && busyKey === instructionsKey}
        error={
          actionError !== null && actionError.key === instructionsKey
            ? actionError.message
            : null
        }
        onClose={() => setInstructionsKey(null)}
        onSave={(text) => {
          if (instructionsKey !== null) void handleSaveInstructions(instructionsKey, text);
        }}
      />
    </PageShell>
  );
}
