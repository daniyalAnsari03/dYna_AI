import { emptyCard, money, qty } from "./cards.js";
import type { AskAnswerInput, ChatDeleteInput, CheckSeenInput, NoticeSettingsInput, NoticesReadInput } from "./inputs.js";
import { type Problem, problem } from "./problems.js";
import { shortDay } from "./rules/dates.js";
import { clean } from "./salesWork.js";
import type { NoticeKind } from "./store.js";
import type { Desk, Extra, WorkedOut } from "./workOut.js";

/** The buttons of the pages Please check and Notifications, as cards. */

export async function checkSeen(input: CheckSeenInput, desk: Desk, _extra: Extra): Promise<WorkedOut | Problem> {
  const { rows } = await desk.shop.checks({ state: "open", member: null, from: null, to: null, no: null, zone: input.zone, limit: 200, offset: 0 });
  const found = input.sale_nos === null ? rows.slice(0, 50) : rows.filter((row) => input.sale_nos!.includes(row.no));
  const missing = (input.sale_nos ?? []).filter((no) => !found.some((row) => row.no === no));
  if (missing.length > 0) return problem("not_found", `Sale ${missing.join(", ")} is not waiting to be checked.`, "Look with list_sales_to_check: it was looked at already, or it is not in this list.");
  if (found.length === 0) return problem("not_found", "No sale is waiting to be checked.", "Say so.");
  const note = clean(input.note, 200);
  const card = emptyCard(found.length === 1 ? "Mark this sale as seen?" : `Mark these ${found.length} sales as seen?`, found.length === 1 ? `Sale ${found[0]!.no}` : null);
  card.table = {
    columns: [{ label: "Sale", number: false }, { label: "Sold by", number: false }, { label: "Total", number: true }, { label: "Less", number: true }],
    rows: found.map((row) => [`${row.no}, ${shortDay(row.day)}`, row.by, money(row.total, desk.currency), row.cut === null ? "—" : money(row.cut, desk.currency)]), more: 0,
  };
  if (note !== null) card.lines.push({ label: "Note", value: note });
  if (rows.length > found.length && input.sale_nos === null) card.warnings.push("There are more. Do the rest after these.");
  return { payload: { sale_nos: found.map((row) => row.no), note }, card, facts: { sales: found.map((row) => row.no) } };
}

export async function askAnswer(input: AskAnswerInput, desk: Desk, _extra: Extra): Promise<WorkedOut | Problem> {
  const { currency } = desk;
  const { rows } = await desk.shop.asks();
  const key = input.who?.trim().toLowerCase() ?? "";
  const found = key === "" ? rows : rows.filter((row) => row.name.toLowerCase().includes(key));
  if (found.length === 0) return problem("not_found", key === "" ? "Nobody waits for an OK now." : `${input.who} does not wait for an OK now.`, "Say so. An OK has to be asked for with the button on the card, and the question ends after 10 minutes.");
  if (found.length > 1) return problem("which_ask", `Several wait: ${found.map((row) => `${row.name}, ${row.person ?? "without a name"}, ${row.total ?? ""}`).join("; ")}.`, "Name them and ask which one.");
  const [ask] = found;
  const card = emptyCard(input.allow ? "Allow this sale?" : "Say no to this sale?", ask!.name);
  card.lines.push(
    { label: "Customer", value: ask!.person ?? "Without a name" },
    ...(ask!.limit === null ? [] : [{ label: "Below the normal price", value: `${money(ask!.cut ?? 0, currency)} (${qty(ask!.percent ?? 0)}%)` }, { label: "Limit of this person", value: `${qty(ask!.limit ?? 0)}%` }]),
    ...(ask!.owed === null ? [] : [{ label: "The customer will have to pay", value: money(ask!.owed ?? 0, currency) }, { label: "Credit limit", value: money(ask!.credit_limit ?? 0, currency) }]),
    { label: "Time left", value: `${Math.ceil(ask!.left / 60)} minutes` },
  );
  if (ask!.total !== null) card.total = { label: "Total", value: ask!.total };
  return { payload: { ask_id: ask!.id, allow: input.allow, total: ask!.total }, card, facts: { who: ask!.name, answer: input.allow ? "yes" : "no", minutes_left: Math.ceil(ask!.left / 60) } };
}

