import { assistant, MaxTurnsExceededError, run as runAgent, system, user, type AgentInputItem, type Model } from "@openai/agents";
import { buildAgents, type Facts } from "./agents.js";
import { Cards, type Files, type ShownCard } from "./drafts.js";
import { KnownFigures } from "./figures.js";
import { isProblem } from "./problems.js";
import type { Run } from "./registry.js";
import { reportTitle, type Report } from "./reports.js";
import { dayIn } from "./rules/dates.js";
import { BusinessProblem, type ChatMessage, type Mine, type ShopDoor } from "./store.js";
import type { Card } from "./cards.js";
import { PLACES, sees, STAFF } from "./tools/reading.js";
import { wantedViews, type View } from "./views.js";

/**
 * One message of a business chat: history, agents, checks and saving (plan,
 * sections 5, 8 and 12). The person sees each step, card and table as soon as
 * it is there. The text comes last, after every figure in it was checked.
 */

export type ChatEvent =
  | { type: "started"; answer_id: string }
  | { type: "step"; label: string }
  | { type: "view"; view: View }
  | { type: "card"; card: ShownCard }
  | { type: "text"; text: string }
  | { type: "done"; status: "done" | "failed" };

/** What is stored beside the text of a message. */
export type Parts = {
  views?: View[];
  named?: [id: string, name: string][];
  files?: { id: string; name: string }[];
  reports?: Report[];
};

export type ChatWork = {
  mine: Mine;
  shop: ShopDoor;
  files: Files;
  model: string | Model;
  zone: string;
  chatId: string;
  answerId: string;
  emit: (event: ChatEvent) => void;
  log: (reason: string) => void;
  now?: Date;
  limitMs?: number;
};

const MAX_TURNS = 12;
const LIMIT_MS = 120_000;
const FULL = 20;
const OLDER = 40;
const MAX_ANSWER = 8000;

const FAILED = "Something went wrong. Nothing was saved. Please send it again.";
const TOO_LONG = "This took too long. Nothing was saved. Send it again in small parts.";
const NO_ANSWER = "I did not understand. Please say it another way.";
/** Pictures of one chat that the model gets again with every message. */
const MAX_PHOTOS = 4;
/** A specialist that answers without reading anything is sent back once. */
const READ_FIRST = "Check by the app: you answered without calling any tool. Facts about this shop come only from tools, and a sentence like \"I am checking\" is not an answer. Call the right tool now, then answer from what it returns. If a tool says it did not work, say that in one sentence.";
const READ_PHOTO = "Check by the app: you answered without calling any tool. When the photo is a readable supplier bill, read it line by line and call check_bill now. When it cannot be read or is something else, say in one or two sentences what it is and what you need.";
const NOT_SURE = "I am not sure about the numbers, so I did not write them. Please ask again.";

const partsOf = (message: ChatMessage): Parts => message.parts as Parts;
const about = (card: Pick<ShownCard, "card">) => (card.card.name === null ? card.card.title : `${card.card.title} ${card.card.name}`);

/** The screen of an earlier answer in words: cards and tables are not in its text. */
function screenNote(message: ChatMessage): string {
  const notes = [
    ...(partsOf(message).views ?? []).map((view) => `${view.type} "${view.title}"`),
    ...message.cards.map((draft) => `card "${about(draft)}" (${draft.state === "open" ? "waiting for Allow, not saved" : draft.state})`),
  ];
  return notes.length === 0 ? "" : `[on the screen: ${notes.join("; ")}]`;
}

type Photo = { name: string; dataUrl: string };

function toItem(message: ChatMessage, photos: ReadonlyMap<string, Photo>): AgentInputItem {
  if (message.role === "user") {
    const attached = partsOf(message).files ?? [];
    const files = attached.map((file) => `[attached ${photos.has(file.id) ? "photo" : "file"}: ${JSON.stringify(file.name)}, file_id ${file.id}]`);
    const text = [message.text, ...files].filter((part) => part !== "").join("\n");
    const seen = attached.flatMap((file) => photos.get(file.id) ?? []);
    if (seen.length === 0) return user(text);
    // small handwriting is lost in a small picture
    return user([{ type: "input_text", text }, ...seen.map(({ dataUrl }) => ({ type: "input_image" as const, image: dataUrl, detail: "high" }))]);
  }
  return assistant([message.text, screenNote(message)].filter((text) => text !== "").join("\n") || "[no answer]");
}

