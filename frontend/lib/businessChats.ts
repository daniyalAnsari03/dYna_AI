import { said, t } from "./businessWords";
import { useSyncExternalStore } from "react";
import { businessErrorCode, businessErrorMessage } from "./businessApi";
import { aiSent } from "./aiChoice";
import { askFor } from "./businessWatch";
import {
  allowCard,
  changeDeliveryRate,
  ask,
  deleteChat,
  denyCard,
  isPhoto,
  listChats,
  readChat,
  type ChatEvent,
  type ChatMessage,
  type ChatPart,
  type ChatRow,
  type SentFile,
  type ShownCard,
} from "./businessWork";

/**
 * The business chats that are open in this tab. An answer goes on while the
 * person looks at another page, because it lives here and not in the page.
 */
export type Turn = ChatMessage & {
  /** stays the same when the server gives the message its own id */
  key: string;
  seq: number | null;
  /** what dYna is doing now */
  step: string | null;
  /** the message could not be sent; it can be sent again */
  unsent: string | null;
  /** its text is written softly, because it arrived on this page */
  fresh: boolean;
};
export type OpenChat = {
  status: "loading" | "ready" | "missing" | "error";
  title: string;
  turns: Turn[];
  /** older messages are on the server */
  more: boolean;
  problem: string | null;
  /** the question that was asked on this page just now */
  live: string | null;
  busy: boolean;
};

const LOADING: OpenChat = { status: "loading", title: "", turns: [], more: false, problem: null, live: null, busy: false };
const cutOff = () => t("The answer stopped. Please send your message again.");
const POLL_MS = 2500;
const POLLS = 110;
/** the most chats the server gives at once */
const SEARCH_PART = 100;

let chats = new Map<string, OpenChat>();
let list: { total: number; rows: ChatRow[] } | null = null;
let renewed = new Set<string>();
/** counts up when another person takes over the tab: older answers are dropped */
let era = 0;
let person: string | null = null;
let listTurn = 0;
const watched = new Set<string>();
const listeners = new Set<() => void>();
const stockListeners = new Set<() => void>();
let stockVersion = 0;

/** The chat that is on the screen: only there is an answer written softly. */
let onScreen: string | null = null;
/** Text that is there already is not written again. */
export const still = (chat: OpenChat): OpenChat =>
  chat.turns.some((turn) => turn.fresh && turn.text !== "")
    ? { ...chat, turns: chat.turns.map((turn) => (turn.text === "" ? turn : { ...turn, fresh: false })) }
    : chat;

const tell = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function put(id: string, change: (chat: OpenChat) => OpenChat): void {
  const next = change(chats.get(id) ?? LOADING);
  chats = new Map(chats).set(id, id === onScreen ? next : still(next));
  tell();
}

export const useChat = (id: string): OpenChat =>
  useSyncExternalStore(subscribe, () => chats.get(id) ?? LOADING, () => LOADING);
export const useChatList = () => useSyncExternalStore(subscribe, () => list, () => null);
/** The figures changed since this card was first shown, so it is a new one. */
export const isRenewed = (cardId: string) => renewed.has(cardId);

/** Goes up with every saved change of products or stock; the lists then load again. */
export const useStockVersion = () =>
  useSyncExternalStore(
    (listener) => {
      stockListeners.add(listener);
      return () => stockListeners.delete(listener);
    },
    () => stockVersion,
    () => 0,
  );
export function stockChanged(): void {
  stockVersion += 1;
  stockListeners.forEach((listener) => listener());
}

export function forgetChats(): void {
  era += 1;
  person = null;
  chats = new Map();
  renewed = new Set();
  watched.clear();
  list = null;
  tell();
}

/** The chats belong to one person; somebody else on this tab starts empty. */
export function chatsOf(userId: string): void {
  if (person !== null && person !== userId) forgetChats();
  person = userId;
}

// ---------------------------------------------------------------- list