export const NOTICE_NAMES: Record<NoticeKind, string> = {
  ask: "Somebody asks for an OK", answer: "Answer to my question", cheap_sale: "Sale below the normal price", stock: "Stock is low or finished", sale_undone: "Sale cancelled or goods back",
  joined: "New person in the team", summary: "Night summary", udhaar_old: "Old unpaid bills of customers", supplier_due: "Supplier payment is old", sale: "Every sale",
};
export async function noticeSettings(input: NoticeSettingsInput, desk: Desk, _extra: Extra): Promise<WorkedOut | Problem> {
  const old = await desk.shop.noticeSettings(input.zone, {});
  const names = (kinds: readonly NoticeKind[]) => kinds.map((kind) => NOTICE_NAMES[kind]).join(", ");
  const strange = [...input.turn_on, ...input.turn_off].filter((kind) => !old.kinds.includes(kind));
  if (strange.length > 0) return problem("not_for_this_role", `Not for this person: ${names(strange)}.`, `Say so. There are: ${names(old.kinds)}.`);
  const off = [...new Set([...old.off.filter((kind) => !input.turn_on.includes(kind)), ...input.turn_off])];
  const changes = {
    ...(off.length !== old.off.length || off.some((kind) => !old.off.includes(kind)) ? { off } : {}),
    ...(input.quiet !== null && input.quiet !== old.quiet ? { quiet: input.quiet } : {}),
    ...(input.quiet_from !== null && input.quiet_from !== old.quiet_from ? { quiet_from: input.quiet_from } : {}),
    ...(input.quiet_to !== null && input.quiet_to !== old.quiet_to ? { quiet_to: input.quiet_to } : {}),
    ...(input.ask_in_quiet !== null && input.ask_in_quiet !== old.ask_in_quiet ? { ask_in_quiet: input.ask_in_quiet } : {}),
    ...(input.summary_at !== null && input.summary_at !== old.summary_at ? { summary_at: input.summary_at } : {}),
  };
  if (Object.keys(changes).length === 0) return problem("same", "The notifications are set like this already.", "Say so.");
  const card = emptyCard("Save your notifications?");
  const word = (on: boolean) => (on ? "On" : "Off");
  const line = (label: string, from: string, to: string) => { if (from !== to) card.lines.push({ label, value: { from, to } }); };
  for (const kind of old.kinds) line(NOTICE_NAMES[kind], word(!old.off.includes(kind)), word(!off.includes(kind)));
  line("Quiet hours", word(old.quiet), word(input.quiet ?? old.quiet));
  line("Quiet from", old.quiet_from, input.quiet_from ?? old.quiet_from);
  line("Quiet until", old.quiet_to, input.quiet_to ?? old.quiet_to);
  line("An OK question rings in quiet hours", word(old.ask_in_quiet), word(input.ask_in_quiet ?? old.ask_in_quiet));
  line("Night summary at", old.summary_at, input.summary_at ?? old.summary_at);
  if (old.devices === 0) card.warnings.push("No phone rings yet. Press Turn on in Notifications on that phone.");
  return { payload: { zone: input.zone, changes }, card, facts: { changed: Object.keys(changes), phones_that_ring: old.devices } };
}

export async function noticesRead(_input: NoticesReadInput, desk: Desk, _extra: Extra): Promise<WorkedOut | Problem> {
  const { rows } = await desk.shop.notices(100, 0);
  const ids = rows.filter((row) => !row.read).map((row) => row.id);
  if (ids.length === 0) return problem("same", "Every notification is read already.", "Say so.");
  const card = emptyCard(ids.length === 1 ? "Mark this notification as read?" : `Mark ${ids.length} notifications as read?`);
  card.lines.push({ label: "New notifications", value: { from: String(ids.length), to: "0" } });
  return { payload: { ids }, card, facts: { notifications: ids.length } };
}

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export async function chatDelete(input: ChatDeleteInput, desk: Desk, _extra: Extra): Promise<WorkedOut | Problem> {
  const { rows } = await desk.shop.chats(100, 0);
  const key = plain(input.title);
  const same = rows.filter((row) => plain(row.title) === key);
  const found = key === "" ? [] : same.length > 0 ? same : rows.filter((row) => plain(row.title).includes(key));
  const others = found.filter((row) => row.id !== input.this_chat);
  if (found.length > 0 && others.length === 0) return problem("this_chat", "This is the chat you are writing in. Delete it with the button beside it in the list of chats.", "Say so.");
  if (others.length === 0) return problem("not_found", `No chat of yours is called ${input.title}.`, `Name these and ask which one: ${rows.filter((row) => row.id !== input.this_chat).slice(0, 5).map((row) => row.title).join("; ") || "there is no other chat"}.`);
  if (others.length > 1) return problem("which_chat", `Several chats fit: ${others.slice(0, 5).map((row) => row.title).join("; ")}.`, "Ask which one.");
  const [chat] = others;
  const card = emptyCard("Delete this chat?", chat!.title);
  card.warnings.push("What was saved from this chat stays in the shop.");
  return { payload: { chat_id: chat!.id, title: chat!.title }, card, facts: { chat: chat!.title } };
}
