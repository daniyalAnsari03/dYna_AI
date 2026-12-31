import { useSyncExternalStore } from "react";
import { sayServer, sayValue, setServerWords } from "./businessServerWords";
import { getSupabaseBrowserClient } from "./supabase/client";

/**
 * The language of dYna Business: English as it is written in the code, or
 * Roman Urdu from one dictionary (public/business-words.json). The choice
 * belongs to the person: it is kept with the account and on this device.
 */
export type Language = "en" | "ur";
export type Words = Record<string, string>;
/** app: the texts of the pages. server: what the service writes on cards, in tables, notes and refusals. */
export type Dictionary = { app: Words; server: Words };

const STORAGE_KEY = "dyna-business-language";
const WORKER_WORDS = "dyna-business-words";
/** where the choice stays with the account */
const ACCOUNT_KEY = "business_language";

let language: Language = "en";
let words: Dictionary = { app: {}, server: {} };
let known = false;
let turn = 0;
const listeners = new Set<() => void>();

/** One text of the app. `t("Save")`, or with values: t`Total ${sum}`, in the dictionary "Total {}". */
export function t(text: string | TemplateStringsArray, ...values: unknown[]): string {
  const key = typeof text === "string" ? text : text.join("{}");
  const said = language === "ur" ? (words.app[key] ?? key) : key;
  if (values.length === 0) return said;
  return filled(said, values);
}

/** One English word that is said in two ways: in the dictionary "Day @list" stands beside "Day". */
export const tAt = (text: string, place: string): string => (language === "ur" ? (words.app[`${text} @${place}`] ?? t(text)) : text);

/** For a part that the normal chat shows too: there it stays English. */
export const tInBusiness = (text: string): string => (typeof window !== "undefined" && /^\/business(?:\/|$)/.test(window.location.pathname) ? t(text) : text);

/** {} takes the values one by one, {2} takes the second one: the order of words differs */
function filled(text: string, values: readonly unknown[]): string {
  let next = 0;
  return text.replace(/\{(\d*)\}/g, (_, place: string) => String(values[place === "" ? next++ : Number(place) - 1] ?? ""));
}

/** A whole text of the service: a title, a sentence, a note. Names, amounts and notes in it stay as they are. */
export const said = (text: string): string => (language === "ur" ? sayServer(text, false) : text);
/** The same where a name can stand in its place: only what is surely a text of the app is changed. */
export const saidLabel = (text: string): string => (language === "ur" ? sayServer(text, true) : text);
/** A value under its label. What a person wrote (a name, a note, a reason) stays. */
export const saidValue = (label: string, value: string): string => (language === "ur" ? sayValue(label, value) : value);

/** Also for tests: the words are there, no file is asked for. */
export function speak(next: Language, dictionary: Dictionary = words): void {
  words = dictionary;
  setServerWords(dictionary.server);
  if (language === next) return;
  language = next;
  for (const listener of listeners) listener();
}

const stored = (): Language | null => {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === "ur" || value === "en" ? value : null;
  } catch {
    return null;
  }
};

const store = (next: Language | null) => {
  try {
    if (next === null) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // a private window keeps nothing; the account still has it
  }
};

async function show(next: Language): Promise<void> {
  turn += 1;
  const mine = turn;
  if (next === "ur" && Object.keys(words.app).length === 0) {
    const file = await import("@/public/business-words.json");
    if (mine !== turn) return;
    words = file.default;
    setServerWords(words.server);
  }
  speak(next);
  void tellWorker(next);
}

/** A notification comes when no page is open: public/business-sw.js finds the words here. */
async function tellWorker(next: Language): Promise<void> {
  try {
    if (!("caches" in window)) return;
    if (next === "en") await window.caches.delete(WORKER_WORDS);
    else await (await window.caches.open(WORKER_WORDS)).put("/words", new Response(JSON.stringify(words.server)));
  } catch {
    // a private window keeps nothing; the notification is then in English
  }
}

/** First what this device knows, then what the account says. */
async function start(): Promise<void> {
  const here = stored();
  if (here !== null) await show(here).catch(() => undefined);
  const { data } = (await getSupabaseBrowserClient()?.auth.getUser().catch(() => null)) ?? { data: { user: null } };
  const account: unknown = data.user?.user_metadata[ACCOUNT_KEY];
  // a press while this was asked for is newer
  if ((account !== "ur" && account !== "en") || account === stored() || stored() !== here) return;
  store(account);
  await show(account).catch(() => undefined);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!known) {
    known = true;
    void start();
  }
  return () => listeners.delete(listener);
}

export const useLanguage = (): Language => useSyncExternalStore(subscribe, () => language, () => "en");

/** Changes the language now, and keeps it with the account. */
export async function chooseLanguage(next: Language): Promise<void> {
  store(next);
  await show(next);
  await getSupabaseBrowserClient()?.auth.updateUser({ data: { [ACCOUNT_KEY]: next } }).catch(() => undefined);
}

/** The next person on this device has an own choice. */
export function forgetLanguage(): void {
  known = false;
  turn += 1;
  store(null);
  speak("en");
  void tellWorker("en");
}
