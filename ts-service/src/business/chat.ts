import { assistant, MaxTurnsExceededError, run as runAgent, system, user, type AgentInputItem, type Model } from "@openai/agents";
import type { Thinking } from "../aiChoice.js";
import { buildAgents, factsParts, type Facts } from "./agents.js";
import { buildOne, ONE, oneAgent, silent, type Opened } from "./one.js";
import { Cards, type Files, type ShownCard } from "./drafts.js";
import { KnownFigures } from "./figures.js";
import { isProblem } from "./problems.js";
import { speechNow, speechOf } from "./rules/speech.js";
import { addAnswer, notAnswered } from "./answered.js";
import { claimsCard, insideWords, outputsOf, ownCalls, passesOn, pricedInstead, saysCannot, withoutClaims, withoutInside } from "./guard.js";
import { Mentions } from "./mentions.js";
import { LOOKS } from "./orderTalk.js";
import { rateLeft } from "./said.js";
import { Hints } from "./hints.js";
import { asksKnownBill, type Clear, type Turn } from "./request.js";
import { allowed, type Run } from "./registry.js";
import { reportTitle, type Report } from "./reports.js";
import { dayIn } from "./rules/dates.js";
import { BusinessProblem, type ChatMessage, type Mine, type ShopDoor } from "./store.js";
import type { Card } from "./cards.js";
import { Twins } from "./twins.js";
import { TOOLS } from "./tools/index.js";
import { BUYING, PLACES, sees, STAFF } from "./tools/reading.js";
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
  /** ideas that were given with it, so that they do not come again */
  hinted?: string[];
};

export type ChatWork = {
  mine: Mine;
  shop: ShopDoor;
  files: Files;
  model: string | Model;
  /** empty: low */
  thinking?: Thinking | undefined;
  zone: string;
  chatId: string;
  answerId: string;
  emit: (event: ChatEvent) => void;
  log: (reason: string) => void;
  now?: Date;
  limitMs?: number;
};

const MAX_TURNS = 12;
const FULL = 20;
const OLDER = 40;
const MAX_ANSWER = 8000;

const FAILED = "Something went wrong. Nothing was saved. Please send it again.";
const TOO_LONG = "This took too long. Nothing was saved. Send it again in small parts.";
const NO_ANSWER = "I did not understand. Please say it another way.";
/** Pictures of one chat that the model gets again with every message. */
const MAX_PHOTOS = 4;
/** An answer that the calls of the run do not support is sent back, at most this often. */
const SEND_BACK = 3;
const READ_FIRST = "Check by the app: you answered without calling any tool. Facts about this shop come only from tools, and a sentence like \"I am checking\" is not an answer. What was looked up before you took over stays valid: use its ids and do the next step now, for a change the card. Only when one thing is missing that no tool can tell you, ask the person for it in one short question.";
/** The front desk may also talk, so there it is only a second look. */
const LOOK_FIRST = "Check by the app: you answered without reading anything of the shop in this answer. Older answers of the chat are not the records of now. When the answer says anything about the shop (stock, a rate, a balance, a sale, an order, a name, how many), read it now with a tool, or hand over to the agent that has it, and answer from that. When it was only talk, a question to the person, how the app works, or a card that is on the screen, write your answer again as it was.";
const NO_CARD = "Check by the app: your answer says that a card is ready or that something was saved, but no card was made in this answer. The person would look for it and lose the entry. Call the prepare tool for this work now, or hand over to the agent that has it. When something is missing, ask for it. When you mean an older card that is still open, say which one.";
const BILL_KNOWN = "Check by the app: your answer asks which bill is meant, but it is found already: it is the only one that fits. Ask only for what the tool named as not said, in one short question, and name the bill in it so that the person sees which one it is.";
const NO_TEAM = "Check by the app: your answer sends the person to somebody else in this chat. There is nobody behind you: you are the one who does this work, with your tools. Do it now; when it needs another agent, hand over yourself. When this role may not do it, name the role that may.";
const leftOut = (open: readonly string[], cards: readonly { id: string; about: string }[]) => `Check by the app: the message also says ${open.join(", ")}, and that is on no card. ${cards.length === 0 ? "" : `These cards are made and stay, never make them again: ${cards.map((card) => `${card.about} (${card.id})`).join("; ")}. `}Go through the message part by part. For every part that is still open do its own work now, with its own card; when another agent has the tool, hand over. When a part lacks something, ask for all of it in one short question. When it belongs on a card that is made, make that card again complete, with its id in replaces_card. When it was only mentioned in passing, leave it. Then write one answer about everything, and name what is still open.`;
const RATE_LEFT = {
  purchase: "Check by the app: the message also names the purchase rate, and no card for it was made. Call prepare_purchase_rate for it now. Its price can stand in an earlier message: a price that you asked about belongs to the rate that the answer names. When the price was never said, ask for it. When the person only said that it is right as it is, leave it. Then write one answer about everything.",
  selling: "Check by the app: the message also names a selling rate with its price, and no card for it was made. Call prepare_selling_rate for it now. When the person only said that it is right as it is, leave it. Then write one answer about everything.",
};
const NOT_PRICE = "Check by the app: the person asked how many there are, and your answer gives only a price. Answer with the quantity: in_stock of exactly this product, size and colour from the tool answer. Leave the price out.";
const canDo = (tools: readonly string[]) => `Check by the app: your answer says that something cannot be done, but you did not try any card tool. You have these: ${tools.join(", ")}. When one of them does what the person asked, call it now. When the person asked for something that none of them does, or this role may not do, write your answer again as it was.`;
/** Only when the model kept saying it; better than a person who waits for a card. */
const CARD_MISSING = "No card was made. Please send it once more.";
const READ_PHOTO = "Check by the app: you answered without calling any tool. When the photo is a readable supplier bill, read it line by line and call check_bill now. When it cannot be read or is something else, say in one or two sentences what it is and what you need.";
const NOT_SURE = "I am not sure about the numbers, so I did not write them. Please ask again.";

