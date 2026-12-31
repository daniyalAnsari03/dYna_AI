import { shortDay } from "./rules/dates.js";
import { money, qty, roundQty } from "./rules/money.js";
import { phoneWarning } from "./salesWork.js";
import type { Run } from "./registry.js";
import type { Product } from "./store.js";
import type { StockParts } from "./thaanWork.js";

/**
 * What a good helper would say without being asked: goods that are not enough for the orders, a retail rate below
 * wholesale, an order for tomorrow. The app finds it in the rows, so it is always true; the model only says it.
 */
export type Hint = {
  /** which thing it is about; one that was given in this chat does not come again, so a "no" is respected */
  key: string;
  fact: string;
  offer: string;
  /** what the offer depends on and no record holds. Never put it into the offer as "when" or "once": that was read as if it had happened */
  not_known?: string;
};

/** An offer once became news: "the goods have gone", which nobody had said. */
const ONLY_KNOWN = " The fact is all that is known: add nothing to it. What stands in not_known was said by nobody: ask it, never say that it is so.";

/** In one answer never more than this. */
const MOST = 2;

const ONLY_SAY = "nothing to do in this chat for this role: say that the owner or a manager should know it";

type Told = Omit<Hint, "key">;
/** What the model reads of it. Who may not do it only says the fact. */
const told = ({ fact, offer, not_known }: Hint, heads: boolean): Told => (heads ? { fact, offer, ...(not_known === undefined ? {} : { not_known }) } : { fact, offer: ONLY_SAY });

export class Hints {
  readonly given: string[] = [];
  /** what was said beside a card of this answer */
  readonly besideCard: string[] = [];
  /** questions of this answer that a card waits for */
  readonly asked: string[] = [];
  /** heads: owner and manager, who may change rates and deliver orders */
  constructor(private readonly before: ReadonlySet<string>, private readonly heads: boolean) {}

  /** true when the person was asked this in an earlier answer of the chat, so the card may come now */
  wasAsked(key: string): boolean {
    if (this.before.has(key)) return true;
    if (!this.asked.includes(key)) this.asked.push(key);
    return false;
  }

  /** true the first time in this chat: the model looks once more, and the same call after it passes */
  once(key: string): boolean {
    if (this.before.has(key) || this.asked.includes(key)) return false;
    this.asked.push(key);
    return true;
  }

  /** the same question, only looked up */
  asksBefore(key: string): boolean {
    return this.before.has(key);
  }

  /** One idea that belongs to the card itself. Ideas about other things are not said beside a card and may come later. */
  beside(hint: Hint | null): Record<string, unknown> {
    if (hint === null || this.besideCard.length > 0 || this.before.has(hint.key)) return {};
    this.besideCard.push(hint.key);
    return {
      suggest: [told(hint, this.heads)],
      how_to_suggest: "After the sentence about the card, on one line of its own, say this fact and offer to do it, as a short question. It is the only suggestion of this answer: leave out those of the tools before." + ONLY_KNOWN,
    };
  }

  /** The most important first. Nothing at all when there is nothing new to say. */
  give(hints: readonly Hint[]): { suggest?: Told[]; how_to_suggest?: string } {
    const mine = this.heads ? hints : hints.filter(({ key }) => /^(short|order) /.test(key));
    const fresh = mine.filter(({ key }) => !this.before.has(key) && !this.given.includes(key)).slice(0, MOST - this.given.length);
    if (fresh.length === 0) return {};
    this.given.push(...fresh.map(({ key }) => key));
    return {
      suggest: fresh.map((hint) => told(hint, this.heads)),
      how_to_suggest: "After the answer, on a line of its own, say the fact in a few words and offer to do it, as a short question. One line for each. Leave it out only when the person is in the middle of another job." + ONLY_KNOWN,
    };
  }
}

/** How much of one product is missing for an order; `all`: for this one and the open orders before it, which lack goods too. */
export type Short = { id: string; name: string; qty: number; all: number; unit: string };

const named = (row: Product) => row.name;

/** Goods of one product or a category: not enough for the open orders, rates that cannot be right. */
export function goodsHints(rows: readonly Product[], parts: StockParts, currency: string): Hint[] {
  const short = rows.flatMap((row) => {
    const held = parts[row.id]?.held ?? 0;
    const here = roundQty(row.stock - (row.with_others ?? 0));
    return held > here ? [{ row, held, here, missing: roundQty(held - here) }] : [];
  });
  const list = (these: readonly Product[]) => `${these.slice(0, 3).map(named).join(", ")}${these.length > 3 ? ` and ${these.length - 3} more` : ""}`;
  const below = rows.filter((row) => row.retail !== null && row.wholesale !== null && row.retail < row.wholesale);
  // undefined: this role may not see purchase rates
  const noCost = rows.filter((row) => row.cost === null);
  const one = (these: readonly Product[]) => (new Set(these.map((row) => `${row.retail} ${row.wholesale}`)).size === 1 ? these[0]! : null);
  const same = one(below);
  return [
    ...short.map(({ row, held, here, missing }): Hint => ({
      key: `short ${row.id}`,
      fact: `${named(row)}: open orders need ${qty(held)} ${row.base_unit}, ${qty(here)} ${row.base_unit} are there, so ${qty(missing)} ${row.base_unit} are short`,
      offer: `write a message to the supplier for ${qty(missing)} ${row.base_unit}`,
    })),
    ...(below.length === 0 ? [] : [{
      key: `below ${below.map((row) => row.style_id ?? row.id).sort()[0]!}`,
      fact: `the retail rate is lower than the wholesale rate${same === null ? "" : ` (${money(same.retail!, currency)} and ${money(same.wholesale!, currency)})`}: ${list(below)}`,
      offer: "correct the rates",
      not_known: "the right rates",
    }]),
    ...(noCost.length === 0 ? [] : [{
      key: `cost ${noCost.map((row) => row.style_id ?? row.id).sort()[0]!}`,
      fact: `no purchase rate is written, so the profit is not known: ${list(noCost)}`,
      offer: "write the purchase rate",
      not_known: "the purchase rate",
    }]),
  ];
}

