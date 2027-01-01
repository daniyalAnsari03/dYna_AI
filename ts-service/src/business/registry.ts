import { offered, offeredSets, openOffer } from "./offer.js";
import { askedFor } from "./rules/shortWords.js";
import { alsoNamed, forOneOnly, everyColour, guessedPart, otherPiece, whyLess, strangeId } from "./nameSearch.js";
import { withTotals } from "./rules/totals.js";
import { existsSync, readFileSync } from "node:fs";
import { tool, type FunctionTool } from "@openai/agents";
import { z } from "zod";
import type { Cards, ShownCard } from "./drafts.js";
import type { KnownFigures } from "./figures.js";
import type { Inputs } from "./inputs.js";
import { isProblem, problem, type Problem } from "./problems.js";
import type { Role, Section } from "./rules/roles.js";
import { BusinessProblem, type DraftKind, type Mine, type ShopDoor } from "./store.js";
import type { Report } from "./reports.js";
import type { Mentions } from "./mentions.js";
import { shortHint, type Hints } from "./hints.js";
import { shortDay } from "./rules/dates.js";
import { ORDER, SALE, thaanOffer } from "./orderTalk.js";
import { thaansSaid } from "./said.js";
import { clearIn, notSaid, requestOf, ruleOf, saidField, saidSample, settle, withUsual, type Clear, type Known, type Turn } from "./request.js";
import { shortNow } from "./paper.js";
import { customersIn } from "./whose.js";
import { Twins } from "./twins.js";
import type { View } from "./views.js";

/**
 * All tools of dYna Business in one list (plan, section 5). `defineTool` does not
 * compile without a name, a description, a schema, roles, sections, a step and an
 * example, and `checkRegistry` stops the service when a skill is missing.
 */

export const AGENTS = ["front_desk", "stock", "sales", "purchase", "accounts", "reports"] as const;
export type AgentId = (typeof AGENTS)[number];
export const SPECIALISTS = AGENTS.filter((id): id is Exclude<AgentId, "front_desk"> => id !== "front_desk");

/** Steps of the plan that are finished and switched on. */
export const BUILT_STEP = 7;
export type Step = 2 | 3 | 4 | 5 | 6 | 7;

/** Everything one message of one person may touch. */
export type Run = {
  mine: Mine;
  shop: ShopDoor;
  cards: Cards;
  zone: string;
  /** today for the person, YYYY-MM-DD */
  today: string;
  now: Date;
  chatId: string;
  answerId: string;
  /** the message that is answered now, in the person's words */
  said: string;
  /** what the app answered last, so that a question is not asked twice */
  asked: string;
  /** what the person wrote in this chat, the newest last */
  heard: readonly string[];
  /** the messages about the work of now: everything since the last card that was saved, the newest last */
  job: readonly string[];
  /** the messages about the sale, order or offer of now: only what came after the last such card, unless that card is corrected */
  work: readonly string[];
  /** the rate of the card that is corrected now */
  kept: "retail" | "wholesale" | null;
  /** an open card is corrected now, so what stands on it was said */
  corrects: boolean;
  /** what that card says, and its day */
  openCard: string | null;
  dayOfCard: string | null;
  /** every message of the person with the cards of its answer, the newest last: whose job is it? */
  turns: readonly Turn[];
  /** the newest bill that was saved in this chat */
  sold: number | null;
  /** what is settled for the card that waits for an answer of the person */
  cleared: (clear: Clear | null) => void;
  known: KnownFigures;
  /** only what the records said in this answer: a figure of another job does not become a fact by being in the chat */
  read: KnownFigures;
  /** products that were named, for the next message of this chat */
  named: Map<string, string>;
  /** what the page shows while a tool works */
  busy: (label: string) => void;
  drawn: (view: View) => void;
  /** kept with the answer, so that its file shows the same figures later */
  reported: (report: Report) => void;
  /** a report that was made in this chat, also in an earlier answer */
  reportOf: (id: string) => Promise<Report | null>;
  carded: (card: ShownCard) => void;
  /** the cards of this answer in words */
  made: () => string[];
  /** cards of this chat that still wait, to notice the same work prepared twice */
  twins: Twins;
  /** names and amounts of the message, looked for on the cards of this answer */
  mentions: Mentions;
  /** ideas that the app has beside the answer */
  hints: Hints;
};

