import { useSyncExternalStore } from "react";
import type { Product } from "./businessWork";

/** The one dialog of the business pages; every page and the phone's "+" open it here. */
export type BusinessDialogState =
  | { kind: "add" }
  | { kind: "form"; product: Product | null }
  | { kind: "product"; product: Product }
  | { kind: "stock"; product: Product }
  | { kind: "count"; product: Product }
  | { kind: "history"; product: Product }
  | { kind: "import" };

let shown: BusinessDialogState | null = null;
/** a short line after saving, "Saved. ..." */
let said: { id: number; text: string } | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useBusinessDialog = () => useSyncExternalStore(subscribe, () => shown, () => null);
export const useSaid = () => useSyncExternalStore(subscribe, () => said, () => null);

export function openDialog(next: BusinessDialogState): void {
  shown = next;
  tell();
}
export function closeDialog(): void {
  shown = null;
  tell();
}

export function say(text: string): void {
  clearTimeout(timer);
  said = { id: (said?.id ?? 0) + 1, text };
  timer = setTimeout(() => {
    said = null;
    tell();
  }, 5000);
  tell();
}