/** An order that the stock does not cover: how much has to come, and by when. */
export function shortHint(short: readonly Short[], wantedOn: string | null): Hint | null {
  if (short.length === 0) return null;
  const amount = ({ qty: lack, unit }: Short) => `${qty(lack)} ${unit}`;
  const together = ({ all, unit }: Short) => `${qty(all)} ${unit}`;
  const more = short.filter((row) => row.all > row.qty);
  const list = `${short.slice(0, 3).map((row) => `${row.name} ${amount(row)}`).join(", ")}${short.length > 3 ? ` and ${short.length - 3} more` : ""}`;
  return {
    key: `short order ${short.map((row) => `${row.id} ${row.qty}${row.all === row.qty ? "" : ` ${row.all}`}`).sort().join(" ")}`.slice(0, 300),
    fact: `the stock is not enough for this order, still needed: ${list}${wantedOn === null ? "" : `, by ${shortDay(wantedOn)}`}${more.length === 0 ? "" : `. Earlier open orders lack goods too, so for all orders together: ${more.slice(0, 3).map((row) => `${row.name} ${together(row)}`).join(", ")}`}`,
    offer: `write a message to the supplier for ${short.length === 1 ? `${together(short[0]!)}${more.length === 0 ? "" : ", enough for all open orders"}` : more.length === 0 ? "these goods" : "these goods, enough for all open orders"}`,
  };
}

const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
/** Orders that are wanted by tomorrow. */
export function orderHints(rows: readonly { no: number; state: string; for_day: string | null; person: string | null }[], today: string): Hint[] {
  const soon = rows.filter((row) => row.state === "open" && row.for_day !== null && row.for_day <= nextDay(today)).sort((a, b) => a.for_day!.localeCompare(b.for_day!));
  return soon.slice(0, MOST).map((row) => ({
    key: `order ${row.no} ${row.for_day}`,
    fact: `order ${row.no}${row.person === null ? "" : ` of ${row.person}`} ${row.for_day! < today ? `was wanted on ${shortDay(row.for_day!)} and is still open` : row.for_day === today ? "is wanted today" : "is wanted tomorrow"}`,
    // before its day nothing is late: whether the goods have gone is no question yet
    ...(row.for_day! > today ? { offer: "show its goods, so that they can be made ready" } : { offer: "make the delivery card", not_known: "whether the goods were given to the customer" }),
  }));
}

/** Phone numbers with a missing digit. */
export function phoneHints(rows: readonly { id: string; name: string; phone: string | null }[]): Hint[] {
  const wrong = rows.filter((row) => phoneWarning(row.phone).length > 0);
  return wrong.length === 0 ? [] : [{
    key: `phone ${wrong.map((row) => row.id).sort().join(" ").slice(0, 200)}`,
    fact: `the phone number is too short: ${wrong.slice(0, 4).map((row) => `${row.name} (${row.phone})`).join(", ")}${wrong.length > 4 ? ` and ${wrong.length - 4} more` : ""}`,
    offer: "correct it",
    not_known: "the right number",
  }];
}

/** The whole shop, for the full detail. */
export async function shopHints(run: Run): Promise<Hint[]> {
  const { me, shop } = run.mine;
  const has = (section: (typeof shop.sections)[number]) => shop.sections.includes(section);
  if (me.role === "accounts") return [];
  const [goods, orders, people] = await Promise.all([
    run.shop.goods({ filter: "all", category: null, query: null, limit: 100, offset: 0 }),
    has("orders") ? run.shop.orders({ kind: "order", state: "open", person: null, today: run.today, limit: 50, offset: 0 }) : null,
    has("customers") ? run.shop.customers(null, false, 100, 0) : null,
  ]);
  const rows = goods.rows.flatMap((row) => ("rows" in row ? row.rows : [row]));
  const parts = await run.shop.parts(rows.map((row) => row.id).slice(0, 100));
  const ofGoods = goodsHints(rows, parts, shop.currency);
  // one of each kind before the second of a kind
  const first = [ofGoods.find((hint) => hint.key.startsWith("short ")), orders === null ? undefined : orderHints(orders.rows, run.today)[0]].filter((hint) => hint !== undefined);
  return [...first, ...ofGoods.filter((hint) => !first.includes(hint)), ...(people === null ? [] : phoneHints(people.rows))];
}