export type Answer = {
  /** for the model */
  data: Record<string, unknown>;
  /** drawn by the server when the model asked for it */
  view?: View;
  /** several lists that were asked for at once */
  views?: View[];
};

const SHOW = {
  none: "none: the rows are for you, to find an id, to check something before a card, to count, or to answer in one sentence; take this whenever the person did not ask to see these rows",
  table: "table: the person asked to see exactly these rows, a list, a ledger, a comparison",
  chart: "chart: a change over days or months, or names against each other",
  dashboard: "dashboard: an overview or several key figures were asked for",
} as const;
export type Show = keyof typeof SHOW;

type Common<S extends z.ZodRawShape> = {
  name: string;
  /** the agents that have it */
  agents: readonly AgentId[];
  /** a few words for the agent that hands over: "add or change a product" */
  short: string;
  description: string;
  input: S;
  roles: readonly Role[];
  /** hidden while all of these are switched off */
  sections: readonly Section[];
  step: Step;
  /** what a person says, and the exact input for it */
  example: { say: string; /** the words of `say` for each value that the person decides */ words?: Record<string, string>; input: z.input<z.ZodObject<S>>; /** how these words want it drawn; without it the richest way */ show?: Show };
  /** for the page while it works */
  busy: string;
  /** what comes to it in a shop that uses sizes and colours; a shop without them never sees it */
  sizes?: { text: string; input?: z.ZodRawShape; example?: { say: string; words?: Record<string, string>; input: object } };
};
type Reads<S extends z.ZodRawShape> = Common<S> & {
  does: "read";
  show: readonly Show[];
  /** missing until its step is built */
  run?: (input: z.output<z.ZodObject<S>>, run: Run, show: Show) => Promise<Answer | Problem>;
};
type Prepares<S extends z.ZodRawShape> = Common<S> & {
  does: "prepare";
  /** missing until its step is built */
  card?: DraftKind;
  /** the simple case of this tool: another card, and values that the custom of the shop settles, so they are not asked */
  single?: { is: (input: z.output<z.ZodObject<S>>) => boolean; card: DraftKind; usual: Readonly<Record<string, string>> };
  toInput?: (input: Known<z.output<z.ZodObject<S>>>, run: Run) => Inputs[DraftKind] | Problem | Promise<Inputs[DraftKind] | Problem>;
};
/** What the model reads of a tool. */
type Face = { description: string; parameters: z.ZodObject; example: { say: string; input: unknown } };

export type Tool = {
  name: string;
  agents: readonly AgentId[];
  short: string;
  description: string;
  does: "read" | "prepare";
  parameters: z.ZodObject;
  roles: readonly Role[];
  sections: readonly Section[];
  step: Step;
  example: { say: string; input: unknown };
  busy: string;
  /** the same tool in a shop with sizes and colours */
  sized: Face | null;
  ready: boolean;
  execute: (input: unknown, run: Run) => Promise<Answer | Problem>;
};

