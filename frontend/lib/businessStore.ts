import { useSyncExternalStore } from "react";
import type { MyBusiness } from "./business";
import { businessErrorCode, businessErrorMessage, getBusiness } from "./businessApi";
import { chatsOf, forgetChats } from "./businessChats";

/**
 * The business of the signed-in person, as the server answered. It is kept
 * only in memory and leaves the page on log out.
 */
export type BusinessState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "none" }
  | { status: "ready"; business: MyBusiness };

const LOADING: BusinessState = { status: "loading" };
let state: BusinessState = LOADING;
let turn = 0;
/** links made in this tab, so "Copy link" gives the same one again */
let links = new Map<string, string>();
const listeners = new Set<() => void>();

function set(next: BusinessState): void {
  if (next.status === "ready") chatsOf(next.business.me.user_id);
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useBusiness(): BusinessState {
  return useSyncExternalStore(subscribe, () => state, () => LOADING);
}

export async function loadBusiness(): Promise<void> {
  turn += 1;
  const mine = turn;
  try {
    const answer = await getBusiness();
    if (mine !== turn) return;
    set(answer.shop === null ? { status: "none" } : { status: "ready", business: answer });
  } catch (error) {
    if (mine !== turn) return;
    // a short network problem does not take away the open page; a lost right does
    if (state.status === "ready" && businessErrorCode(error) === undefined) return;
    set({ status: "error", message: businessErrorMessage(error) });
  }
}

export function retryBusiness(): void {
  set(LOADING);
  void loadBusiness();
}

export function setBusiness(business: MyBusiness): void {
  turn += 1;
  set({ status: "ready", business });
}

export function forgetBusiness(): void {
  turn += 1;
  links = new Map();
  forgetChats();
  set(LOADING);
}

export const knownLink = (inviteId: string) => links.get(inviteId);

export function keepLink(inviteId: string, token: string): string {
  const link = `${window.location.origin}/join/${token}`;
  links.set(inviteId, link);
  return link;
}
