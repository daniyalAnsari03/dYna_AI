import { useSyncExternalStore } from "react";

/** The AI and how much it thinks, chosen in the input. Each chat keeps its own choice on this device. */
export const AIS = [
  { id: "luna", label: "GPT-6 Luna", hint: "Fast, costs the least" },
  { id: "terra", label: "GPT-6.1 Terra", hint: "Smarter, costs much more" },
] as const;
export const LEVELS = [
  { id: "low", label: "Low", hint: "Quick answers" },
  { id: "medium", label: "Medium", hint: "Thinks more, costs more" },
  { id: "high", label: "High", hint: "Slowest, costs the most" },
] as const;
export type Ai = (typeof AIS)[number]["id"];
export type Level = (typeof LEVELS)[number]["id"];
export type AiChoice = { ai: Ai; level: Level };
export type AiChat = "chat" | "business";

/** What each chat used before there was a choice. */
const START = { chat: "luna:medium", business: "luna:low" } as const;
const KEY = { chat: "dyna:ai-chat", business: "dyna:ai-business" } as const;
const kept: { chat?: string; business?: string } = {};
const listeners = new Set<() => void>();

function split(text: string): AiChoice | null {
  const [ai, level] = text.split(":");
  const known = AIS.some(({ id }) => id === ai) && LEVELS.some(({ id }) => id === level);
  return known ? { ai: ai as Ai, level: level as Level } : null;
}

function read(chat: AiChat): string {
  const now = kept[chat];
  if (now !== undefined) return now;
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(KEY[chat]);
  } catch {
    // a browser without storage starts anew every time
  }
  return (kept[chat] = saved !== null && split(saved) ? saved : START[chat]);
}

export const aiChoice = (chat: AiChat): AiChoice => split(read(chat))!;

export function chooseAi(chat: AiChat, change: Partial<AiChoice>): void {
  const { ai, level } = { ...aiChoice(chat), ...change };
  kept[chat] = `${ai}:${level}`;
  try {
    window.localStorage.setItem(KEY[chat], kept[chat]);
  } catch {
    // it still counts until the page is closed
  }
  listeners.forEach((listener) => listener());
}

/** What goes with a message; nothing as long as the person changed nothing. */
export function aiSent(chat: AiChat): { ai?: Ai; thinking?: Level } {
  if (read(chat) === START[chat]) return {};
  const { ai, level } = aiChoice(chat);
  return { ai, thinking: level };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAiChoice(chat: AiChat): AiChoice {
  return split(useSyncExternalStore(subscribe, () => read(chat), () => START[chat]))!;
}