export function defineTool<S extends z.ZodRawShape>(spec: Reads<S> | Prepares<S>): Tool {
  // what only the person decides is read from the form, the same way for every tool that saves
  const rule = spec.does === "prepare" ? ruleOf(spec.agents, spec.input) : null;
  const said = rule === null ? null : saidField(rule);
  const extra: z.ZodRawShape = spec.does === "read"
    ? { show: z.enum(spec.show as [Show, ...Show[]]).describe(`How the app draws the rows for the person. ${spec.show.map((item) => SHOW[item]).join("; ")}.`) }
    : { ...(said === null ? {} : { said }), replaces_card: z.string().uuid().nullable().describe("The id of the open card that this one corrects, from the open cards in the facts; null for anything new.") };
  const parameters = z.object({ ...spec.input, ...extra });
  const { name, agents, short, description, does, roles, sections, step, busy, sizes } = spec;
  const exampleOf = ({ say, words, input }: { say: string; words?: Record<string, string>; input: object }) => ({
    say, input: { ...input, ...(does === "read" ? { show: spec.example.show ?? (name.startsWith("find_") ? "none" : (spec as Reads<S>).show.at(-1)) } : { ...(rule === null || said === null ? {} : { said: saidSample(rule, words ?? {}) }), replaces_card: null }) },
  });
  const example = exampleOf(spec.example);
  const sized: Face | null = sizes === undefined ? null : {
    description: `${description} ${sizes.text}`, parameters: z.object({ ...spec.input, ...sizes.input, ...extra }), example: exampleOf(sizes.example ?? spec.example),
  };
  return {
    name, agents, short, description, does, parameters, roles, sections, step, busy, example, sized,
    ready: spec.does === "read" ? spec.run !== undefined : spec.card !== undefined,
    async execute(raw, run) {
      const { show, replaces_card, ...input } = (sized !== null && usesSizes(run.mine) ? sized.parameters : parameters).parse(raw) as Record<string, unknown>;
      if (spec.does === "read") {
        if (spec.run === undefined) throw new Error(`${name} is not built`);
        return spec.run(input as never, run, show as Show);
      }
      if (spec.card === undefined) throw new Error(`${name} is not built`);
      const single = spec.single !== undefined && spec.single.is(input as never) ? spec.single : null;
      const kind = single?.card ?? spec.card;
      const ruled = single === null ? rule! : withUsual(rule!, single.usual);
      // only a card that is still open can be corrected; an older id is no reason to stop
      const replaces = run.twins.isOpen(replaces_card) ? replaces_card as string : null;
      // what was said for the card before counts for its correction, and for nothing else
      const open = replaces === null ? null : run.twins.wordsOf(replaces);
      const base: Run = replaces === null ? run : { ...run, kept: run.twins.rateOf(replaces), corrects: true, openCard: open?.all ?? null, dayOfCard: open?.day ?? null };
      const request = await requestOf(base, ruled, kind, newName(input));
      const about: Run = { ...base, work: request.texts, job: request.texts };
      const unnamed = () => everyColour(run, name, raw) ?? guessedPart(run, name, raw);
      const { said: words = null, from_quotation = null, ...values } = input;
      const split = ownCard(name, values, about);
      if (split !== null) return split;
      const offer = from_quotation === null ? null : await fromOffer(run, from_quotation as number, values);
      if (isProblem(offer)) return offer;
      const settled = await settle(name, offer === null ? ruled : { ...ruled, ask: ruled.ask.filter((key) => key !== "price_kind" && key !== "goods") }, offer === null ? values : offer.rest, words as Record<string, string | null> | null, about, request);
      if (isProblem(settled)) return settled;
      if (offer !== null) settled.input.price_kind = offer.price_kind;
      const wanted = spec.toInput === undefined ? (settled.input as unknown as Inputs[DraftKind]) : await spec.toInput(settled.input as never, about);
      if (settled.missing.length > 0) {
        const more = isProblem(wanted) ? wanted : await run.cards.try(kind, wanted as never);
        // a wrong id or tool is for the model to put right, nothing to ask the person
        if (more !== null && ["wrong_tool", "not_allowed", "not_found", "name_taken"].includes(more.problem)) return more;
        // an order that cannot go out needs no answer about its payment
        if (kind === "order_status" && more?.problem === "too_little") return more;
        const clear = more !== null && more.problem !== "same" ? null : { ...await clearIn(run, settled.input), ...(offer === null ? {} : { offer: `${offer.price_kind} and the prices, as they stand in quotation ${String(from_quotation)}` }) };
        run.cleared(clear);
        const short = ["sale", "order", "quotation"].includes(kind) && !more?.problem.startsWith("too_little") ? await shortNow(run, settled.input) : null;
        const question = notSaid(settled.missing, more, clear, short), part = unnamed();
        // everything that is missing is one question
        return part === null ? question : { ...question, say: `${part.say.replace(" No card was made.", "")} ${question.say}` };
      }
      if (isProblem(wanted)) return wanted;
      const part = unnamed();
      if (part !== null) return part;
      let checked: string | null = null;
      const result = await run.cards.prepare(kind, wanted as never, {
        chatId: run.chatId, answerId: run.answerId, replaces,
        twin: async (card, payload) => {
          const other = "sale_no" in values || "order_no" in values ? await otherOwner(run, card.name) : null;
          if (other !== null) return other;
          const twin = replaces === null ? run.twins.check(kind, card, payload) : run.twins.repeats(replaces, payload) ? SAME_CARD : null;
          // a call that was sent back is not the one that makes the card
          if (!isProblem(twin)) checked = JSON.stringify(payload);
          return twin ?? await sameOrder(run, kind, payload);
        },
      }).catch((error: unknown) => { if (checked !== null) run.twins.done(kind, checked); throw error; });
      if (isProblem(result)) { if (checked !== null) run.twins.done(kind, checked); return result; }
      const { draft, facts, short } = result;
      run.carded(draft);
      run.mentions.add(draft.card);
      run.twins.add(draft, replaces, checked ?? "");
      if (checked !== null) run.twins.done(kind, checked);
      return {
        data: {
          card_shown: true, saved: false, draft_id: draft.id, ...facts,
          ...countNote(about, kind, wanted), ...waitingNote(run),
          ...(kind === "order" || kind === "quotation" ? await thaanOffer(run, (wanted as { items: { product_id?: string }[] }).items, (wanted as { note: string | null }).note) : {}),
          ...run.hints.beside(kind === "order" ? shortHint(short, (wanted as unknown as { deliver_on: string | null }).deliver_on) : null),
          lines: draft.card.lines, total: draft.card.total, warnings: draft.card.warnings,
          ...(draft.ok === null ? {} : { needs_an_ok: draft.ok.say }),
          next: draft.ok === null
            ? "The card is on the screen and nothing is saved yet. Say in one short sentence what it is for. Do not repeat its figures."
            : `The card is on the screen, but it cannot be saved yet, for the reason in needs_an_ok. Say in one or two short sentences what the reason is and that this person now presses "Ask for OK" on the card, and that ${draft.ok.who} then allows it or not. The person you talk to presses that button, not ${draft.ok.who}. You cannot ask for it and cannot allow it.`,
        },
      };
    },
  };
}