export async function loadChats(): Promise<void> {
  const mine = era;
  listTurn += 1;
  const turn = listTurn;
  try {
    const next = await listChats();
    if (mine !== era || turn !== listTurn) return;
    list = next;
    tell();
  } catch {
    // the list is a help, not the page: it comes back with the next chat
  }
}

/** All chats of the person, for the search; the list in the sidebar holds only the newest. */
export async function everyChat(): Promise<ChatRow[]> {
  const rows: ChatRow[] = [];
  for (;;) {
    const part = await listChats(rows.length, SEARCH_PART);
    rows.push(...part.rows);
    if (part.rows.length < SEARCH_PART || rows.length >= part.total) return rows;
  }
}

export async function removeChat(id: string): Promise<void> {
  await deleteChat(id);
  if (list !== null) list = { total: list.total - 1, rows: list.rows.filter((row) => row.id !== id) };
  chats = new Map(chats);
  chats.delete(id);
  tell();
  void loadChats();
}

// ---------------------------------------------------------------- reading

const answerKey = (questionId: string) => `answer-${questionId}`;

/** Messages of the server with the keys of the page. */
export function turnsOf(messages: ChatPart["messages"]): Turn[] {
  let question = "";
  return messages.map((message) => {
    if (message.role === "user") question = message.id;
    const cut = message.status === "failed" && message.text === "";
    return {
      ...message,
      text: cut ? cutOff() : message.text,
      key: message.role === "user" || question === "" ? message.id : answerKey(question),
      step: null,
      unsent: null,
      fresh: false,
    };
  });
}

/** What the server knows wins; older pages and unsent messages of this page stay. */
export function merged(turns: readonly Turn[], fromServer: readonly Turn[]): Turn[] {
  const first = fromServer[0]?.seq ?? null;
  const known = new Map(turns.map((turn) => [turn.key, turn]));
  const keys = new Set(fromServer.map((turn) => turn.key));
  const older = turns.filter((turn) => turn.seq !== null && first !== null && turn.seq < first && !keys.has(turn.key));
  const unsent = turns.filter((turn) => turn.seq === null && !keys.has(turn.key) && turn.unsent !== null);
  const questions = turns.filter((turn) => unsent.some((answer) => answer.key === answerKey(turn.key)) && !keys.has(turn.key));
  return [
    ...older,
    ...fromServer.map((turn) => ({ ...turn, fresh: known.get(turn.key)?.fresh ?? false, step: known.get(turn.key)?.step ?? null })),
    ...questions.flatMap((question) => [question, unsent.find((answer) => answer.key === answerKey(question.key))!]),
  ];
}

async function sync(id: string, mine: number): Promise<boolean> {
  const part = await readChat(id);
  if (mine !== era) return false;
  const turns = turnsOf(part.messages);
  put(id, (chat) => ({
    ...chat,
    status: "ready",
    title: part.title,
    more: chat.turns.some((turn) => turn.seq !== null && turn.seq < (turns[0]?.seq ?? 0)) ? chat.more : part.more,
    problem: null,
    turns: merged(chat.turns, turns),
  }));
  return turns.at(-1)?.status === "running";
}

/** An answer that is written without this page: asked before a reload, or on another device. */
async function watch(id: string): Promise<void> {
  if (watched.has(id)) return;
  const mine = era;
  watched.add(id);
  put(id, (chat) => ({ ...chat, busy: true }));
  try {
    for (let turn = 0; turn < POLLS && mine === era; turn += 1) {
      await wait(POLL_MS);
      if (mine !== era) return;
      const running = await sync(id, mine).catch(() => true);
      if (!running) break;
    }
  } finally {
    if (mine === era) {
      watched.delete(id);
      put(id, (chat) => ({
        ...chat,
        busy: false,
        turns: chat.turns.map((turn) => (turn.status === "running" ? { ...turn, status: "failed", step: null, text: turn.text || cutOff() } : turn)),
      }));
    }
  }
}

