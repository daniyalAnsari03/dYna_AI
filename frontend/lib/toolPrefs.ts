import { TOOL_OPTIONS, type ToolName } from "@/components/chat/constants";

/**
 * Tool toggles and the email approval switch are user preferences, not
 * per-task state: they are read from localStorage, shared by every consumer
 * (sidebar, "+" menu, tools-needed card) and kept in sync across tabs.
 */
export type ToolPrefs = {
  tools: ToolName[];
  requireApproval: boolean;
};

export const TOOL_PREFS_STORAGE_KEY = "taskforce.tools.v1";

const TOOL_NAMES: readonly ToolName[] = TOOL_OPTIONS.map(
  (option) => option.name,
);

const DEFAULT_ON_TOOLS: readonly ToolName[] = ["Files", "Code", "Email"];

/**
 * Used for the server render and whenever nothing valid is stored:
 * Web search off, Files/Code/Email on, approval required.
 */
export const DEFAULT_TOOL_PREFS: ToolPrefs = {
  tools: [...DEFAULT_ON_TOOLS],
  requireApproval: true,
};

function isToolName(value: unknown): value is ToolName {
  return (
    typeof value === "string" &&
    TOOL_NAMES.some((name) => name === value)
  );
}

function parsePrefs(raw: string | null): ToolPrefs {
  if (raw === null) return DEFAULT_TOOL_PREFS;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return DEFAULT_TOOL_PREFS;
  }

  if (typeof parsed !== "object" || parsed === null) {
    return DEFAULT_TOOL_PREFS;
  }

  const record = parsed as Record<string, unknown>;
  const rawTools = record.tools;
  const rawApproval = record.requireApproval;

  if (!Array.isArray(rawTools) || typeof rawApproval !== "boolean") {
    return DEFAULT_TOOL_PREFS;
  }

  const entries: unknown[] = rawTools;
  const tools: ToolName[] = [];
  for (const entry of entries) {
    if (!isToolName(entry)) return DEFAULT_TOOL_PREFS;
    if (!tools.includes(entry)) tools.push(entry);
  }

  return { tools, requireApproval: rawApproval };
}

function readStoredPrefs(): ToolPrefs {
  if (typeof window === "undefined") return DEFAULT_TOOL_PREFS;
  try {
    return parsePrefs(window.localStorage.getItem(TOOL_PREFS_STORAGE_KEY));
  } catch {
    return DEFAULT_TOOL_PREFS;
  }
}

function samePrefs(a: ToolPrefs, b: ToolPrefs): boolean {
  return (
    a.requireApproval === b.requireApproval &&
    a.tools.length === b.tools.length &&
    a.tools.every((tool, index) => b.tools[index] === tool)
  );
}

// Read once when the client bundle loads (before the first client render) so
// the saved values are ready as early as possible. On the server this stays at
// the defaults, which is what the server render and hydration pass use.
let snapshot: ToolPrefs = readStoredPrefs();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function applyPrefs(next: ToolPrefs): void {
  if (samePrefs(snapshot, next)) return;
  snapshot = next;
  emit();
}

function persistPrefs(next: ToolPrefs): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        TOOL_PREFS_STORAGE_KEY,
        JSON.stringify(next),
      );
    } catch {
      // storage unavailable (private mode, quota, disabled): keep the
      // in-memory value for this session instead of failing the toggle
    }
  }
  applyPrefs(next);
}

function handleStorageEvent(event: StorageEvent): void {
  if (event.key !== null && event.key !== TOOL_PREFS_STORAGE_KEY) return;
  applyPrefs(
    event.key === null ? readStoredPrefs() : parsePrefs(event.newValue),
  );
}

export function subscribeToolPrefs(listener: () => void): () => void {
  if (listeners.size === 0) {
    // another tab may have changed the value while nothing was subscribed
    // (e.g. while another page of this app was open); React re-checks the
    // snapshot right after subscribing, so this is picked up without a flash
    applyPrefs(readStoredPrefs());
  }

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

export function getToolPrefsSnapshot(): ToolPrefs {
  return snapshot;
}

export function getServerToolPrefsSnapshot(): ToolPrefs {
  return DEFAULT_TOOL_PREFS;
}

export function toggleToolPref(name: ToolName): void {
  const enabled = snapshot.tools.includes(name);
  persistPrefs({
    tools: enabled
      ? snapshot.tools.filter((tool) => tool !== name)
      : [...snapshot.tools, name],
    requireApproval: snapshot.requireApproval,
  });
}

export function toggleApprovalPref(): void {
  persistPrefs({
    tools: snapshot.tools,
    requireApproval: !snapshot.requireApproval,
  });
}
