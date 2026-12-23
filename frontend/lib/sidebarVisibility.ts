import { useSyncExternalStore } from "react";

export const SIDEBAR_VISIBILITY_STORAGE_KEY = "taskforce-sidebar-visible";

const DEFAULT_VISIBLE = true;

function readStoredVisibility(): boolean {
  if (typeof window === "undefined") return DEFAULT_VISIBLE;
  try {
    const stored = window.localStorage.getItem(SIDEBAR_VISIBILITY_STORAGE_KEY);
    if (stored === null) return DEFAULT_VISIBLE;
    return stored === "true";
  } catch {
    return DEFAULT_VISIBLE;
  }
}

let snapshot = readStoredVisibility();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function applyVisibility(next: boolean): void {
  if (snapshot === next) return;
  snapshot = next;
  emit();
}

function persistVisibility(next: boolean): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        SIDEBAR_VISIBILITY_STORAGE_KEY,
        String(next),
      );
    } catch {
      applyVisibility(next);
      return;
    }
  }
  applyVisibility(next);
}

function handleStorageEvent(event: StorageEvent): void {
  if (
    event.key !== null &&
    event.key !== SIDEBAR_VISIBILITY_STORAGE_KEY
  ) {
    return;
  }
  applyVisibility(
    event.key === null ? readStoredVisibility() : event.newValue === "true",
  );
}

export function subscribeSidebarVisibility(listener: () => void): () => void {
  if (listeners.size === 0) applyVisibility(readStoredVisibility());

  listeners.add(listener);

  if (listeners.size === 1 && typeof window !== "undefined") {
    window.addEventListener("storage", handleStorageEvent);
  }

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorageEvent);
    }
  };
}

export function getSidebarVisibilitySnapshot(): boolean {
  return snapshot;
}

export function getServerSidebarVisibilitySnapshot(): boolean {
  return DEFAULT_VISIBLE;
}

export function setSidebarVisible(visible: boolean): void {
  persistVisibility(visible);
}

export function useSidebarVisibility(): boolean {
  return useSyncExternalStore(
    subscribeSidebarVisibility,
    getSidebarVisibilitySnapshot,
    getServerSidebarVisibilitySnapshot,
  );
}
