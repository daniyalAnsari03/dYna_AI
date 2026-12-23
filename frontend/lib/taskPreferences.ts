import { useSyncExternalStore } from "react";
import type { TaskListItem } from "@/lib/types";

export const TASK_PREFERENCES_STORAGE_KEY = "taskforce-task-preferences";

export type TaskPreferences = {
  pinned: string[];
  renamed: Record<string, string>;
  deleted: string[];
};

/** One chat of the history. `goal` is its name, whatever it comes from. */
export type DisplayTask = TaskListItem & {
  rootId?: string;
  /** first and newest question as they were asked */
  firstQuestion?: string;
  lastQuestion?: string;
  pinned: boolean;
  /** a locked chat, there only while the PIN is open */
  locked?: boolean;
};

const DEFAULT_PREFERENCES: TaskPreferences = {
  pinned: [],
  renamed: {},
  deleted: [],
};

function readStoredPreferences(): TaskPreferences {
  if (typeof window === "undefined") return DEFAULT_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(TASK_PREFERENCES_STORAGE_KEY);
    if (raw === null) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<TaskPreferences>;
    return {
      pinned: Array.isArray(parsed.pinned)
        ? parsed.pinned.filter((id): id is string => typeof id === "string")
        : [],
      renamed:
        parsed.renamed && typeof parsed.renamed === "object"
          ? Object.fromEntries(
              Object.entries(parsed.renamed).filter(
                (entry): entry is [string, string] =>
                  typeof entry[1] === "string" && entry[1].trim().length > 0,
              ),
            )
          : {},
      deleted: Array.isArray(parsed.deleted)
        ? parsed.deleted.filter((id): id is string => typeof id === "string")
        : [],
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

let snapshot = readStoredPreferences();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function applyPreferences(next: TaskPreferences): void {
  snapshot = next;
  emit();
}

function persist(next: TaskPreferences): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        TASK_PREFERENCES_STORAGE_KEY,
        JSON.stringify(next),
      );
    } catch {
      applyPreferences(next);
      return;
    }
  }
  applyPreferences(next);
}

function handleStorageEvent(event: StorageEvent): void {
  if (
    event.key !== null &&
    event.key !== TASK_PREFERENCES_STORAGE_KEY
  ) {
    return;
  }
  applyPreferences(readStoredPreferences());
}

function subscribe(listener: () => void): () => void {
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

function getSnapshot(): TaskPreferences {
  return snapshot;
}

function getServerSnapshot(): TaskPreferences {
  return DEFAULT_PREFERENCES;
}

export function useTaskPreferences(): TaskPreferences {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function toggleTaskPin(id: string): void {
  const pinned = snapshot.pinned.includes(id)
    ? snapshot.pinned.filter((item) => item !== id)
    : [id, ...snapshot.pinned];
  persist({ ...snapshot, pinned });
}

export function renameTask(id: string, name: string): void {
  const trimmed = name.trim();
  if (!trimmed) return;
  persist({
    ...snapshot,
    renamed: { ...snapshot.renamed, [id]: trimmed },
  });
}

export function hideTask(id: string): void {
  const renamed = { ...snapshot.renamed };
  delete renamed[id];
  persist({
    pinned: snapshot.pinned.filter((item) => item !== id),
    renamed,
    deleted: Array.from(new Set([...snapshot.deleted, id])),
  });
}

export function getDisplayTasks(
  tasks: TaskListItem[],
  preferences: TaskPreferences,
): DisplayTask[] {
  // History is returned newest first. Open the latest turn, but keep
  // the name of the first one: the user's own, the short one, or its prompt.
  const groups = new Map<string, DisplayTask>();
  for (const task of tasks) {
    const key = task.conversation_id ?? task.id;
    const latest: DisplayTask = groups.get(key) ?? { ...task, pinned: false, lastQuestion: task.goal };
    groups.set(key, { ...latest, rootId: task.id,
      firstQuestion: task.goal,
      goal: preferences.renamed[task.id] ?? (task.title || task.goal),
      pinned: preferences.pinned.includes(task.id) });
  }
  return [...groups.values()]
    .filter((task) => !preferences.deleted.includes(task.rootId ?? task.id))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));
}