/** The rate and the prices of an accepted price offer, so that neither is asked for again. */
async function fromOffer(run: Run, no: number, values: Record<string, unknown>): Promise<{ price_kind: "retail" | "wholesale"; rest: Record<string, unknown> } | Problem> {
  const old = !run.mine.shop.sections.includes("quotations") ? problem("not_found", `There is no quotation ${no}.`, "Send null in from_quotation.") : await openOffer(run.shop, no, (values.person_id ?? null) as string | null);
  if (isProblem(old)) return old;
  const items = (values.items ?? []) as { product_id: string; unit: string; price: number | null; discount: number | null }[];
  const sets = (values.sets ?? null) as NonNullable<Inputs["sale"]["sets"]> | null;
  if (items.some((item) => !old.items.some((line) => line.product_id === item.product_id)) || sets?.some((set) => !old.items.some((line) => line.set?.id === set.set_id))) {
    return problem("not_in_the_quotation", `Not every product of this card stands in quotation ${no}.`, "Send null in from_quotation; then ask what the app names as not said.");
  }
  const { price_kind: _asked, ...rest } = values;
  return { price_kind: old.price_kind, rest: { ...rest, items: offered(old, items), ...(sets === null ? {} : { sets: offeredSets(old, sets) }) } };
}

/** A paper by its number, and the message names a customer that it does not belong to: the model looks once more. */
async function otherOwner(run: Run, name: string | null): Promise<Problem | null> {
  if (name === null) return null;
  const said = (await customersIn(run.shop, run.said)).flat();
  if (said.length === 0 || said.some((one) => one.name === name) || !run.mentions.once(`paper of ${name}`)) return null;
  const names = [...new Set(said.map((one) => one.name))].join(", ");
  return problem("other_person", `This paper belongs to ${name}, and the message names ${names}. No card was made.`,
    `Look for the paper of ${names} and call the tool again with its number. When the person did mean this paper, call it again exactly as before.`);
}

