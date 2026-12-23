import { useSyncExternalStore } from "react";
import { tsRequest } from "./api";
import { friendlyErrorMessage, isApiError } from "./errors";
import type { TaskListItem } from "./types";

/**
 * Share and Lock of the chat menu. The server decides what may be read; this
 * keeps only what it answered. The locked chats themselves are here only while
 * they are open, and leave the page when that time is over or on log out.
 */
export type ChatLocks = {
  /** number of locked chats */
  count: number;
  hasPin: boolean;
  /** end of the unlock in ms, null while the locked chats are closed */
  until: number | null;
  /** signed in again after "Forgot PIN?" */
  maySetNewPin: boolean;
  /** questions of the locked chats; empty while they are closed */
  tasks: TaskListItem[];
  /** ids only, so an open page notices that its chat is closed again */
  ids: string[];
  /** the locked chats are listed under their row */
  expanded: boolean;
};

const CLOSED: ChatLocks = {
  count: 0,
  hasPin: false,
  until: null,
  maySetNewPin: false,
  tasks: [],
  ids: [],
  expanded: false,
};

let state = CLOSED;
let timer: ReturnType<typeof setTimeout> | null = null;
let turn = 0;
const listeners = new Set<() => void>();

function set(next: ChatLocks): void {
  state = next;
  if (timer !== null) clearTimeout(timer);
  timer = next.until === null ? null : setTimeout(closeChats, Math.max(0, next.until - Date.now()));
  for (const listener of listeners) listener();
}

/** The time is over: names and questions leave the page. */
function closeChats(): void {
  turn += 1;
  set({ ...state, until: null, tasks: [], expanded: false });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useChatLocks(): ChatLocks {
  return useSyncExternalStore(subscribe, () => state, () => CLOSED);
}

type LocksAnswer = {
  count: number;
  has_pin: boolean;
  unlocked_until: string | null;
  may_set_new_pin: boolean;
};

export async function loadChatLocks(): Promise<void> {
  turn += 1;
  const mine = turn;
  try {
    const answer = await tsRequest<LocksAnswer>("/locks");
    const open = answer.unlocked_until !== null && answer.count > 0;
    const tasks = open ? await tsRequest<TaskListItem[]>("/locks/chats") : [];
    if (mine !== turn) return;
    set({
      count: answer.count,
      hasPin: answer.has_pin,
      until: answer.unlocked_until === null ? null : Date.parse(answer.unlocked_until),
      maySetNewPin: answer.may_set_new_pin,
      tasks,
      ids: open ? tasks.map((task) => task.id) : answer.count === 0 ? [] : state.ids,
      expanded: open && state.expanded,
    });
  } catch {
    // An older server has no locks. Whatever went wrong, nothing opens here.
  }
}

export function expandLockedChats(expanded: boolean): void {
  set({ ...state, expanded });
}

/** Log out: nothing of this user stays for the next one on this tab. */
export function forgetChatLocks(): void {
  turn += 1;
  set(CLOSED);
}

function post<T = { ok: true }>(path: string, body: object = {}): Promise<T> {
  return tsRequest<T>(path, { method: "POST", body: JSON.stringify(body) });
}

export const lockChat = (conversationId: string, pin?: string) =>
  post("/locks", { conversation_id: conversationId, ...(pin === undefined ? {} : { pin }) });
export const unlockChat = (conversationId: string) =>
  post("/locks/remove", { conversation_id: conversationId });
export const openLockedChats = (pin: string) => post<{ unlocked_until: string }>("/locks/open", { pin });
export const closeLockedChats = () => post("/locks/close");
export const forgotPin = () => post("/locks/pin/forgot");
export const setNewPin = (pin: string) => post("/locks/pin", { pin });

export const getShareLink = (conversationId: string) =>
  tsRequest<{ token: string | null }>(`/shares/${conversationId}`);
export const createShareLink = (conversationId: string, title: string) =>
  post<{ token: string }>("/shares", { conversation_id: conversationId, title: title.slice(0, 200) });
export const deleteShareLink = (conversationId: string) =>
  tsRequest<{ ok: true }>(`/shares/${conversationId}`, { method: "DELETE" });

function waitText(retryAt: unknown, now: number): string {
  const minutes = typeof retryAt === "string" ? Math.ceil((Date.parse(retryAt) - now) / 60_000) : NaN;
  if (!Number.isFinite(minutes)) return "Try again later.";
  if (minutes <= 1) return "Try again in 1 minute.";
  if (minutes < 60) return `Try again in ${minutes} minutes.`;
  const hours = Math.ceil(minutes / 60);
  return `Try again in ${hours} ${hours === 1 ? "hour" : "hours"}.`;
}

/** Plain words for what the server answered to a PIN, a lock or a share. */
export function lockErrorMessage(reason: unknown, now = Date.now()): string {
  if (isApiError(reason)) {
    if (reason.code === "wrong_pin") {
      const left = reason.body?.tries_left;
      return typeof left === "number"
        ? `Wrong PIN. ${left} ${left === 1 ? "try" : "tries"} left.`
        : "Wrong PIN.";
    }
    if (reason.code === "too_many_tries") {
      return `Too many wrong tries. ${waitText(reason.body?.retry_at, now)}`;
    }
    if (reason.code === "nothing_to_share") return "This chat has no finished answer yet.";
    if (reason.code === "sign_in_again") return "Log in again to set a new PIN.";
  }
  return friendlyErrorMessage(reason);
}
