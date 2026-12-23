"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { listConnectors, type Connection } from "./connectorsApi";
import { getEngine } from "./engine";
import { setOnlyConnector, useDisabledConnectors } from "./connectorPrefs";

/** The user's connections, shared by the "+" menu and the Connectors page. */
type State = { rows: Connection[]; loaded: boolean };

const EMPTY: State = { rows: [], loaded: false };
let state: State = EMPTY;
let request: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: State): void {
  state = next;
  for (const listener of listeners) listener();
}

export function rememberConnectors(rows: Connection[]): void {
  set({ rows, loaded: true });
}

export function forgetConnectors(): void {
  set(EMPTY);
}

export function refreshConnectors(): Promise<void> {
  if (getEngine() !== "ts") return Promise.resolve();
  request ??= listConnectors()
    .then((rows) => set({ rows, loaded: true }))
    .catch(() => {
      // the menu keeps the last known list; the Connectors page shows errors
    })
    .finally(() => {
      request = null;
    });
  return request;
}

/** "Try in chat": this connection on, the others off. */
export function switchToConnector(id: string): void {
  const apply = () => setOnlyConnector(id, state.rows.map((row) => row.id));
  apply();
  if (!state.rows.some((row) => row.id === id)) void refreshConnectors().then(apply);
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

  // One question uses one database: the newest connection that is on (the
  // backend picks the same one), so at most one switch is ever shown as on.
  const usable = rows.filter((row) => row.status === "connected");
  const activeId = usable.find((row) => !disabled.includes(row.id))?.id ?? null;

  const toggle = useCallback(
    (id: string) => {
      setOnlyConnector(
        id === activeId ? null : id,
        rows.map((row) => row.id),
      );
    },
    [activeId, rows],
  );

  return { rows, loaded, activeId, toggle };
}
