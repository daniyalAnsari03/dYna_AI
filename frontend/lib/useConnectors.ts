"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { getEngine } from "./engine";
import { getDisabledConnectors, setConnectorSwitch, setOnlyConnector, useDisabledConnectors } from "./connectorPrefs";
import { isMcp, listAllConnectors, type AnyConnection } from "./mcpApi";

/** The user's connections, shared by the "+" menu and the Connectors page. */
type State = { rows: AnyConnection[]; loaded: boolean };

const EMPTY: State = { rows: [], loaded: false };
let state: State = EMPTY;
let request: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: State): void {
  state = next;
  for (const listener of listeners) listener();
}

export function rememberConnectors(rows: AnyConnection[]): void {
  set({ rows, loaded: true });
}

/** The list as it is known already, or null before it came for the first time. */
export function knownConnectors(): AnyConnection[] | null {
  return state.loaded ? state.rows : null;
}

export function forgetConnectors(): void {
  set(EMPTY);
}

export function refreshConnectors(): Promise<void> {
  if (getEngine() !== "ts") return Promise.resolve();
  request ??= listAllConnectors()
    .then((rows) => set({ rows, loaded: true }))
    .catch(() => {
      // the menu keeps the last known list; the Connectors page shows errors
    })
    .finally(() => {
      request = null;
    });
  return request;
}

const databaseIds = (rows: readonly AnyConnection[]) =>
  rows.filter((row) => !isMcp(row)).map((row) => row.id);

/** "Try in chat": this connection on; of the databases only one is on. */
export function switchToConnector(id: string): void {
  const apply = () => {
    const row = state.rows.find((item) => item.id === id);
    if (row === undefined || isMcp(row)) setConnectorSwitch(id, true);
    else setOnlyConnector(id, databaseIds(state.rows));
  };
  apply();
  if (!state.rows.some((row) => row.id === id)) void refreshConnectors().then(apply);
}

/** Names of the connectors the next question may use, as far as they are known. */
export function connectorsOn(): string[] {
  const disabled = getDisabledConnectors();
  return state.rows
    .filter((row) => row.status === "connected" && !disabled.includes(row.id))
    .map((row) => row.name);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useConnectorSwitches(active: boolean) {
  const { rows, loaded } = useSyncExternalStore(
    subscribe,
    () => state,
    () => EMPTY,
  );
  const disabled = useDisabledConnectors();

  useEffect(() => {
    if (active) void refreshConnectors();
  }, [active]);

  // Own MCP servers can be on together; each has its own switch.
  // One question uses one database: the newest connection that is on (the
  // backend picks the same one), so at most one switch is ever shown as on.
  const usable = rows.filter((row) => row.status === "connected");
  const activeId = usable.find((row) => !isMcp(row) && !disabled.includes(row.id))?.id ?? null;

  const isOn = (row: AnyConnection) =>
    isMcp(row) ? row.status === "connected" && !disabled.includes(row.id) : row.id === activeId;

  const toggle = useCallback(
    (row: AnyConnection) => {
      if (isMcp(row)) setConnectorSwitch(row.id, disabled.includes(row.id));
      else setOnlyConnector(row.id === activeId ? null : row.id, databaseIds(rows));
    },
    [activeId, disabled, rows],
  );

  return { rows, loaded, isOn, toggle };
}