const SAME_CARD = problem("same_card", "This would be exactly the card that is on the screen already, so no new card was made.",
  "Do not call it again. When something on that card is not what the person wanted, say what in one short sentence and ask for it.");

const ARRIVED = /(?<!\p{L})(?:a+y[aei]\p{L}{0,2}|a+gay?\p{L}{1,2}|aa? ga\p{L}*|came|arrived|received|bought|khar[ei]+d\p{L}*|(?:maal )?mangw?a?y\p{L}*|purchased?|supplied|utha\p{L}*)(?!\p{L})|آیا|آئے|خرید|आया|आए|खरीद/iu;
const AMOUNT = /\p{N}/u;
/**
 * One job, one card: somebody or something new that is needed only for this bill, sale or order stands on its card. A card
 * of its own would need one more Allow, and the goods could be saved without it. The AI looks once more; when the person
 * wants only the supplier, customer or product, the same call passes.
 */
function ownCard(name: string, values: Record<string, unknown>, run: Run): Problem | null {
  const plain = (field: string) => (values[field] ?? null) === null;
  const text = run.work.filter((one) => AMOUNT.test(one.replace(/\+?\d[\d\s-]{8,}/g, ""))).join(" \n ");
  if (run.corrects || text === "") return null;
  // the sections and roles of the tool that would take the whole job
  const may = (tool: string) => ({ prepare_purchase: ["purchases", "owner manager accounts"], prepare_order: ["orders", "owner manager salesman"], prepare_sale: ["sales", "owner manager salesman"] } as Record<string, [Section, string]>)[tool]!
    .every((one, at) => (at === 0 ? run.mine.shop.sections.includes(one as Section) : one.split(" ").includes(run.mine.me.role)));
  const [what, tool, how] =
    name === "prepare_supplier" && plain("person_id") && plain("opening_balance") && ARRIVED.test(text) ? ["supplier", "prepare_purchase", "person_id null and the name in new_name"]
    : (name === "prepare_product" || name === "prepare_sized_product") && plain("product_id") && plain("style_id") && ARRIVED.test(text) && /(?<!\p{L})(?:supplier|party|sup?pla?yer)(?!\p{L})/iu.test(text) ? ["product", "prepare_purchase", "the product in new_product of its line"]
    : name === "prepare_customer" && plain("person_id") && plain("opening_balance") && plain("credit_limit") && (ORDER.test(text) || SALE.test(text)) ? ["customer", ORDER.test(text) ? "prepare_order" : "prepare_sale", "person_id null and the name in new_name"]
    : [null, "", ""];
  if (what === null || !may(tool) || !run.mentions.once(`one card ${name}`)) return null;
  return problem("one_card", `The same job also has goods, so a card only for the ${what} would split it in two. No card was made.`,
    `Put everything on one card: ${tool} with ${how}. Only when the person wants nothing but the ${what} saved now, call this tool again exactly as before.`);
}

/** The name of a customer, product or worker that this card adds: his job begins where he was named first. */
function newName(input: Record<string, unknown>): string | null {
  const ids = ["person_id", "product_id", "style_id", "employee_id", "set_id"].filter((field) => field in input);
  return ids.length > 0 && ids.every((field) => input[field] === null) && typeof input.name === "string" ? input.name : typeof input.new_name === "string" ? input.new_name : null;
}

