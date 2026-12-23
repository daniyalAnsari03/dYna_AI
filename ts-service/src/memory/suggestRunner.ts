import type { MemoryRepository } from "./repository.js";
import { normalizeSuggestionText, extractSuggestions } from "./suggest.js";
import { checkSensitiveText } from "./sensitive.js";

export const MAX_PENDING_SUGGESTIONS = 20;

export type SuggestionDeps = {
  memory: Pick<
    MemoryRepository,
    "getSettings" | "listMemories" | "createMemory"
  >;
};

let configuredDeps: SuggestionDeps | undefined;

export function configureSuggestionRunner(deps: SuggestionDeps): void {
  configuredDeps = deps;
}

/**
 * Creates at most three pending, user-scoped suggestions for one task.
 * Every failure is swallowed: memory suggestions must never fail or delay a
 * task, and callers only need the number of rows actually created.
 */
export async function createSuggestionsForTask(
  userId: string,
  taskId: string,
  goal: string,
  deps: SuggestionDeps | undefined = configuredDeps,
): Promise<number> {
  if (deps === undefined) {
    return 0;
  }
  let created = 0;
  try {
    const candidates = extractSuggestions(goal);
    if (candidates.length === 0) {
      return created;
    }

    const settings = await deps.memory.getSettings(userId);
    if (!settings.enabled) {
      return created;
    }
    const allowed = new Set(settings.allowed_categories);
    const allowedCandidates = candidates.filter((item) => allowed.has(item.category));
    if (allowedCandidates.length === 0) {
      return created;
    }

    const existing = await deps.memory.listMemories(userId);
    let pending = 0;
    const known = new Set<string>();
    for (const row of existing) {
      if (row.status === "pending") {
        pending += 1;
      }
      if (row.status === "pending" || row.status === "active") {
        known.add(normalizeSuggestionText(row.content));
      }
    }

    for (const candidate of allowedCandidates) {
      if (pending + created >= MAX_PENDING_SUGGESTIONS) {
        break;
      }
      const normalized = normalizeSuggestionText(candidate.content);
      if (known.has(normalized) || !checkSensitiveText(candidate.content).ok) {
        continue;
      }
      await deps.memory.createMemory({
        user_id: userId,
        category: candidate.category,
        applies_when: candidate.applies_when,
        content: candidate.content,
        status: "pending",
        source: "suggested",
        source_task_id: taskId,
      });
      known.add(normalized);
      created += 1;
    }
  } catch {
    return created;
  }
  return created;
}
