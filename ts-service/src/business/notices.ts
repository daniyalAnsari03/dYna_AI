import { shortDay } from "./rules/dates.js";
import { money, qty } from "./rules/money.js";
import type { BusinessStore, NoticeKind, TakenNotices } from "./store.js";

/** The bell in words, and sending to phones and browsers. What is told to whom is decided in the database. */

type Details = Record<string, unknown>;
export type NoticeText = { title: string; body: string; link: string };

const text = (value: unknown) => (typeof value === "string" ? value : "");
const number = (value: unknown) => (typeof value === "number" ? value : 0);
const one = (count: number, single: string, many: string) => `${qty(count)} ${count === 1 ? single : many}`;
/** "Ali, Sara and 3 more" */
function some(names: readonly string[], all = names.length): string {
  const shown = names.slice(0, 3);
  return all > shown.length ? `${shown.join(", ")} and ${all - shown.length} more` : shown.join(", ");
}

const SALE = (no: unknown) => `/business/sales?open=${number(no)}`;
const LISTS: Record<NoticeKind, string> = {
  ask: "/business/checks", answer: "/business/sales", cheap_sale: "/business/checks", stock: "/business/products?filter=low", sale_undone: "/business/sales",
  joined: "/business/team", summary: "/business/reports?report=profit", udhaar_old: "/business/reports?report=dues", supplier_due: "/business/reports?report=dues&dues=pay",
  sale: "/business/sales",
};

/** One note as the bell shows it. */
export function noticeText(kind: NoticeKind, d: Details, currency: string): NoticeText {
  const cash = (value: unknown) => money(number(value), currency);
  const by = text(d.by) || "Somebody";
  const less = `${cash(d.cut)} (${qty(number(d.percent))}%)`;
  // one question can have two reasons
  const why = [
    ...(typeof d.cut === "number" ? [`The price is ${less} below normal.`] : []),
    ...(typeof d.owed === "number" ? [`${text(d.person) || "The customer"} will owe ${cash(d.owed)}, the credit limit is ${cash(d.credit_limit)}.`] : []),
  ].join(" ");
  const make = (title: string, body: string, link = LISTS[kind]): NoticeText => ({ title, body, link });
  switch (kind) {
    case "ask": {
      const answered = text(d.answered_by) || "Somebody";
      return make(`${by} asks for your OK`, d.answer === "allowed" ? `${answered} allowed it.` : d.answer === "refused" ? `${answered} did not allow it.`
        : `${why} Answer within 10 minutes.`, `/business/ask/${text(d.ask_id)}`);
    }
    case "answer": {
      const link = `/business/ask/${text(d.ask_id)}`;
      if (d.answer === "allowed") return make(`${by} allowed it`, "Save the bill within 10 minutes.", link);
      if (d.answer === "refused") return make(`${by} did not allow it`, why, link);
      return make("Nobody answered in 10 minutes", "You can ask again.", link);
    }
    case "cheap_sale": {
      const parts = [...(typeof d.cut === "number" ? [`${less} less`] : []), ...(typeof d.loss === "number" ? [`${cash(d.loss)} below the purchase rate`] : [])];
      return make(`${by} sold below the ${typeof d.cut === "number" ? "normal" : "buy"} price`, `Sale ${number(d.no)}: ${parts.join(", ")}.`, `/business/checks?sale=${number(d.no)}`);
    }
    case "stock":
      return d.state === "out" ? make(`${text(d.name)} is finished`, "Time to buy more.") : make(`${text(d.name)} is low`, `${qty(number(d.stock))} ${text(d.unit)} left.`);
    case "sale_undone":
      return d.action === "sale.returned"
        ? make(`Goods came back from sale ${number(d.sale_no)}`, `By ${by}, ${cash(d.total)}.`, SALE(d.sale_no))
        : make(`Sale ${number(d.no)} was cancelled`, `By ${by}, ${cash(d.total)}.${text(d.reason) === "" ? "" : ` Why: ${text(d.reason)}`}`, SALE(d.no));
    case "joined":
      return make(`${by} joined the team`, text(d.role) === "" ? "" : `Job: ${text(d.role)}.`);
    case "summary": {
      const day = text(d.day) === "" ? "" : `, ${shortDay(text(d.day))}`;
      const profit = `${number(d.profit) < 0 ? `Loss ${cash(-number(d.profit))}` : `Profit ${cash(d.profit)}`}${d.complete === false ? " (some purchase rates are missing)" : ""}.`;
      const owed = number(d.owed) > 0 || number(d.udhaar) > 0 ? ` Not paid: ${cash(d.udhaar)}. To pay in all: ${cash(d.owed)}.` : "";
      return make(`Your day${day}`, `${number(d.bills) === 0 ? "No sale." : `Sales ${cash(d.sales)}, ${one(number(d.bills), "bill", "bills")}.`} ${profit}${owed}`);
    }
    case "udhaar_old":
    case "supplier_due": {
      const names = Array.isArray(d.names) ? d.names.map(text) : [];
      return make(kind === "udhaar_old" ? `Old unpaid bills: ${cash(d.amount)}` : `Pay suppliers: ${cash(d.amount)}`,
        `${some(names, number(d.people))}. ${kind === "udhaar_old" ? "Time to ask for it." : "This is old now."}`);
    }
    case "sale":
      return make(`${by} made a sale`, `Sale ${number(d.no)}: ${cash(d.total)}${text(d.name) === "" ? "" : `, ${text(d.name)}`}.`, SALE(d.no));
  }
}