/** Whether the question of this chat was sent on this page just now. */
export const justAsked = (id: string): boolean => (chats.get(id)?.live ?? null) !== null;

/** The person looks at another page: when this chat is opened again it is complete and still. */
export function leaveChat(id: string): void {
  if (onScreen === id) onScreen = null;
  if (chats.has(id)) put(id, (chat) => ({ ...chat, live: null }));
}

export async function openChat(id: string): Promise<void> {
  const mine = era;
  onScreen = id;
  const now = chats.get(id);
  if (now?.busy) return;
  if (now !== undefined) put(id, (chat) => ({ ...chat, live: null, turns: chat.turns.map((turn) => ({ ...turn, fresh: false })) }));
  try {
    if (await sync(id, mine)) void watch(id);
  } catch (error) {
    if (mine !== era) return;
    const missing = businessErrorCode(error) === "not_found";
    // a chat that is on the screen stays there without a connection
    if (!missing && chats.get(id)?.status === "ready") return;
    put(id, (chat) => ({ ...chat, status: missing ? "missing" : "error", problem: missing ? null : businessErrorMessage(error) }));
  }
}

export async function loadOlder(id: string): Promise<void> {
  const mine = era;
  const first = chats.get(id)?.turns.find((turn) => turn.seq !== null)?.seq;
  if (first === undefined || first === null) return;
  const part = await readChat(id, first);
  if (mine !== era) return;
  put(id, (chat) => {
    const have = new Set(chat.turns.map((turn) => turn.key));
    return { ...chat, more: part.more, turns: [...turnsOf(part.messages).filter((turn) => !have.has(turn.key)), ...chat.turns] };
  });
}

// ---------------------------------------------------------------- asking

const blank = { views: [], cards: [], seq: null, step: null, unsent: null };

function change(id: string, key: string, next: (turn: Turn) => Turn): void {
  put(id, (chat) => ({ ...chat, turns: chat.turns.map((turn) => (turn.key === key ? next(turn) : turn)) }));
}

/** One event of the answer, put into its message. */
export function withEvent(turn: Turn, event: ChatEvent): Turn {
  switch (event.type) {
    case "started":
      return { ...turn, id: event.answer_id };
    case "step":
      return { ...turn, step: event.label };
    case "view":
      return { ...turn, views: [...turn.views, event.view] };
    case "card":
      return { ...turn, cards: [...turn.cards, event.card] };
    case "text":
      return { ...turn, text: event.text, step: null };
    case "done":
      return { ...turn, status: event.status, step: null };
  }
}

async function run(id: string, question: string, text: string, files: readonly SentFile[]): Promise<void> {
  const mine = era;
  const key = answerKey(question);
  let finished = false;
  try {
    await ask(id, { id: question, text, files: files.map((file) => file.id), ...aiSent("business") }, (event) => {
      if (mine !== era) return;
      if (event.type === "done") finished = true;
      if (event.type === "started") void loadChats();
      change(id, key, (turn) => withEvent(turn, event));
    });
    if (mine !== era) return;
  } catch (error) {
    if (mine !== era) return;
    const code = businessErrorCode(error);
    const started = chats.get(id)?.turns.some((turn) => turn.key === key && turn.id !== key) ?? false;
    if (!started && code !== "already_sent") {
      change(id, key, (turn) => ({ ...turn, status: "failed", step: null, unsent: businessErrorMessage(error) }));
      put(id, (chat) => ({ ...chat, busy: false }));
      return;
    }
  }
  // the saved state of the cards, or the rest of an answer whose line broke
  let running = false;
  try {
    running = await sync(id, mine);
  } catch {
    running = !finished;
  }
  if (mine !== era) return;
  if (running) await watch(id);
  else put(id, (chat) => ({ ...chat, busy: false }));
  void loadChats();
}