const shorten = (text: string) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= 120 ? line : `${line.slice(0, 119)}…`;
};

/** The newest files of a chat: Excel files as their first rows, photos as pictures. */
async function filesOf(messages: readonly ChatMessage[], cards: Cards, { shop, files }: Pick<ChatWork, "shop" | "files">) {
  const ids = [...new Set(messages.flatMap((message) => partsOf(message).files ?? []).map((file) => file.id))].slice(-6);
  const stored = await Promise.all(ids.map((id) => shop.file(id)));
  const pictures = stored.filter((file) => file.mime.startsWith("image/")).slice(-MAX_PHOTOS);
  const photos = new Map<string, Photo>(await Promise.all(pictures.map(async ({ id, name, mime, path }) =>
    [id, { name, dataUrl: `data:${mime};base64,${(await files.download(path)).toString("base64")}` }] as const)));
  const found: Facts["files"] = [];
  for (const { id } of stored.filter((file) => !file.mime.startsWith("image/")).slice(-2)) {
    const file = await cards.sheet(id);
    if (isProblem(file)) continue;
    const { name, sheet } = file;
    found.push({
      file_id: id, name, sheet: sheet.name, rows: sheet.rows.length, columns: sheet.columns,
      first_rows: sheet.rows.slice(0, 3).map((row) => row.values),
    });
  }
  return { found, photos };
}

/** Text of the model as the person may see it: no notes of the app, no ids, no second copy of a table. */
export function cleanText(text: string, hasView: boolean): string {
  return text.split("\n")
    .filter((line) => !/^\s*\[on the screen:/i.test(line) && !(hasView && /^\s*\|/.test(line)))
    .join("\n")
    .replace(/\s*[([]?(?:\b\w+_id:?\s*)?`?\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b`?[)\]]?/gi, "")
    .replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_ANSWER);
}

type Spent = { state: { usage: { requests: number; inputTokens: number; outputTokens: number } }; lastAgent?: { name: string } | undefined };

