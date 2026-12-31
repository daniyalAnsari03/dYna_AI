import { t } from "./businessWords";
import { useSyncExternalStore } from "react";
import type { IconName } from "@/components/ui/icons";
import { tsRequest } from "./api";
import type { Section } from "./business";
import { send, zone } from "./businessWork";

/** The bell of dYna Business, the switches of each person, and this phone or browser that rings. */

export type NoticeKind = "ask" | "answer" | "cheap_sale" | "stock" | "sale_undone" | "joined" | "summary" | "udhaar_old" | "supplier_due" | "sale";
export type Notice = { id: string; kind: NoticeKind; title: string; body: string; link: string; at: string; read: boolean };
export type NoticeList = { unread: number; total: number; rows: Notice[] };
export type NoticeSettings = {
  /** what this job can be told */
  kinds: NoticeKind[];
  off: NoticeKind[];
  quiet: boolean;
  quiet_from: string;
  quiet_to: string;
  ask_in_quiet: boolean;
  summary_at: string;
  devices: number;
  /** null: this server cannot ring */
  push_key: string | null;
};
export type NoticeChanges = Partial<Pick<NoticeSettings, "off" | "quiet" | "quiet_from" | "quiet_to" | "ask_in_quiet" | "summary_at">>;

export const listNotices = (offset: number, limit = 30) => tsRequest<NoticeList>(`/business/notices?limit=${limit}&offset=${offset}`);
/** null: everything */
export const readNotice = (id: string | null) => send<unknown>("/business/notices/read", "POST", { id });
/** Without changes it only reads, with the clock of this browser. */
export const noticeSettings = (changes: NoticeChanges = {}) => send<NoticeSettings>("/business/notices/settings", "PUT", { timezone: zone(), ...changes });

export const KIND: Record<NoticeKind, { icon: IconName; label: string; sub?: string; watch?: true }> = {
  ask: { icon: "hand", get label() { return t("Somebody asks for an OK"); }, get sub() { return t("Every question rings on its own"); } },
  answer: { icon: "hand", get label() { return t("Answer to my question"); }, get sub() { return t("Allowed, not allowed, or time over"); } },
  cheap_sale: { icon: "check", get label() { return t("Sale below the normal price"); }, watch: true },
  stock: { icon: "box", get label() { return t("Stock is low or finished"); } },
  sale_undone: { icon: "sale", get label() { return t("Sale cancelled or goods back"); } },
  joined: { icon: "users", get label() { return t("New person in the team"); } },
  summary: { icon: "clock", get label() { return t("Night summary"); }, get sub() { return t("Sales, profit and credit of the day"); } },
  udhaar_old: { icon: "cash", get label() { return t("Old unpaid bills of customers"); }, get sub() { return t("After the promised day, or after 30 days"); } },
  supplier_due: { icon: "truck", get label() { return t("Supplier payment is old"); }, get sub() { return t("After 30 days"); } },
  sale: { icon: "sale", get label() { return t("Every sale"); } },
};
/** Cheap sales only exist while the price check is on; questions can also be about udhaar. */
export const kindsOf = ({ kinds }: Pick<NoticeSettings, "kinds">, sections: readonly Section[]) =>
  kinds.filter((kind) => KIND[kind].watch !== true || sections.includes("watch"));

/** "Today", "Yesterday", "24 Dec 2026" and their notes, newest first. */
export function byDay(rows: readonly Notice[], now = new Date()): { day: string; rows: Notice[] }[] {
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toDateString();
  const days: { day: string; rows: Notice[] }[] = [];
  for (const row of rows) {
    const date = new Date(row.at);
    const day = date.toDateString() === now.toDateString() ? t("Today") : date.toDateString() === yesterday ? t("Yesterday")
      : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    if (days.at(-1)?.day === day) days.at(-1)!.rows.push(row);
    else days.push({ day, rows: [row] });
  }
  return days;
}

/** Only pages of the business; a message can never lead somewhere else. */
export const isOwnLink = (link: unknown): link is string => typeof link === "string" && /^\/business(?:[/?]|$)/.test(link);

// ------------------------------------------------------------------ the number on the bell

let unread = 0;
const listeners = new Set<() => void>();
export function setUnread(count: number): void {
  if (count === unread) return;
  unread = count;
  for (const listener of listeners) listener();
}
export const useUnread = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => unread,
    () => 0,
  );
export async function countUnread(): Promise<void> {
  try {
    setUnread((await listNotices(0, 1)).unread);
  } catch {
    // the next look tries again
  }
}

// ------------------------------------------------------------------ this phone or browser

/** install: an iPhone rings only for an app on its Home Screen */
export type DeviceState = "on" | "off" | "blocked" | "install" | "unsupported";
const WORKER = "/business-sw.js";
const SCOPE = "/business";
const flag = (userId: string) => `dyna-business-push:${userId}`;

const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isInstalled = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
const canRing = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const subscription = async () => (await (await navigator.serviceWorker.getRegistration(SCOPE))?.pushManager.getSubscription()) ?? null;

export async function deviceState(): Promise<DeviceState> {
  if (!canRing()) return isApple() && !isInstalled() ? "install" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return Notification.permission === "granted" && (await subscription()) !== null ? "on" : "off";
}

/** The key as bytes, the way browsers want it. */
export function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const text = atob(key.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(key.length / 4) * 4, "="));
  return Uint8Array.from(text, (letter) => letter.charCodeAt(0));
}

async function subscribe(key: string): Promise<void> {
  const worker = await navigator.serviceWorker.register(WORKER, { scope: SCOPE });
  const bytes = keyBytes(key);
  let found = await worker.pushManager.getSubscription();
  const old = found?.options.applicationServerKey;
  if (found && old && String(new Uint8Array(old)) !== String(bytes)) {
    await found.unsubscribe();
    found = null;
  }
  // a new worker needs a moment before it can ring
  if (!worker.active) {
    const waiting = worker.installing ?? worker.waiting;
    await new Promise<void>((done) => {
      const look = () => worker.active && done();
      waiting?.addEventListener("statechange", look);
      look();
      setTimeout(done, 5000);
    });
  }
  const { endpoint, keys } = (found ?? (await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes }))).toJSON();
  await send("/business/notices/devices", "POST", { endpoint, p256dh: keys?.p256dh, auth: keys?.auth });
}

/** Asks the browser, so it must run right after a press. */
export async function turnOn(userId: string, key: string): Promise<DeviceState> {
  if ((await Notification.requestPermission()) !== "granted") return deviceState();
  await subscribe(key);
  localStorage.setItem(flag(userId), "on");
  return "on";
}

export async function turnOff(userId: string): Promise<void> {
  localStorage.removeItem(flag(userId));
  await dropDevice();
}

/** This phone stops ringing, here and on the server. Also on log out, so the next person hears nothing of this one. */
export async function dropDevice(): Promise<void> {
  if (typeof navigator === "undefined" || !canRing()) return;
  const found = await subscription();
  if (found === null) return;
  await send("/business/notices/devices/off", "POST", { endpoint: found.endpoint }).catch(() => undefined);
  await found.unsubscribe();
}

let kept: string | null = null;
/** Once for every open page: a person who turned it on here is still told here, also after a new login. */
export async function keepDevice(userId: string): Promise<void> {
  if (kept === userId || !canRing() || Notification.permission !== "granted" || localStorage.getItem(flag(userId)) !== "on") return;
  kept = userId;
  try {
    const { push_key } = await noticeSettings();
    if (push_key !== null) await subscribe(push_key);
  } catch {
    kept = null;
  }
}
export const forgetNotices = () => {
  kept = null;
  setUnread(0);
};