/** The same words for the one agent: it opens a group where a specialist took over. */
const alone = (text: string) => text.replaceAll("hand over to the agent that has it", "open the group that has it").replace("when it needs another agent, hand over yourself", "open the group that has them")
  .replace("when another agent has the tool, hand over", "open the group that has the tool");

const TRADES = ["sale", "order", "order_status", "quotation", "given_sold"];
/** What the person wrote since the last card of a sale, an order or an offer: "retail" of the one before says nothing about the next. */
/** Each message of the person with the cards that its answer made. */
const turnsOf = (messages: readonly ChatMessage[]): Turn[] => {
  const turns: (Turn & { cards: Turn["cards"][number][] })[] = [];
  for (const message of messages) {
    if (message.role === "user") turns.push({ id: message.id, text: message.text, file: (partsOf(message).files ?? []).length > 0, reply: "", cards: [] });
    else {
      turns.at(-1)?.cards.push(...message.cards.map((draft) => ({ kind: draft.kind, state: draft.state, name: draft.card.name })));
      if (turns.length > 0) turns.at(-1)!.reply = message.text;
    }
  }
  return turns;
};
const afterCard = (messages: readonly ChatMessage[]) => messages.slice(messages.map((message) => message.cards.some((draft) => TRADES.includes(draft.kind))).lastIndexOf(true) + 1)
  .filter((message) => message.role === "user").map((message) => message.text);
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

/** More thinking takes longer. The database gives an answer up after 4 minutes, so the longest stays below that. */
export const LIMIT_MS: Record<Thinking, number> = { low: 120_000, medium: 150_000, high: 210_000 };

type Spent = { state: { usage: { requests: number; inputTokens: number; outputTokens: number } }; lastAgent?: { name: string } | undefined };