export async function answerMessage(work: ChatWork): Promise<void> {
  const { mine, shop, emit, chatId, answerId } = work;
  const now = work.now ?? new Date();
  const views: View[] = [];
  const cardIds: string[] = [];
  const made: Card[] = [];
  const known = new KnownFigures();
  let calls = 0;
  const named = new Map<string, string>();
  const reports: Report[] = [];
  const usage = { model: typeof work.model === "string" ? work.model : "test", requests: 0, input_tokens: 0, output_tokens: 0, agent: "front_desk" };
  const finish = async (text: string, status: "done" | "failed") => {
    // drawn at the end, when it is known which tables were only read for a card
    const wanted = wantedViews(views, made);
    for (const view of wanted) emit({ type: "view", view });
    const parts: Parts = { views: wanted, named: [...named].slice(-12), ...(reports.length === 0 ? {} : { reports }) };
    if (text !== "") emit({ type: "text", text });
    await shop.finishChat({ id: answerId, text, parts, status, usage });
    emit({ type: "done", status });
  };

  const signal = AbortSignal.timeout(work.limitMs ?? LIMIT_MS);
  try {
    const cards = new Cards(shop, mine, work.files);
    const chat = await shop.chat(chatId, FULL + OLDER, null);
    const messages = chat.messages.filter((message) => message.id !== answerId && (message.role === "user" || message.status !== "running"));
    const recent = messages.slice(-FULL);
    const older = messages.slice(0, -FULL);
    for (const message of messages) for (const [id, name] of partsOf(message).named ?? []) {
      named.delete(id);
      named.set(id, name);
    }
    const openCards = messages.flatMap((message) => message.cards).filter((draft) => draft.state === "open")
      .map((draft) => ({ id: draft.id, title: draft.card.title, about: draft.card.name }));
    const run: Run = {
      mine, shop, cards, zone: work.zone, today: dayIn(work.zone, now), now, chatId, answerId, known, named,
      said: messages.filter((message) => message.role === "user").at(-1)?.text ?? "",
      busy: (label) => {
        calls += 1;
        emit({ type: "step", label });
      },
      drawn: (view) => {
        views.push(view);
      },
      reported: (report) => {
        reports.push(report);
      },
      reportOf: async (id) => reports.find((report) => report.id === id) ?? await shop.chatReport(chatId, id).catch((error: unknown) => {
        if (error instanceof BusinessProblem && error.code === "not_found") return null;
        throw error;
      }),
      carded: (card) => {
        cardIds.push(card.id);
        made.push(card.card);
        emit({ type: "card", card });
      },
    };
    const [{ found: files, photos }, places, staff] = await Promise.all([
      filesOf(messages, cards, work), sees(mine, ...PLACES) ? shop.places().then(({ rows }) => rows.map(({ id, name, main }) => ({ id, name, main }))) : [],
      sees(mine, ...STAFF) ? shop.staff({ employee: null, from: run.today, to: run.today, today: run.today })
        .then(({ rows }) => rows.filter((row) => row.left_on === null || row.left_on >= run.today).slice(0, 40).map(({ id, name }) => ({ id, name }))) : [],
    ]);
    const facts: Facts = {
      openCards, named, files, places, staff, photos: [...photos].map(([file_id, { name }]) => ({ file_id, name })),
      reports: messages.flatMap((message) => partsOf(message).reports ?? []).slice(-8).map((report) => ({ report_id: report.id, title: reportTitle(report) })),
      earlier: older.length === 0 && !chat.more ? null
        : `${chat.more ? "(the oldest are left out) " : ""}${older.filter((message) => message.role === "user").map((message) => JSON.stringify(shorten(message.text))).join(", ")}`,
    };
    const newPhoto = (partsOf(messages.filter((message) => message.role === "user").at(-1)!).files ?? []).some((file) => photos.has(file.id));
    known.add([run.today, now.getUTCFullYear()]);
    // the facts name the own limit and the ten minutes of an OK
    if (mine.shop.sections.includes("watch")) known.add([mine.me.discount_limit ?? null, 10]);
    known.add(facts.files.map((file) => [file.rows, file.columns, file.first_rows]));
    for (const message of recent) known.add(message.text);

    const count = (result: Spent) => {
      const spent = result.state.usage;
      usage.requests += spent.requests;
      usage.input_tokens += spent.inputTokens;
      usage.output_tokens += spent.outputTokens;
      usage.agent = result.lastAgent?.name ?? usage.agent;
    };
    let result = await runAgent(buildAgents(run, facts, work.model), recent.map((message) => toItem(message, photos)), { maxTurns: MAX_TURNS, signal });
    count(result);
    const specialist = result.lastAgent;
    if (specialist !== undefined && specialist.name !== "front_desk" && calls === 0 && views.length === 0 && cardIds.length === 0) {
      // the specialist is there to read or prepare something; talk alone cannot be right
      const again = await runAgent(specialist, [...result.history, system(newPhoto ? READ_PHOTO : READ_FIRST)], { maxTurns: MAX_TURNS, signal });
      count(again);
      result = again;
    }
    signal.throwIfAborted();
    let text = cleanText(result.finalOutput ?? "", views.length > 0);

    const strange = known.unknown(text);
    if (strange.length > 0 && result.lastAgent !== undefined) {
      // sent back once, without tools: a second card or table must not appear
      const again = await runAgent(result.lastAgent.clone({ tools: [], handoffs: [] }), [...result.history, system(
        `Check by the app: ${strange.join(", ")} ${strange.length === 1 ? "is" : "are"} in no tool answer of this run. Write your last answer again with figures from the tool answers only. If a figure is not there, leave it out or say that the app does not know it. Do not mention this check.`,
      )], { maxTurns: 1, signal });
      count(again);
      signal.throwIfAborted();
      text = known.onlyKnown(cleanText(again.finalOutput ?? "", views.length > 0));
      if (text === "" && views.length === 0 && cardIds.length === 0) text = NOT_SURE;
    }
    if (text === "" && views.length === 0 && cardIds.length === 0) text = NO_ANSWER;
    await finish(text, "done");
  } catch (error) {
    // the class only: a message can hold names and amounts
    work.log(error instanceof Error ? error.name : "unknown");
    const slow = signal.aborted || error instanceof MaxTurnsExceededError;
    const shown = cardIds.length > 0 || views.length > 0;
    const text = shown ? `${slow ? TOO_LONG : FAILED}`.replace("Nothing was saved.", "Only what you Allow is saved.") : slow ? TOO_LONG : FAILED;
    await finish(text, "failed").catch(() => emit({ type: "done", status: "failed" }));
  }
}