/** Several of one kind as one message. */
export function groupText(kind: NoticeKind, rows: readonly { details: Details }[], currency: string): NoticeText {
  const last = rows.at(-1)!;
  if (rows.length === 1) return noticeText(kind, last.details, currency);
  const cash = (field: string) => money(rows.reduce((sum, row) => sum + Math.round(number(row.details[field]) * 100), 0) / 100, currency);
  const who = some([...new Set(rows.map((row) => text(row.details.by)).filter((name) => name !== ""))]);
  const link = LISTS[kind];
  switch (kind) {
    case "cheap_sale": return { title: `${rows.length} sales below the normal price`, body: `By ${who}. Together ${cash("cut")} less.`, link };
    case "stock": return { title: `${rows.length} products are low or finished`, body: `${some([...new Set(rows.map((row) => text(row.details.name)))])}.`, link };
    case "sale_undone": return { title: `${rows.length} sales were cancelled or came back`, body: `By ${who}. Together ${cash("total")}.`, link };
    case "joined": return { title: `${rows.length} people joined the team`, body: `${who}.`, link };
    case "sale": return { title: `${rows.length} new sales`, body: `By ${who}. Together ${cash("total")}.`, link };
    // the newest one says everything
    default: return noticeText(kind, last.details, currency);
  }
}

// ------------------------------------------------------------------ sending

export type Device = { endpoint: string; p256dh: string; auth: string };
export type PushMessage = NoticeText & { tag: string };
/** gone: the push service does not know this device any more */
export type PushResult = "sent" | "gone" | "failed";
export type Push = (device: Device, message: PushMessage, how: { seconds: number; urgent: boolean }) => Promise<PushResult>;

/** Only the push services of the browsers; the server never calls another address that a page sent. */
export function isPushAddress(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") return false;
  return url.hostname === "fcm.googleapis.com"
    || [".push.services.mozilla.com", ".notify.windows.com", ".push.apple.com"].some((end) => url.hostname.endsWith(end));
}

const isAsk = (kind: NoticeKind) => kind === "ask" || kind === "answer";

async function sendGroup(group: TakenNotices, push: Push): Promise<{ sent: string[]; gone: string[] }> {
  const { kind, rows, devices } = group;
  const said = groupText(kind, rows, group.currency);
  // a tag replaces the older message of the same kind; every question keeps its own
  const message = { ...said, tag: isAsk(kind) ? `${kind}-${rows[0]!.id}` : kind };
  const results = await Promise.all(devices.map((device) =>
    push(device, message, { seconds: isAsk(kind) ? 600 : 86_400, urgent: isAsk(kind) }).catch((): PushResult => "failed")));
  const gone = devices.filter((_, i) => results[i] === "gone").map((device) => device.endpoint);
  // when only failures are left it is tried again later
  const done = results.includes("sent") || !results.includes("failed");
  return { sent: done ? rows.map((row) => row.id) : [], gone };
}

/** Rings everything that may ring now. Two servers at once never send the same. */
export async function ring(store: Pick<BusinessStore, "takeNotices" | "noticesSent">, push: Push, now = new Date()): Promise<number> {
  const groups = await store.takeNotices(now);
  if (groups.length === 0) return 0;
  const results = await Promise.all(groups.map((group) => sendGroup(group, push)));
  await store.noticesSent(results.flatMap((one) => one.sent), results.flatMap((one) => one.gone), now);
  return results.filter((one) => one.sent.length > 0).length;
}