export async function answerMessage(work: ChatWork): Promise<void> {
  const { mine, shop, emit, chatId, answerId } = work;
  const now = work.now ?? new Date();
  const views: View[] = [];
  const cardIds: string[] = [];
  const made: Card[] = [];
  /** tools that were called for this answer */
  let used = 0;
  const kinds: string[] = [];
  const known = new KnownFigures();
  const read = new KnownFigures();
  let settledNow: Clear | null = null;
  const named = new Map<string, string>();
  const reports: Report[] = [];
  let hints: Hints | null = null;
  const usage = { model: typeof work.model === "string" ? work.model : "test", requests: 0, input_tokens: 0, output_tokens: 0, agent: "front_desk" };
  const hinted = (): Parts => {
    // beside a card only its own idea is said, so the others may come later
    const keys = hints === null ? [] : [...(made.length > 0 ? hints.besideCard : hints.given), ...hints.asked];
    return keys.length === 0 ? {} : { hinted: keys };
  };
  const finish = async (text: string, status: "done" | "failed") => {
    // drawn at the end, when it is known which tables were only read for a card
    const wanted = wantedViews(views, made);
    for (const view of wanted) emit({ type: "view", view });
    const parts: Parts = { views: wanted, named: [...named].slice(-12), ...(reports.length === 0 ? {} : { reports }), ...hinted() };
    if (text !== "") emit({ type: "text", text });
    await shop.finishChat({ id: answerId, text, parts, status, usage });
    emit({ type: "done", status });
  };

  const signal = AbortSignal.timeout(work.limitMs ?? LIMIT_MS[work.thinking ?? "low"]);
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
    hints = new Hints(new Set(messages.flatMap((message) => partsOf(message).hinted ?? [])), mine.me.role === "owner" || mine.me.role === "manager");
    const stored = messages.flatMap((message) => message.cards);
    const waiting = stored.filter((draft) => draft.state === "open");
    const openCards = waiting.map((draft) => ({ id: draft.id, title: draft.card.title, about: draft.card.name }));
    const run: Run = {
      mine, shop, cards, zone: work.zone, today: dayIn(work.zone, now), now, chatId, answerId, known, read, named,
      said: messages.filter((message) => message.role === "user").at(-1)?.text ?? "",
      asked: messages.filter((message) => message.role === "assistant").at(-1)?.text ?? "",
      heard: messages.filter((message) => message.role === "user").map((message) => message.text),
      // what was said for a sale that is saved says nothing about the next one
      job: messages.slice(messages.map((message) => message.cards.some((draft) => draft.state === "saved")).lastIndexOf(true) + 1).filter((message) => message.role === "user").map((message) => message.text),
      work: afterCard(messages), kept: null, corrects: false, openCard: null, dayOfCard: null, turns: turnsOf(messages),
      sold: stored.filter((draft) => draft.state === "saved" && draft.kind !== "sale_return" && draft.kind !== "sale_cancel").flatMap((draft) => draft.result?.sale_no ?? []).at(-1) ?? null,
      twins: new Twins(waiting),
      mentions: undefined as unknown as Mentions, hints,
      made: () => made.map((card) => about({ card })),
      cleared: (clear) => {
        settledNow = clear;
      },
      busy: (label) => {
        used += 1;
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
        kinds.push(card.kind);
        emit({ type: "card", card });
      },
    };
    const [{ found: files, photos }, places, staff] = await Promise.all([
      filesOf(messages, cards, work), sees(mine, ...PLACES) ? shop.places().then(({ rows }) => rows.map(({ id, name, main }) => ({ id, name, main }))) : [],
      sees(mine, ...STAFF) ? shop.staff({ employee: null, from: run.today, to: run.today, today: run.today })
        .then(({ rows }) => rows.filter((row) => row.left_on === null || row.left_on >= run.today).slice(0, 40).map(({ id, name }) => ({ id, name }))) : [],
    ]);
    run.mentions = new Mentions(run.said, shop, sees(mine, ...BUYING), staff.map(({ name }) => name));
    const facts: Facts = {
      openCards, named, files, places, staff, photos: [...photos].map(([file_id, { name }]) => ({ file_id, name })),
      reports: messages.flatMap((message) => partsOf(message).reports ?? []).slice(-8).map((report) => ({ report_id: report.id, title: reportTitle(report) })),
      speech: speechNow(messages.filter((message) => message.role === "user").reverse().map((message) => message.text)),
      earlier: older.length === 0 && !chat.more ? null
        : `${chat.more ? "(the oldest are left out) " : ""}${older.filter((message) => message.role === "user").map((message) => JSON.stringify(shorten(message.text))).join(", ")}`,
    };
    const newPhoto = (partsOf(messages.filter((message) => message.role === "user").at(-1)!).files ?? []).some((file) => photos.has(file.id));
    known.add([run.today, now.getUTCFullYear()]);
    // the facts name the own limit and the ten minutes of an OK
    known.add([mine.me.discount_limit ?? null, 10]);
    known.add(facts.files.map((file) => [file.rows, file.columns, file.first_rows]));
    read.add(facts.files.map((file) => [file.rows, file.columns, file.first_rows]));
    for (const message of recent) known.add(message.text);
    // what may be said without reading: the facts, the person's own words and the cards of this chat. An older answer is no record
    const own = [run.today, now.getUTCFullYear(), mine.me.discount_limit ?? null, 10];
    const plain = new KnownFigures();
    plain.add(own);
    const unread = new KnownFigures();
    unread.add([...own, ...run.heard, ...stored.map((draft) => draft.card), ...facts.files.map((file) => [file.rows, file.columns, file.first_rows])]);

    const count = (result: Spent) => {
      const spent = result.state.usage;
      usage.requests += spent.requests;
      usage.input_tokens += spent.inputTokens;
      usage.output_tokens += spent.outputTokens;
      usage.agent = result.lastAgent?.name ?? usage.agent;
    };
    const one = oneAgent();
    const opened: Opened = new Map();
    const parts = factsParts(run, facts);
    const first = one ? await buildOne(run, parts.lasting.join("\n"), work.model, opened, work.thinking) : buildAgents(run, facts, work.model, work.thinking);
    const history = recent.map((message) => toItem(message, photos));
    // what changes with every message stands at the end, so that everything before it stays cached
    let result = await runAgent(first, one ? [...history, system(`# What the app knows now, beside the facts above\n${parts.now.join("\n")}`)] : history, { maxTurns: MAX_TURNS, signal });
    const mute = (agent: NonNullable<typeof result.lastAgent>) => (one ? silent(agent as typeof first) : agent.clone({ tools: [], handoffs: [] }));
    count(result);
    /** Which part of the answer the run does not support; null when it is fine. */
    const wrong = async (): Promise<string | null> => {
      const agent = result.lastAgent;
      const answer = result.finalOutput ?? "";
      if (agent !== undefined && cardIds.length > 0 && !askedRate) {
        const left = rateLeft(run.said, kinds);
        if (left !== null && !ownCalls(result.newItems).includes(left === "purchase" ? "prepare_purchase_rate" : "prepare_selling_rate")) return RATE_LEFT[left];
      }
      if (agent !== undefined && cardIds.length + views.length > 0 && askedLeft < cardIds.length + 1) {
        // a part that the answer only names is still open: the words of the answer count after the AI has looked once
        const open = await run.mentions.open(cardIds.length > 0 && askedLeft === 0 ? JSON.stringify(views) : `${JSON.stringify(views)} ${answer}`);
        if (open.length > 0) { askedLeft = cardIds.length + 1; return leftOut(open, made.map((card, at) => ({ id: cardIds[at]!, about: about({ card }) }))); }
      }
      if (agent === undefined || cardIds.length > 0) return null;
      if (!askedBill && asksKnownBill(answer, settledNow)) return BILL_KNOWN;
      const own = ownCalls(result.newItems);
      outputs.push(...outputsOf(result.newItems));
      const desk = agent.name === "front_desk" || agent.name === ONE;
      if (!desk && own.length === 0 && !back) return newPhoto ? READ_PHOTO : READ_FIRST;
      if (agent.name === ONE && newPhoto && own.length === 0 && !back) return READ_PHOTO;
      // figures that the facts name themselves need no reading
      if (desk && used === 0 && own.length === 0 && !back && (/\d/.test(answer) ? plain.unknown(answer).length > 0 : LOOKS.test(run.said))) return LOOK_FIRST;
      if (!askedCount && own.includes("find_product") && pricedInstead(run.said, answer)) return NOT_PRICE;
      if (!askedAnswer && views.length === 0) {
        const left = notAnswered(run.said, answer, outputs);
        if (left !== null) { askedAnswer = true; return left; }
      }
      if (!askedTeam && passesOn(answer)) return NO_TEAM;
      // an older card may be meant, so there it is asked only once
      if (askedCard < (stored.length === 0 ? 2 : 1) && claimsCard(answer)) return NO_CARD;
      const tools = (agent.name === ONE ? [...canUse] : agent.tools.map((item) => item.name)).filter((name) => name.startsWith("prepare_") && canUse.has(name));
      return tools.length > 0 && !triedCard && !own.some((name) => name.startsWith("prepare_")) && saysCannot(answer) ? canDo(tools) : null;
    };
    const canUse = new Set(TOOLS.filter((item) => allowed(item, mine)).map((item) => item.name));
    /** sent back before, and sent back for "cannot": each only once */
    let back = false;
    let triedCard = false;
    let askedCard = 0;
    let askedTeam = false;
    let askedCount = false;
    let askedAnswer = false;
    const outputs: string[] = [];
    /** how many cards there were when the open parts were sent back: only new cards are a reason to look again */
    let askedLeft = 0;
    let askedRate = false;
    let askedBill = false;
    for (let turn = 0; turn < SEND_BACK; turn += 1) {
      const before = askedLeft;
      const why = await wrong();
      if (why === null || result.lastAgent === undefined) break;
      if (why === RATE_LEFT.purchase || why === RATE_LEFT.selling) askedRate = true;
      else if (askedLeft !== before || why.startsWith("Check by the app: the message asks for")) { /* noted there */ }
      else if (why === BILL_KNOWN) askedBill = true;
      else if (why === NO_CARD) askedCard += 1;
      else if (why === NOT_PRICE) askedCount = true;
      else if (why === NO_TEAM) askedTeam = true;
      else if (why !== READ_FIRST && why !== READ_PHOTO && why !== LOOK_FIRST) triedCard = true;
      back = true;
      result = await runAgent(result.lastAgent, [...result.history, system(one ? alone(why) : why)], { maxTurns: MAX_TURNS, signal });
      count(result);
    }
    signal.throwIfAborted();
    let text = cleanText(result.finalOutput ?? "", views.length > 0);

    // asked twice and still not there: the app writes the figure itself
    if (askedAnswer && views.length === 0 && cardIds.length === 0) text = addAnswer(run.said, text, outputs, mine.shop.currency);

    // nothing was read for this answer: then a figure of an older answer is no fact
    const valid = used === 0 ? unread : known;
    const strange = valid.unknown(text);
    if (strange.length > 0 && result.lastAgent !== undefined) {
      // sent back once, without tools: a second card or table must not appear
      const again = await runAgent(mute(result.lastAgent), [...result.history, system(
        `Check by the app: ${strange.join(", ")} ${strange.length === 1 ? "is" : "are"} in no tool answer of this run. Write your last answer again with figures from the tool answers only. If a figure is not there, leave it out or say that the app does not know it. Do not mention this check.`,
      )], { maxTurns: 1, signal });
      count(again);
      signal.throwIfAborted();
      text = valid.onlyKnown(cleanText(again.finalOutput ?? "", views.length > 0));
      if (text === "" && views.length === 0 && cardIds.length === 0) text = NOT_SURE;
    }
    // after a handoff the model sometimes answers in the language of its examples
    const hindi = /[\u0900-\u097F]/;
    const [asked, heard] = [facts.speech, hindi.test(text) && !hindi.test(run.said) ? "Hindi" : speechOf(text)];
    if (asked !== null && heard !== null && heard !== asked && text.length <= 400 && !/["“”]/.test(text) && !/english|urdu/i.test(run.said) && result.lastAgent !== undefined) {
      const again = await runAgent(mute(result.lastAgent), [...result.history, system(
        `Check by the app: the newest message is in ${asked}, but your last answer is not. Write the same answer in ${asked}, with the same content and figures. Do not mention this check.`,
      )], { maxTurns: 1, signal }).catch(() => null);
      signal.throwIfAborted();
      if (again !== null) {
        count(again);
        text = known.onlyKnown(cleanText(again.finalOutput ?? "", views.length > 0)) || text;
      }
    }
    // the person never reads how the app works inside
    const theirs = [...run.heard, ...named.values()].join("\n");
    const inside = insideWords(text, theirs);
    if (inside.length > 0 && result.lastAgent !== undefined) {
      const again = await runAgent(mute(result.lastAgent), [...result.history, system(
        `Check by the app: your last answer shows inside words (${inside.join(", ")}). The person does not know them. Write the same answer again in easy words, with the same content and figures. Do not mention this check.`,
      )], { maxTurns: 1, signal }).catch(() => null);
      signal.throwIfAborted();
      if (again !== null) {
        count(again);
        text = known.onlyKnown(cleanText(again.finalOutput ?? "", views.length > 0)) || text;
      }
      text = withoutInside(text, insideWords(text, theirs));
    }
    // "saved" can be true for a card that was allowed before
    const [noCard, noneSaved] = [cardIds.length === 0 && waiting.length === 0, stored.length === 0];
    if (noCard && claimsCard(text, noneSaved)) text = [withoutClaims(text, noneSaved), CARD_MISSING].filter((part) => part !== "").join("\n\n");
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
