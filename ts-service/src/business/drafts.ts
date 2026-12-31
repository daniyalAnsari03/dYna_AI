import type { Short } from "./hints.js";
import { randomUUID } from "node:crypto";
import { cardHash, savedLine, type Card } from "./cards.js";
import type { Inputs } from "./inputs.js";
import { money } from "./rules/money.js";
import { isProblem, problem, type Problem } from "./problems.js";
import { BusinessProblem, type Draft, type DraftKind, type DraftState, type Mine, type ShopDoor } from "./store.js";
import { RATE_PROBLEMS } from "./rules/rates.js";
import { cutWarning, okFor, type NeedsOk } from "./watch.js";
import { workOut, type Desk, type Extra } from "./workOut.js";
import { FileProblem, readWorkbook, type Sheet } from "./workbook.js";

/**
 * Cards: prepare, Allow, Deny (plan, section 9). A card is a stored row with the
 * exact content that will be saved. Allow needs no model: the same row is saved
 * by one SQL function, all of it or nothing.
 */

/** A card as the page gets it. */
export type ShownCard = {
  id: string; kind: DraftKind; card: Card; hash: string; state: DraftState;
  /** the line after saving; empty while nothing is saved */
  saved: string | null;
  /** the bill is above the limit of this person: who has to say yes, and how that stands */
  ok: NeedsOk | null;
  /** the bill of the sale that this card made; due is left out where the card does not say it */
  bill?: { no: number; note: string; total: string; due?: string | null };
};
export type Place = {
  chatId: string | null;
  answerId: string | null;
  /** the open card that this one corrects */
  replaces?: string | null;
  /** looks for the same card on the screen, before this one is made: stops it, or gives a warning for it */
  twin?: (card: Card, payload: unknown) => Problem | string | null | Promise<Problem | string | null>;
  /** given by a form, so that a second press finds the first result */
  id?: string;
};
export type Decision =
  | { outcome: "saved" | "closed"; card: ShownCard }
  /** a figure changed meanwhile: this new card needs its own Allow */
  | { outcome: "renewed"; card: ShownCard }
  /** above the limit: nothing is saved until somebody allows it */
  | { outcome: "needs_ok"; card: ShownCard }
  | { outcome: "failed"; say: string };

export type Files = { download(path: string): Promise<Buffer> };

/** Whose card it is, for the words about prices. */
export type Reader = Pick<Mine, "shop" | "me">;
/** Cards whose prices come from the product: looked at once more before they are saved. */
const PRICED: readonly DraftKind[] = ["sale", "order", "quotation", "given_sold", "exchange"];
const SELLS: readonly DraftKind[] = ["sale", "given_sold", "order_status", "exchange"];
/** Read from what is stored with the card, so it is the same after Allow and whenever the chat is opened again. */
export function billOf({ kind, state, result, card }: Pick<Draft, "kind" | "state" | "result" | "card">, currency: string): ShownCard["bill"] {
  const no = result?.sale_no;
  if (state !== "saved" || no === undefined || !SELLS.includes(kind)) return undefined;
  const line = (label: string) => {
    const value = card.lines.find((one) => one.label === label)?.value;
    return typeof value === "string" ? value : null;
  };
  // the total of the card of an exchange is only the difference, and what stays open is not on it
  const swap = kind === "exchange";
  const total = swap ? (result?.total === undefined ? "" : money(result.total, currency)) : String(card.total?.value ?? "");
  return { no, note: [card.name, line("Day")].filter(Boolean).join(" · "), total, ...(swap ? {} : { due: card.open === undefined ? line("Still to pay") ?? line("Udhaar") : card.open }) };
}

export const shownCard = (draft: Draft, mine: Reader): ShownCard => {
  const bill = billOf(draft, mine.shop.currency);
  return {
  id: draft.id, kind: draft.kind, hash: draft.hash, state: draft.state,
  card: { ...draft.card, warnings: [...draft.card.warnings, ...cutWarning(draft, mine)] }, ok: okFor(draft, mine),
  saved: draft.state === "saved" ? savedLine(draft.kind, draft.result, draft.card.goods) : null,
  ...(bill === undefined ? {} : { bill }),
  };
};

/** What the database refused, in words for the person. */
const REFUSED: Partial<Record<string, Problem>> = {
  check_order: problem("check_order", "Check the matching order before making a separate sale.", "Check the order again."),
  check_bill: problem("check_bill", "This order may already have a bill. Check it before delivery.", "Review the matching bill."),
  bad_link: problem("bad_link", "This bill can no longer be linked. Check it again.", "Review the original sale."),
  not_allowed: problem("not_allowed", "Your job cannot save this.", "Say plainly that the owner or a manager has to do it."),
  not_found: problem("not_found", "This is no longer in the shop.", "Look it up again."),
  name_taken: problem("name_taken", "A product with this name is already in the shop.", "Use another name, or change the product that is there."),
  unit_fixed: problem("unit_fixed", "You cannot change the unit, because stock is saved in it.", "Add a bigger unit instead, or make a new product."),
  too_little: problem("too_little", "There is not enough stock for this.", "Read the stock again."),
  changed: problem("changed", "The numbers changed.", "Read them again and prepare a new card."),
  card_differs: problem("card_differs", "This card is old.", "Load the page again."),
  with_others: problem("with_others", "Some of these goods are with another shop. Write them as sold or came back first.", "Say this. list_given_goods shows which shop has them."),
  choose_thaan: problem("choose_thaan", "These goods are in thaans. Say which thaan it is.", "Read the stock again and ask from which thaan."),
  over_limit: problem("over_limit", "This is above the limit.", "Say that the owner or a manager has to allow it."),
};

export class Cards {
  private readonly desk: Desk;
  private readonly sheets = new Map<string, Promise<{ name: string; sheet: Sheet } | Problem>>();

