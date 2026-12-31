import { useSyncExternalStore } from "react";

/**
 * The popups opened from the login row (and Search). They open over the page
 * the user is on, so this is a small shared store instead of a route. The old
 * addresses (/costs, /employees, ...) still work: they open the same popup.
 */
export type PanelName =
  | "employees"
  | "analytics"
  | "costs"
  | "approvals"
  | "settings"
  | "search";

export type OpenPanel = {
  name: PanelName;
  section: string | null;
  /** phones: the page its back button leads to; null closes it */
  back: PanelName | null;
};

const NAMES: readonly PanelName[] = ["employees", "analytics", "costs", "approvals", "settings", "search"];

let current: OpenPanel | null = null;
const listeners = new Set<() => void>();

function set(next: OpenPanel | null): void {
  if (current?.name === next?.name && current?.section === next?.section && current?.back === next?.back) return;
  current = next;
  for (const listener of listeners) listener();
}

// The drawer of a phone. It stays open until the page chosen in it is there, so the page before is never seen again.
let drawer = false;
function setDrawer(open: boolean): void {
  if (drawer === open) return;
  drawer = open;
  for (const listener of listeners) listener();
}
export const openDrawer = (): void => setDrawer(true);
export const closeDrawer = (): void => setDrawer(false);
export function useDrawer(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => drawer,
    () => false,
  );
}

/** Where the back button of a phone leads inside the open page, before it leaves that page. */
let innerBack: (() => void) | null = null;
export function setInnerBack(run: (() => void) | null): void {
  innerBack = run;
}
/** True when the open page went one step back in itself. */
export function wentBackInside(): boolean {
  if (innerBack === null) return false;
  innerBack();
  return true;
}

/** `section` is the tab to start on, for example "pending-suggestions". */
export function openPanel(
  name: PanelName,
  section: string | null = null,
  back: PanelName | null = null,
): void {
  set({ name, section, back });
}

export function closePanel(): void {
  set(null);
}

export function panelNamed(value: string | null): PanelName | null {
  return NAMES.find((name) => name === value) ?? null;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePanel(): OpenPanel | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}
