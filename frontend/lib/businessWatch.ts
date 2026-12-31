import { t } from "./businessWords";
import { tsRequest } from "./api";
import { send, zone, type Card, type ShownCard } from "./businessWork";

/** "Please check", discount limits and the OK for a price above a limit: the shapes and the calls. */

export type AskState = "waiting" | "late" | "allowed" | "refused";
/** Above the limit: who has to say yes, and how that stands. */
export type NeedsOk = {
  state: "needed" | AskState;
  id: string | null;
  who: string;
  until: string;
  /** seconds */
  left: number;
  by: string | null;
  say: string;
};
export type Ask = {
  id: string; state: AskState; cut: number; percent: number; limit: number | null; owed: number | null; credit_limit: number | null; asked_at: string; until: string; left: number;
  answer: "allowed" | "refused" | null; answered_at: string | null; by: string | null;
};
export type AskRow = Ask & { name: string; person: string | null; total: string | null };
export type OpenAsk =
  | { mine: true; ask: Ask; card: ShownCard }
  | { mine: false; ask: Ask; kind: string; card: Card; open: boolean; name: string; loss: number };

export type CheckState = "open" | "seen" | "all";
export type Check = {
  no: number; day: string; at: string; total: number; by: string; person: string | null; cut: number | null; percent: number | null; loss: number | null;
  cancelled: boolean; approver: string | null; seen_by: string | null; seen_at: string | null; note: string | null;
};
export type CheckList = { open: number; total: number; cut: number; members: { user_id: string; name: string }[]; rows: Check[] };

export function listChecks({ state, member, from, to, no, offset }: { state: CheckState; member: string | null; from?: string; to?: string; no?: number; offset: number }) {
  const params = new URLSearchParams({ state, timezone: zone(), limit: "50", offset: String(offset) });
  if (member !== null) params.set("member", member);
  if (from !== undefined && to !== undefined) {
    params.set("from", from);
    params.set("to", to);
  }
  if (no !== undefined) params.set("no", String(no));
  return tsRequest<CheckList>(`/business/checks?${params}`);
}
export const closeCheck = (no: number, note: string | null) =>
  send<{ first: boolean; seen_by: string; seen_at: string; note: string | null }>(`/business/checks/${no}/seen`, "POST", { note });
export const listAsks = () => tsRequest<{ rows: AskRow[] }>("/business/asks");
export const readAsk = (id: string) => tsRequest<OpenAsk>(`/business/asks/${id}`);
export const answerAsk = (id: string, allow: boolean) => send<OpenAsk>(`/business/asks/${id}/answer`, "POST", { allow });
export const askFor = ({ id, hash }: ShownCard) => send<{ card: ShownCard }>(`/business/drafts/${id}/ask`, "POST", { hash });
export const setLimit = (userId: string, limit: number | null) => send<unknown>(`/business/members/${userId}/limit`, "PUT", { limit });

/** "9:41" */
export const clock = (seconds: number) => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.max(0, seconds) % 60).padStart(2, "0")}`;
export const percentText = (value: number) => `${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
export const limitText = (limit: number | null) => (limit === null ? t("No limit") : limit === 0 ? t("No discount") : t`Up to ${percentText(limit)} discount`);
/** What can still be done with a card. */
export const canAsk = (ok: NeedsOk | null | undefined) => ok?.state === "needed" || ok?.state === "late";
export const mustWait = (ok: NeedsOk | null | undefined) => canAsk(ok) || ok?.state === "waiting" || ok?.state === "refused";