/** The customer has an open order with the same goods, the same total and the same day: the person says whether it is a second one. */
async function sameOrder(run: Run, kind: DraftKind, payload: unknown): Promise<Problem | string | null> {
  if (kind !== "order") return null;
  type Goods = { id?: string; product_id?: string; base_qty: number };
  const goods = (items: readonly Goods[]) => items.map((item) => `${item.id ?? item.product_id} ${item.base_qty}`).sort().join("|");
  const mine = payload as { person_id: string; for_day: string | null; total: number; items: Goods[] };
  const { rows } = await run.shop.orders({ kind: "order", state: "open", person: mine.person_id, today: run.today, limit: 50, offset: 0 });
  for (const row of rows.filter((one) => one.total === mine.total && one.for_day === mine.for_day)) {
    const { items, person } = await run.shop.order("order", row.no);
    if (goods(items.map(({ product_id, base_qty }) => ({ product_id, base_qty }))) !== goods(mine.items)) continue;
    const same = `${person?.name ?? "This customer"} already has the same open order: order ${row.no}`;
    if (run.hints.wasAsked(`same order ${row.no}`)) return `${same}.`;
    return problem("same_order", `${same}, with the same goods, the same total${row.for_day === null ? "" : ` and for the same day, ${shortDay(row.for_day)}`}. No card was made.`,
      "Say that in one short sentence and ask whether to write it a second time. Call the tool again only after the person said yes in a new message.");
  }
  // a salesman does not see the orders of others: no number, no name and no rate, only that there is one (owner, 2026-12-28)
  if (run.mine.me.role === "salesman"
    && await run.shop.sameOrder(mine.person_id, mine.for_day, mine.items.map((item) => ({ product_id: item.id ?? item.product_id, base_qty: item.base_qty }))).catch(() => false)
    && !run.hints.wasAsked(`same order of others ${mine.person_id} ${goods(mine.items)}`)) {
    return problem("same_order", "This customer already has an open order with the same goods and the same day. No card was made.",
      "Say exactly that in one short sentence, and that the owner should be asked first. You know nothing more about that order: name no number, no person and no rate. Call the tool again only after the person said in a new message that it is a second order.");
  }
  return null;
}

/** Cards of earlier answers that nobody allowed yet: the person believes that they are saved. */
function waitingNote(run: Run): Record<string, unknown> {
  const names = run.twins.earlier();
  return names.length === 0 ? {} : {
    not_saved_yet: names.slice(-2),
    say_it_too: "These earlier cards of the chat still wait for Allow. Say in one short line of its own that they are not saved yet; name them in easy words.",
  };
}

/** "5 thaan" was said, and the card holds another number of them. */
function countNote(run: Run, kind: DraftKind, wanted: unknown): Record<string, unknown> {
  if (kind !== "order" && kind !== "quotation" && kind !== "sale") return {};
  const { items, note } = wanted as { items: { qty: number; unit: string }[]; note: string | null };
  const { other_count } = thaansSaid(run, items, note);
  return other_count === null ? {} : { count_to_name: `The person said ${other_count.said} thaan, and this card has ${other_count.on_the_card}. Say that in your sentence and ask whether it is right.` };
}

/** May this person use this tool in this shop today? */
export const allowed = (item: Tool, mine: Mine): boolean =>
  item.ready && item.step <= BUILT_STEP && item.roles.includes(mine.me.role) &&
  item.sections.some((section) => mine.shop.sections.includes(section));

/** Does this shop sell in sizes and colours? */
export const usesSizes = (mine: Mine): boolean => mine.shop.sections.includes("variants");
const faceOf = (item: Tool, mine: Mine): Face => (usesSizes(mine) ? (item.sized ?? item) : item);

/** The example as the model reads it. Its ids are no ids, so nobody can copy one. */
const exampleText = ({ say, input }: Tool["example"]) =>
  `Example: "${say}" -> ${JSON.stringify(input).replace(/"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"/g, "<id from the answer or the facts>")}`;

export const describe = (item: Face): string => `${item.description}\n${exampleText(item.example)}`;

