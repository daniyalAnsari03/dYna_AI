import type { TaskDetail } from "@/lib/types";

/**
 * Finished turns that were already loaded, so asking a follow-up question or
 * opening a chat again shows the older messages at once instead of loading
 * them again. Cleared on log out.
 */
const MAX_TURNS = 80;
const turns = new Map<string, TaskDetail>();

export function cachedTurn(id: string): TaskDetail | undefined {
  return turns.get(id);
}

export function rememberTurn(turn: TaskDetail): void {
  if (turn.status !== "completed" && turn.status !== "failed") return;
  turns.delete(turn.id);
  turns.set(turn.id, turn);
  const oldest = turns.keys().next();
  if (turns.size > MAX_TURNS && !oldest.done) turns.delete(oldest.value);
}

/** Everything, or only these questions. */
export function forgetTurns(ids?: readonly string[]): void {
  if (ids === undefined) turns.clear();
  else for (const id of ids) turns.delete(id);
}
