"use client";

import { useSyncExternalStore } from "react";
import { getMarketplaceStatus } from "./marketplaceApi";

/**
 * Marketplace pause switch, read from the backend (MARKETPLACE_ENABLED).
 * null = not known yet; the UI treats unknown and errors as paused, so the
 * Marketplace entry never flashes in while the switch is off.
 */
let enabled: boolean | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function load(): void {
  if (loading !== null) return;
  loading = getMarketplaceStatus()
    .then((status) => {
      enabled = status.enabled === true;
    })
    .catch(() => {
      enabled = false;
    })
    .finally(() => {
      for (const listener of listeners) listener();
    });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  load();
  return () => listeners.delete(listener);
}

export function useMarketplaceEnabled(): boolean | null {
  return useSyncExternalStore(
    subscribe,
    () => enabled,
    () => null,
  );
}