/** The tool as the model gets it. Every call checks the role again. */
export function toolFor(item: Tool, run: Run): FunctionTool {
  const face = faceOf(item, run.mine);
  return tool({
    name: item.name,
    description: describe(face),
    parameters: face.parameters,
    strict: true,
    isEnabled: () => allowed(item, run.mine),
    // a wrong input goes back to the model with the field that was wrong
    errorFunction: (_context, error) =>
      JSON.stringify(problem("wrong_input", error instanceof Error ? error.message.slice(0, 600) : "The input was not valid.", "Correct the input and call the tool once more.")),
    async execute(input): Promise<string> {
      const answer = await call(item, input, run);
      run.known.add(answer);
      if (!isProblem(answer)) run.read.add(answer);
      return JSON.stringify(answer);
    },
  }) as unknown as FunctionTool;
}

/** Asked for the purchase rate, and the role may not see it: the answer says that, not that the figure is missing. */
const notForThisRole = (run: Run, data: object): object => (["owner", "manager", "accounts"].includes(run.mine.me.role) || !askedFor(run.said).subjects.includes("purchase rate") ? data
  : { ...data, not_for_this_role: "Purchase rate and profit. Say that only the owner and a manager may see them; do not say that they are missing." });

async function call(item: Tool, input: unknown, run: Run): Promise<unknown> {
  if (!allowed(item, run.mine)) return problem("not_allowed", "This role may not do this.", "Say so plainly.");
  run.busy(item.busy);
  for (let attempt = 1; ; attempt += 1) {
    try {
      const answer = await strangeId(run, input) ?? await forOneOnly(run, item.name, input) ?? whyLess(run, item.name, input) ?? await otherPiece(run, item.name, input) ?? await item.execute(input, run);
      if (isProblem(answer)) return problem(answer.problem, answer.say, answer.next);
      // an empty table says nothing that the answer does not say
      const views = [...answer.views ?? [], ...(answer.view === undefined ? [] : [answer.view])].filter((view) => view.type !== "table" || view.rows.length > 0);
      const data = notForThisRole(run, await alsoNamed(run, item.name, withTotals(answer.data)));
      if (views.length === 0) return data;
      for (const view of views) run.drawn(view);
      return { ...data, shown: "The person sees these rows on the screen now. Do not write them again." };
    } catch (error) {
      if (error instanceof BusinessProblem) {
        return error.code === "not_allowed"
          ? problem("not_allowed", "This role may not see this.", "Say so plainly.")
          : problem(error.code, "This was not found in the shop.", "Look it up again with the find tool.");
      }
      // reading once more changes nothing; a card is never made twice
      if (attempt === 1 && item.does === "read") continue;
      return problem("failed", "The shop's records could not be read just now.", "Say that it did not work this time. Do not show it as zero or empty.");
    }
  }
}

// ------------------------------------------------------------------- skills

const SKILLS = new URL("../../skills/business/", import.meta.url);
export const SHARED_SKILLS = ["principles", "how-to-work", "language", "shop-words", "money-and-dates", "answers", "safety"] as const;

const read = (path: string): string => {
  const file = new URL(path, SKILLS);
  const text = existsSync(file) ? readFileSync(file, "utf8").replace(/\r\n/g, "\n").trim() : "";
  if (text === "") throw new Error(`dYna Business: the skill file skills/business/${path} is missing or empty.`);
  return text;
};
const withoutHead = (text: string) => text.replace(/^---\n[\s\S]*?\n---\n/, "").trim();

/** These have a sizes.md beside their SKILL.md. */
export const SIZE_SKILLS: readonly AgentId[] = ["front_desk", "stock", "sales", "purchase", "reports"];

