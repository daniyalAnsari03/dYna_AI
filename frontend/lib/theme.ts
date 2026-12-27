"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

import { tellAppTheme } from "./nativeApp";

export type Theme = "dark" | "light";

export const THEME_STORAGE_KEY = "taskforce-theme";

const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

export function readStoredTheme(): Theme {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return stored === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  tellAppTheme(theme);
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // localStorage can be unavailable; the DOM still switches so the
    // toggle keeps working for the current page view.
  }
  notify();
}

function getSnapshot(): Theme {
  return document.documentElement.dataset.theme === "light"
    ? "light"
    : "dark";
}

function getServerSnapshot(): Theme {
  return "dark";
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
    const theme = readStoredTheme();
    if (document.documentElement.dataset.theme !== theme) {
      document.documentElement.dataset.theme = theme;
      notify();
    }
  };

  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useTheme() {
  const theme = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  // React Strict Mode resets <html> attributes in development, which drops
  // the value the inline script applied before paint. Restore it on mount.
  useEffect(() => {
    const stored = readStoredTheme();
    if (document.documentElement.dataset.theme !== stored) {
      document.documentElement.dataset.theme = stored;
      notify();
    }
  }, []);

  const toggleTheme = useCallback(() => {
    applyTheme(getSnapshot() === "light" ? "dark" : "light");
  }, []);

  return { theme, toggleTheme };
}
