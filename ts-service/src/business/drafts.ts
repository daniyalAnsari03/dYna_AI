import { randomUUID } from "node:crypto";
import { cardHash, savedLine, type Card } from "./cards.js";
import type { Inputs } from "./inputs.js";
import { isProblem, problem, type Problem } from "./problems.js";
import { BusinessProblem, type Draft, type DraftKind, type DraftState, type Mine, type ShopDoor } from "./store.js";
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
};
export type Place = {
  chatId: string | null;
  answerId: string | null;
  /** the open card that this one corrects */
  replaces?: string | null;
  /** given by a form, so that a second press finds the first result */
  id?: string;
};
export type Decision =
  | { outcome: "saved" | "closed"; card: ShownCard }
  /** a figure changed meanwhile: this new card needs its own Allow */
  | { outcome: "renewed"; card: ShownCard }
  | { outcome: "failed"; say: string };

export type Files = { download(path: string): Promise<Buffer> };

export const shownCard = (draft: Draft): ShownCard => ({
  id: draft.id, kind: draft.kind, card: draft.card, hash: draft.hash, state: draft.state,
  saved: draft.state === "saved" ? savedLine(draft.kind, draft.result) : null,
});

/** What the database refused, in words for the person. */
const REFUSED: Partial<Record<string, Problem>> = {
  not_allowed: problem("not_allowed", "Your role may not save this.", "Say plainly that the owner or a manager has to do it."),
  not_found: problem("not_found", "This is no longer in the shop.", "Look it up again."),
  name_taken: problem("name_taken", "A product with this name is already in the shop.", "Use another name, or change the product that is there."),
  unit_fixed: problem("unit_fixed", "The unit of this product cannot change, because its stock was recorded in it.", "Add a bigger unit instead, or make a new product."),
  too_little: problem("too_little", "There is not enough stock for this.", "Read the stock again."),
  changed: problem("changed", "The figures changed meanwhile.", "Read them again and prepare a new card."),
  card_differs: problem("card_differs", "The card on this screen is not the newest one.", "Load the page again."),
};

export class Cards {
  private readonly desk: Desk;
  private readonly sheets = new Map<string, Promise<{ name: string; sheet: Sheet } | Problem>>();

  constructor(private readonly shop: ShopDoor, mine: Pick<Mine, "shop">, private readonly files: Files) {
    this.desk = { shop, currency: mine.shop.currency, places: mine.shop.sections.includes("warehouse"), sheet: (id) => this.sheet(id) };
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
      if (error instanceof FileProblem) return problem(error.code, "This file could not be read as an Excel list.", "Ask for a normal .xlsx file with headings in the first row.");
      throw error;
    }
  }

  async prepare<K extends DraftKind>(kind: K, input: Inputs[K], place: Place, extra: Extra = {}):
  Promise<{ draft: ShownCard; facts: Record<string, unknown> } | Problem> {
    const result = await workOut(kind, input, this.desk, extra);
    if (isProblem(result)) return result;
    const { payload, card, facts } = result;
    const hash = cardHash(kind, payload, card);
    try {
      const draft = await this.shop.addDraft({
        id: place.id ?? randomUUID(), chatId: place.chatId, answerId: place.answerId, kind,
        input, payload, card, hash, replaces: place.replaces ?? null,
      });
      // the id was used before for something else: never save the older content
      if (draft.hash !== hash) return REFUSED.card_differs!;
      return { draft: shownCard(draft), facts };
    } catch (error) {
      const refused = error instanceof BusinessProblem ? REFUSED[error.code] : undefined;
      if (refused === undefined) throw error;
      return refused;
    }
  }

  async allow(id: string, hash: string): Promise<Decision> {
    try {
      const draft = shownCard(await this.shop.saveDraft(id, hash));
      return { outcome: draft.state === "saved" ? "saved" : "closed", card: draft };
    } catch (error) {
      if (!(error instanceof BusinessProblem) || error.code === "not_found" || error.code === "not_allowed") throw error;
      if (error.code !== "changed") return { outcome: "failed", say: REFUSED[error.code]?.say ?? "This could not be saved." };
    }
    // stock or details moved since the card was made: work it out again
    const old = await this.shop.draft(id);
    const renewed = await this.prepare(old.kind, old.input as never, { chatId: old.chat_id, answerId: old.message_id, replaces: id });
    return isProblem(renewed) ? { outcome: "failed", say: renewed.say } : { outcome: "renewed", card: renewed.draft };
  }

  async deny(id: string): Promise<ShownCard> {
    return shownCard(await this.shop.denyDraft(id));
  }

  /** A form on a screen: its Save button is the permission, the checks and the SQL are the same. */
  async saveForm<K extends DraftKind>(kind: K, input: Inputs[K], requestId: string, extra: Extra = {}):
  Promise<{ card: ShownCard } | Problem> {
    // pressed twice, or sent again after a lost answer
    const before = await this.shop.draft(requestId).catch((error: unknown) => {
      if (error instanceof BusinessProblem && error.code === "not_found") return null;
      throw error;
    });
    if (before?.state === "saved") return { card: shownCard(before) };
    const prepared = await this.prepare(kind, input, { chatId: null, answerId: null, id: requestId }, extra);
    if (isProblem(prepared)) return prepared;
    try {
      return { card: shownCard(await this.shop.saveDraft(prepared.draft.id, prepared.draft.hash)) };
    } catch (error) {
      const refused = error instanceof BusinessProblem ? REFUSED[error.code] : undefined;
      if (refused === undefined) throw error;
      await this.shop.denyDraft(requestId);
      return refused;
    }
  }
}