const loaded = new Map<string, string>();
/** The shared files and the agent's own SKILL.md, complete, on every run; with sizes also what is written about sizes and colours. */
export function skillOf(agent: AgentId, sizes = false): string {
  const key = `${agent} ${sizes}`;
  let text = loaded.get(key);
  if (text === undefined) {
    text = [`${agent}/SKILL.md`, ...(sizes && SIZE_SKILLS.includes(agent) ? [`${agent}/sizes.md`] : []), ...(sizes ? ["_shared/sizes.md"] : []), ...SHARED_SKILLS.map((name) => `_shared/${name}.md`)]
      .map((path) => withoutHead(read(path))).join("\n\n---\n\n");
    loaded.set(key, text);
  }
  return text;
}

/** What the one agent reads in place of the words about specialists. */
const ALONE: readonly [string, string][] = [
  ["hand on what belongs to another specialist.", "open the group of tools that has it."],
  ["Read the person's own words, also after a handoff, and list", "Read the person's own words and list"],
  ["Never send the person to another agent or \"team\"; hand over yourself, or do the job. When an agent handed over to you, the work is yours: do not hand it back.", "Never send the person to another agent or \"team\": do the job yourself."],
  ["**Your tool list decides what is possible.** It is made for this person and this shop.", "**Your tools and the groups that you can open decide what is possible.** They are made for this person and this shop."],
  ["go through the list once more: the job may have another name there. A tool that this text names but that is not in the list is off", "go through both once more: the job may have another name there. A tool that this text names but that is in neither is off"],
];
const texts = (key: string, make: () => string): string => {
  let text = loaded.get(key);
  if (text === undefined) { text = make(); loaded.set(key, text); }
  return text;
};
/** The whole text of the one agent: its own file and the shared ones. */
export const oneSkill = (sizes: boolean): string => texts(`one ${sizes}`, () => {
  const all = ["one/SKILL.md", ...(sizes ? ["one/sizes.md", "_shared/sizes.md"] : []), ...SHARED_SKILLS.map((name) => `_shared/${name}.md`)].map((path) => withoutHead(read(path))).join("\n\n---\n\n");
  return ALONE.reduce((text, [from, to]) => {
    if (!text.includes(from)) throw new Error(`dYna Business: the shared skills no longer say "${from}".`);
    return text.replace(from, to);
  }, all);
});
/** How the work of one group is done. */
export const groupSkill = (group: string): string => texts(`group ${group}`, () => read(`groups/${group}.md`));

type JsonSchema = { description?: string; properties?: Record<string, JsonSchema>; items?: JsonSchema; anyOf?: JsonSchema[] };
/** Fields that the model would have to guess. */
function withoutDescription(schema: JsonSchema, path: string): string[] {
  return [
    ...Object.entries(schema.properties ?? {}).flatMap(([name, field]) =>
      [...(field.description === undefined ? [`${path}.${name}`] : []), ...withoutDescription(field, `${path}.${name}`)]),
    ...(schema.items === undefined ? [] : withoutDescription(schema.items, `${path}[]`)),
    ...(schema.anyOf ?? []).flatMap((item) => withoutDescription(item, path)),
  ];
}

/** Runs when the service starts; the text says exactly what is wrong. */
export function checkRegistry(tools: readonly Tool[]): void {
  const wrong: string[] = [];
  const names = new Set<string>();
  for (const item of tools) {
    if (names.has(item.name)) wrong.push(`${item.name} exists twice`);
    names.add(item.name);
    if (item.step <= BUILT_STEP && !item.ready) wrong.push(`${item.name} belongs to a finished step but does nothing`);
    if (item.agents.length === 0) wrong.push(`${item.name} has no agent`);
    for (const { parameters, example } of [item, ...(item.sized === null ? [] : [item.sized])]) {
      if (!parameters.safeParse(example.input).success) wrong.push(`the example of ${item.name} does not fit its schema`);
      wrong.push(...withoutDescription(z.toJSONSchema(parameters, { io: "input" }) as JsonSchema, item.name).map((field) => `${field} has no description`));
    }
  }
  for (const agent of AGENTS) for (const sizes of [false, true]) skillOf(agent, sizes);
  if (wrong.length > 0) throw new Error(`dYna Business tools: ${wrong.join("; ")}.`);
}
