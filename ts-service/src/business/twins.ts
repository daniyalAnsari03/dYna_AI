import type { Card } from "./cards.js";
import type { ShownCard } from "./drafts.js";
import { problem, type Problem } from "./problems.js";
import type { DraftKind } from "./store.js";

/**
 * The same work on two cards: a correction that forgot the card it corrects, or
 * one sale prepared twice. The first try is stopped with the question which of
 * both it is; the second try makes the card, with a warning on it.
 */

type Open = Pick<ShownCard, "id" | "kind" | "card">;

const productsOf = (card: Card): string[] => (card.table?.rows ?? []).map(([first]) => (typeof first === "string" ? first : "")).filter((name) => name !== "");
/** Is it about the same person or product? */
function sameSubject(a: Card, b: Card): boolean {
  if (a.name !== null || b.name !== null) return a.name === b.name;
  const names = new Set(productsOf(a));
  return productsOf(b).some((name) => names.has(name));
}

export class Twins {
  private readonly open: Open[];
  /** made in this answer, with what they save */
  private readonly own = new Map<string, string>();
  private readonly asked = new Set<string>();
  /** being made at this moment: several tools of one answer run at the same time */
  private readonly making = new Set<string>();

  constructor(open: readonly Open[]) {
    this.open = [...open];
  }

  isOpen(id: unknown): boolean {
    return this.open.some((card) => card.id === id);
  }

  check(kind: DraftKind, card: Card, payload: unknown): Problem | string | null {
    const wanted = JSON.stringify(payload), key = `${kind} ${wanted}`;
    // two jobs in one message are normal; exactly the same one twice is not
    const twin = [...this.open].reverse().find((item) => item.kind === kind
      && (this.own.has(item.id) ? this.own.get(item.id) === wanted : sameSubject(item.card, card)));
    if (twin === undefined) {
      // the same call twice at once: neither card is there yet when the other is checked
      if (!this.making.has(key)) { this.making.add(key); return null; }
      return problem("same_card", "Exactly this card is made by another call of this answer. No second card was made.", "One card is enough. Only when the person wants the same thing twice, call it again exactly as before.");
    }
    if (this.asked.has(twin.id)) return "Another card like this is still open. If both are the same, press Allow on only one of them.";
    this.asked.add(twin.id);
    return problem("open_card", `The card "${[twin.card.title, twin.card.name].filter((part) => part !== null).join(" ")}" is still open, with the id ${twin.id}. No new card was made.`,
      "When the person corrects or repeats that card, call this tool again with its id in replaces_card. When it is a second, separate job, call it again exactly as before.");
  }

  /** What still waits from the answers before this one. */
  earlier(): string[] {
    return this.open.filter((card) => !this.own.has(card.id)).map(({ card }) => [card.title, card.name ?? productsOf(card)[0] ?? null].filter((part) => part !== null).join(" "));
  }

  /** Wholesale or retail, as it stands on an open card. */
  rateOf(id: string): "retail" | "wholesale" | null {
    const value = this.open.find((card) => card.id === id)?.card.lines.find((line) => line.label === "Rate")?.value;
    return value === "Wholesale" ? "wholesale" : value === "Retail" ? "retail" : null;
  }

  /** What an open card says, in words, so that a correction leaves the rest as it is. */
  wordsOf(id: string): { all: string; day: string | null } | null {
    const card = this.open.find((one) => one.id === id)?.card;
    if (card === undefined) return null;
    const day = card.lines.find(({ label }) => label === "Wanted on" || label === "Pays on")?.value;
    return { all: [card.name, ...card.lines.map(({ label, value }) => `${label}: ${typeof value === "string" ? value : JSON.stringify(value)}`)].filter((part) => part !== null).join("; "), day: typeof day === "string" ? day : null };
  }

  /** The new card would be the one it replaces, letter by letter. */
  repeats(replaces: string, payload: unknown): boolean {
    return this.own.get(replaces) === JSON.stringify(payload);
  }

  /** The work on a card is over, with a card or without. */
  done(kind: DraftKind, payload: string): void {
    this.making.delete(`${kind} ${payload}`);
  }

  /** Its own payload comes with the card: another call may have been checked in the meantime. */
  add(card: Open, replaces: string | null, payload: string): void {
    const old = this.open.findIndex((item) => item.id === replaces);
    if (old >= 0) this.open.splice(old, 1);
    this.open.push(card);
    this.own.set(card.id, payload);
  }
}