export function sendMessage(id: string, text: string, files: readonly SentFile[] = []): void {
  if (chats.get(id)?.busy) return;
  const question = crypto.randomUUID();
  const key = answerKey(question);
  onScreen = id;
  put(id, (chat) => ({
    ...chat,
    status: "ready",
    problem: null,
    title: chat.title || text.replace(/\s+/g, " ").trim().slice(0, 60) || (files.some((file) => isPhoto(file.name)) ? t("Photo of a bill") : t("Excel file")),
    live: question,
    busy: true,
    turns: [
      ...chat.turns,
      { ...blank, id: question, key: question, role: "user", text, status: "done", files: [...files], fresh: true },
      { ...blank, id: key, key, role: "assistant", text: "", status: "running", files: [], fresh: true },
    ],
  }));
  void run(id, question, text, files);
}

/** The same message with the same id: the server saves it only once. */
export function sendAgain(id: string, key: string): void {
  const chat = chats.get(id);
  const question = chat?.turns.find((turn) => answerKey(turn.key) === key);
  if (chat === undefined || chat.busy || question === undefined) return;
  put(id, (now) => ({
    ...now,
    busy: true,
    live: question.key,
    turns: now.turns.map((turn) => (turn.key === key ? { ...turn, status: "running", unsent: null, text: "" } : turn)),
  }));
  void run(id, question.key, question.text, question.files);
}

// ---------------------------------------------------------------- cards

/** Puts the decided card in its place; a card made again comes below the old one. */
export function withDecision(cards: readonly ShownCard[], old: string, next: ShownCard): ShownCard[] {
  if (next.id === old) return cards.map((card) => (card.id === old ? next : card));
  return cards.flatMap((card) => (card.id === old ? [{ ...card, state: "replaced" as const }, next] : card.id === next.id ? [] : [card]));
}

/** A card that changed on the server, in its place in the chat. */
export function putCard(chatId: string, next: ShownCard): void {
  put(chatId, (chat) => ({
    ...chat,
    turns: chat.turns.map((turn) => (turn.cards.some((item) => item.id === next.id) ? { ...turn, cards: withDecision(turn.cards, next.id, next) } : turn)),
  }));
}

/** Asks the owner or a manager; the answer is a sentence when it could not be done. */
export async function askInChat(chatId: string, card: ShownCard): Promise<string | null> {
  const mine = era;
  try {
    const { card: next } = await askFor(card);
    if (mine === era) putCard(chatId, next);
    return null;
  } catch (error) {
    return mine === era ? businessErrorMessage(error) : null;
  }
}

/** A price choice swaps the unsaved card in place. Saving still requires Allow. */
export async function changeChatRate(chatId: string, card: ShownCard, rate: "retail" | "wholesale") {
  const mine = era;
  try {
    const next = await changeDeliveryRate(card, rate);
    if (mine === era) put(chatId, chat => ({ ...chat, turns: chat.turns.map(turn => ({
      ...turn, cards: turn.cards.map(item => item.id === card.id ? next.card : item),
    })) }));
    return null;
  } catch (error) {
    return mine === era ? businessErrorMessage(error) : null;
  }
}

/** Allow or Deny. The answer is a sentence when it could not be done. */
export async function decide(chatId: string, card: ShownCard, allow: boolean): Promise<string | null> {
  const mine = era;
  try {
    const decision = await (allow ? allowCard(card) : denyCard(card));
    if (mine !== era) return null;
    if (decision.outcome === "failed") return said(decision.say);
    if (decision.outcome === "renewed") renewed = new Set(renewed).add(decision.card.id);
    put(chatId, (chat) => ({
      ...chat,
      turns: chat.turns.map((turn) =>
        turn.cards.some((item) => item.id === card.id) ? { ...turn, cards: withDecision(turn.cards, card.id, decision.card) } : turn,
      ),
    }));
    if (decision.outcome === "saved") stockChanged();
    return null;
  } catch (error) {
    if (mine !== era) return null;
    if (businessErrorCode(error) === "not_found") void openChat(chatId);
    return businessErrorMessage(error);
  }
}
