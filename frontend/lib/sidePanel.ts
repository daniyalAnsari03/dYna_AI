import { useSyncExternalStore } from "react";
import type { TaskFile } from "@/lib/types";

export type GalleryImage = { url: string; name: string };
/** All images of one table column, in the order of the rows. */
export type Gallery = {
  /** the same table gives the same key, also after it is drawn again */
  key: string;
  /** what the images are, for example "Categories" */
  group: string | null;
  images: readonly GalleryImage[];
};

/** What the panel on the right shows (a sheet on phones): one thing at a time. */
export type SidePanel =
  | { kind: "images"; gallery: Gallery; index: number }
  | { kind: "file"; file: TaskFile };

let current: SidePanel | null = null;
const listeners = new Set<() => void>();

function set(next: SidePanel | null): void {
  if (next === current) return;
  current = next;
  for (const listener of listeners) listener();
}

export function openImages(gallery: Gallery, index: number): void {
  set({ kind: "images", gallery, index });
}

export function openFile(file: TaskFile): void {
  set({ kind: "file", file });
}

/** Next or previous image; after the last one comes the first. */
export function stepImage(by: 1 | -1): void {
  if (current?.kind !== "images") return;
  const count = current.gallery.images.length;
  if (count < 2) return;
  set({ ...current, index: (current.index + by + count) % count });
}

export function closeSidePanel(): void {
  set(null);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSidePanel(): SidePanel | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}

/** Desktop width: the size of the design, and never more than half of the space. */
export function sidePanelWidth(kind: SidePanel["kind"], space: number): number {
  return Math.round(Math.min(kind === "images" ? 520 : 640, Math.max(space / 2, 360)));
}
