import { useSyncExternalStore } from "react";

/**
 * The connector switches of the "+" menu. Off means "dYna does not use this
 * connection": it stays connected and saved. Only the ids that are switched
 * off are stored, so a new connection starts switched on.
 */
export const CONNECTOR_PREFS_STORAGE_KEY = "dyna.connectors.off.v1";

const EMPTY: readonly string[] = [];
const MAX_IDS = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parse(raw: string | null): readonly string[] {
  if (raw === null) return EMPTY;
  try {
    const value = JSON.parse(raw) as unknown;
    if (!Array.isArray(value)) return EMPTY;
    const ids = value.filter((id): id is string => typeof id === "string" && UUID.test(id));
    return ids.length === 0 ? EMPTY : ids.slice(0, MAX_IDS);
  } catch {
    return EMPTY;
  }
}

function read(): readonly string[] {
  if (typeof window === "undefined") return EMPTY;
  try {
    return parse(window.localStorage.getItem(CONNECTOR_PREFS_STORAGE_KEY));
  } catch {
    return EMPTY;
  }
}

let snapshot: readonly string[] = read();
const listeners = new Set<() => void>();

function apply(next: readonly string[]): void {
  if (next.length === snapshot.length && next.every((id, index) => id === snapshot[index])) return;
  snapshot = next;
  for (const listener of listeners) listener();
}

function onStorage(event: StorageEvent): void {
  if (event.key === null || event.key === CONNECTOR_PREFS_STORAGE_KEY) apply(read());
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    apply(read());
    window.addEventListener("storage", onStorage);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

export function useDisabledConnectors(): readonly string[] {
  return useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => EMPTY,
  );
}

export function getDisabledConnectors(): readonly string[] {
  return snapshot;
}

function save(next: readonly string[]): void {
  try {
    window.localStorage.setItem(CONNECTOR_PREFS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // storage unavailable: the switch still works until the page closes
  }
  apply(next);
}

/** Switches one connection on or off and leaves all others as they are. */
export function setConnectorSwitch(id: string, on: boolean): void {
  const others = snapshot.filter((item) => item !== id);
  save(on ? others : [id, ...others].slice(0, MAX_IDS));
}

/**
 * Switches one connection on and the other known ones off; null switches all
 * of them off. Ids that are not in `known` keep their state.
 */
export function setOnlyConnector(id: string | null, known: readonly string[]): void {
  const next = [
    ...known.filter((item) => item !== id),
    ...snapshot.filter((item) => item !== id && !known.includes(item)),
  ].slice(0, MAX_IDS);
  save(next);
}
