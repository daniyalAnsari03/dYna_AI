import { emptyCard } from "./cards.js";
import type { MemberInput, ShopCardInput } from "./inputs.js";
import { problem, type Problem } from "./problems.js";
import { qty } from "./rules/money.js";
import { cleanSections, CURRENCIES, SECTIONS } from "./rules/roles.js";
import { clean, squash } from "./salesWork.js";
import type { Desk, WorkedOut } from "./workOut.js";

/** The shop and its team, by a card from the chat. Only the owner can save them. */

const KINDS = { retail: "Retail", wholesale: "Wholesale", both: "Wholesale and retail" } as const;
const ROLES = { owner: "Owner", manager: "Manager", salesman: "Salesman", accounts: "Accounts" } as const;
const words = (sections: readonly string[]) => sections.map((one) => one.replace(/_/g, " ")).join(", ") || "—";

export async function shopCard(input: ShopCardInput, desk: Desk): Promise<WorkedOut | Problem> {
  const old = desk.about;
  if (old === undefined) return problem("not_found", "The shop is not here.", "Say so.");
  const next = {
    name: clean(input.name, 80) ?? old.name, kind: input.kind ?? old.kind, city: clean(input.city, 60) ?? old.city, currency: input.currency === null ? old.currency : squash(input.currency).toUpperCase(),
    sections: cleanSections(SECTIONS.filter((one) => (old.sections.includes(one) || input.add_sections.includes(one)) && !input.remove_sections.includes(one))),
  };
  if (!CURRENCIES.some((one) => one === next.currency)) return problem("wrong_currency", `The shop can use ${CURRENCIES.join(", ")}.`, "Ask which of these it is.");
  const card = emptyCard("Save these shop details?", old.name);
  const changes: Record<string, unknown> = {}, before: Record<string, unknown> = {};
  const put = (key: "name" | "kind" | "city" | "currency" | "sections", label: string, write: (value: never) => string) => {
    if (JSON.stringify(old[key]) === JSON.stringify(next[key])) return;
    changes[key] = next[key];
    before[key] = old[key];
    card.lines.push({ label, value: { from: write(old[key] as never), to: write(next[key] as never) } });
  };
  put("name", "Name", (value) => value);
  put("kind", "How you sell", (value) => KINDS[value]);
  put("city", "City", (value) => value ?? "—");
  put("currency", "Currency", (value) => value);
  const off = old.sections.filter((one) => !next.sections.includes(one)), on = next.sections.filter((one) => !old.sections.includes(one));
  if (off.length + on.length > 0) {
    changes.sections = next.sections;
    before.sections = old.sections;
    if (on.length > 0) card.lines.push({ label: "Switched on", value: words(on) });
    if (off.length > 0) card.lines.push({ label: "Switched off", value: words(off) });
    if (off.length > 0) card.warnings.push("A part that is switched off is hidden. Its records stay.");
  }
  if (card.lines.length === 0) return problem("no_change", "Nothing changes for the shop.", "Tell the person that it is already like this.");
  return { payload: { changes, before }, card, facts: { shop: next.name } };
}

export async function member(input: MemberInput, desk: Desk): Promise<WorkedOut | Problem> {
  const { members } = await desk.shop.team();
  const old = members.find((row) => row.user_id === input.user_id);
  if (old === undefined) return problem("not_found", "This person is not in the team.", "Call list_team and use a user_id from its answer.");
  if (old.role === "owner") return problem("owner_fixed", "The owner stays as he is.", "Say so.");
  const base = { user_id: old.user_id, before: old.discount_limit, role: old.role, do: input.do };
  const limitText = (value: number | null) => (value === null ? "No limit" : `${qty(value)}% off the normal price`);
  if (input.do === "remove") {
    const card = emptyCard("Take this person out of the team?", old.name);
    card.lines.push({ label: "Job", value: ROLES[old.role] });
    card.warnings.push(`${old.name} cannot open this shop any more. What ${old.name} wrote stays.`);
    return { payload: base, card, facts: { name: old.name } };
  }
  if (input.do === "role") {
    if (input.new_role === null) return problem("missing_role", "Which job?", "Ask: manager, salesman or accounts.");
    if (input.new_role === old.role) return problem("no_change", `${old.name} has this job already.`, "Say so.");
    const card = emptyCard("Change the job of this person?", old.name);
    card.lines.push({ label: "Job", value: { from: ROLES[old.role], to: ROLES[input.new_role] } });
    return { payload: { ...base, new_role: input.new_role }, card, facts: { name: old.name } };
  }
  if (desk.about?.sections.includes("watch") !== true) return problem("section_off", "Price watch is switched off, so a discount limit does nothing.", "Offer to switch it on with prepare_shop, add_sections watch.");
  const limit = input.limit === null ? null : Math.round(input.limit * 100) / 100;
  if (limit !== null && (limit < 0 || limit > 100)) return problem("wrong_limit", "The limit is a percentage from 0 to 100.", "Ask again.");
  if (limit === old.discount_limit) return problem("no_change", `${old.name} has this limit already.`, "Say so.");
  const card = emptyCard("Save this discount limit?", old.name);
  card.lines.push({ label: "Discount limit", value: { from: limitText(old.discount_limit), to: limitText(limit) } });
  return { payload: { ...base, limit }, card, facts: { name: old.name, limit_percent: limit } };
}