  constructor(private readonly shop: ShopDoor, private readonly mine: Reader, private readonly files: Files) {
    this.desk = { shop, currency: mine.shop.currency, about: mine.shop, places: mine.shop.sections.includes("warehouse"), sees_profit: ["owner", "manager"].includes(mine.me.role), sheet: (id) => this.sheet(id) };
  }

  /** An Excel file of this person; read once per request. */
  sheet(id: string): Promise<{ name: string; sheet: Sheet } | Problem> {
    let found = this.sheets.get(id);
    if (found === undefined) this.sheets.set(id, (found = this.readSheet(id)));
    return found;
  }

  private async readSheet(id: string): Promise<{ name: string; sheet: Sheet } | Problem> {
    try {
      const file = await this.shop.file(id);
      return { name: file.name, sheet: await readWorkbook(await this.files.download(file.path)) };
    } catch (error) {
      if (error instanceof BusinessProblem) {
        return problem("not_found", "This file is not here.", "Ask the person to attach the Excel file again.");
      }
      if (error instanceof FileProblem) return problem(error.code, "This Excel file cannot be read.", "Ask for a normal .xlsx file with headings in the first row.");
      throw error;
    }
  }

  /** What a card would say, without making one: null when it could be made. */
  async try<K extends DraftKind>(kind: K, input: Inputs[K]): Promise<Problem | null> {
    const result = await workOut(kind, input, this.desk);
    return isProblem(result) ? result : null;
  }

  async prepare<K extends DraftKind>(kind: K, input: Inputs[K], place: Place, extra: Extra = {}):
  Promise<{ draft: ShownCard; facts: Record<string, unknown>; short: Short[] } | Problem> {
    const result = await workOut(kind, input, this.desk, extra);
    if (isProblem(result)) return result;
    const { payload, card, facts, short = [] } = result;
    const twin = await place.twin?.(card, payload) ?? null;
    if (typeof twin === "string") card.warnings.push(twin);
    else if (twin !== null) return twin;
    const hash = cardHash(kind, payload, card);
    try {
      const draft = await this.shop.addDraft({
        id: place.id ?? randomUUID(), chatId: place.chatId, answerId: place.answerId, kind,
        input, payload, card, hash, replaces: place.replaces ?? null,
      });
      // the id was used before for something else: never save the older content
      if (draft.hash !== hash) return REFUSED.card_differs!;
      return { draft: shownCard(draft, this.mine), facts, short };
    } catch (error) {
      const refused = error instanceof BusinessProblem ? REFUSED[error.code] : undefined;
      if (refused === undefined) throw error;
      return refused;
    }
  }

  async allow(id: string, hash: string): Promise<Decision> {
    try {
      const open = await this.shop.draft(id);
      if (open.state === "open" && PRICED.includes(open.kind)) {
        // the rate was taken away since, or the card is from the time when a price could be typed
        const now = await this.try(open.kind, open.input as never);
        if (now !== null && RATE_PROBLEMS.includes(now.problem)) return { outcome: "failed", say: now.say };
      }
      const draft = shownCard(await this.shop.saveDraft(id, hash), this.mine);
      return { outcome: draft.state === "saved" ? "saved" : "closed", card: draft };
    } catch (error) {
      if (!(error instanceof BusinessProblem) || error.code === "not_found" || error.code === "not_allowed") throw error;
      if (error.code === "over_limit") return { outcome: "needs_ok", card: shownCard(await this.shop.draft(id), this.mine) };
      if (error.code === "too_little") {
        // the stock of an order went away after the card was made: say which goods, as before the card
        const { kind, input } = await this.shop.draft(id);
        const now = kind === "order_status" ? await this.try(kind, input as never) : null;
        return { outcome: "failed", say: (now?.problem === "too_little" ? now : REFUSED.too_little!).say };
      }
      if (error.code !== "changed" && error.code !== "choose_thaan") return { outcome: "failed", say: REFUSED[error.code]?.say ?? "This could not be saved." };
    }
    // stock or details moved since the card was made: work it out again
    const old = await this.shop.draft(id);
    const renewed = await this.prepare(old.kind, old.input as never, { chatId: old.chat_id, answerId: old.message_id, replaces: id });
    return isProblem(renewed) ? { outcome: "failed", say: renewed.say } : { outcome: "renewed", card: renewed.draft };
  }

  async deny(id: string): Promise<ShownCard> {
    return shownCard(await this.shop.denyDraft(id), this.mine);
  }

  /** Asks the owner or a manager to allow this card. */
  async askFor(id: string, hash: string): Promise<ShownCard> {
    return shownCard(await this.shop.askFor(id, hash), this.mine);
  }

  /** A form on a screen: its Save button is the permission, the checks and the SQL are the same. */
  async saveForm<K extends DraftKind>(kind: K, input: Inputs[K], requestId: string, extra: Extra = {}):
  Promise<{ card: ShownCard } | Problem> {
    // pressed twice, or sent again after a lost answer
    const before = await this.shop.draft(requestId).catch((error: unknown) => {
      if (error instanceof BusinessProblem && error.code === "not_found") return null;
      throw error;
    });
    if (before?.state === "saved") return { card: shownCard(before, this.mine) };
    const prepared = await this.prepare(kind, input, { chatId: null, answerId: null, id: requestId }, extra);
    if (isProblem(prepared)) return prepared;
    try {
      return { card: shownCard(await this.shop.saveDraft(prepared.draft.id, prepared.draft.hash), this.mine) };
    } catch (error) {
      const refused = error instanceof BusinessProblem ? REFUSED[error.code] : undefined;
      if (refused === undefined) throw error;
      await this.shop.denyDraft(requestId);
      return refused;
    }
  }
}
