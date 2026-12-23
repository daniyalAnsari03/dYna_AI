import type { ToolCall } from "./types";

/** One question of a shared chat, as the public address answers it. */
export type SharedTurn = {
  question: string;
  answer: string;
  cards: Record<string, unknown>[];
  files: string[];
};
export type SharedChat = { title: string; turns: SharedTurn[] };

/** null: the link was deleted, or never existed. */
export async function getSharedChat(token: string, signal?: AbortSignal): Promise<SharedChat | null> {
  const base = process.env.NEXT_PUBLIC_TS_API_URL ?? "http://localhost:4000";
  // no session is sent: everybody sees the same page, the owner too
  const response = await fetch(`${base}/shared/${encodeURIComponent(token)}`, {
    cache: "no-store",
    credentials: "omit",
    signal,
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as SharedChat;
}

/** The data cards of a chat read tool results; these carry nothing but the card. */
export function sharedToolCalls(turn: SharedTurn, index: number): ToolCall[] {
  return turn.cards.map((card, position) => ({
    id: `shared-${index}-${position}`,
    task_id: "",
    step_id: null,
    tool_name: "show_rows",
    input: typeof card.table === "string" ? { table: card.table } : null,
    output: { card },
    status: "ok",
    created_at: "",
  }));
}
