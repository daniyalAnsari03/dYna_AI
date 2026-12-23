import { tsRequest } from "./api";
import { friendlyErrorMessage, isApiError } from "./errors";
import type { Change, Invite, MyBusiness, Role, ShopForm, StaffRole, Team } from "./business";

/** Client of the /business routes. No request ever names a shop: it comes from the login. */
const send = <T>(path: string, method: string, body?: unknown) =>
  tsRequest<T>(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

export type MineAnswer = MyBusiness | { shop: null; me: null };
export type NewLink = { invite: Invite; token: string };
export type JoinPreview = {
  shop_name: string;
  role: Role;
  state: "ready" | "already_member" | "has_business";
};

export const getBusiness = () => tsRequest<MineAnswer>("/business");
export const createBusiness = (form: ShopForm) => send<MyBusiness>("/business", "POST", form);
export const updateBusiness = (form: Partial<ShopForm>) => send<MyBusiness>("/business", "PATCH", form);

export const getTeam = () => tsRequest<Team>("/business/members");
export const changeRole = (userId: string, role: StaffRole) =>
  send<unknown>(`/business/members/${userId}`, "PATCH", { role });
export const removeMember = (userId: string) => send<unknown>(`/business/members/${userId}`, "DELETE");
export const getChanges = (offset: number) =>
  tsRequest<{ total: number; rows: Change[] }>(`/business/changes?limit=20&offset=${offset}`);

export const addInvite = (name: string, role: StaffRole) =>
  send<NewLink>("/business/invites", "POST", { name, role });
/** Makes a new link; the older one of this person stops working. */
export const renewInvite = (id: string, role?: StaffRole) =>
  send<NewLink>(`/business/invites/${id}/link`, "POST", role === undefined ? {} : { role });
export const cancelInvite = (id: string) => send<unknown>(`/business/invites/${id}`, "DELETE");

export const previewJoin = (token: string) => send<JoinPreview>("/business/join/preview", "POST", { token });
export const joinBusiness = (token: string) => send<MyBusiness>("/business/join", "POST", { token });

const WORDS: Record<string, string> = {
  not_allowed: "Your role does not allow this.",
  no_business: "You are not in a business any more.",
  not_found: "This was already changed. Refresh and try again.",
  link_invalid: "This link does not work. It was used, cancelled or is older than 7 days.",
  has_business: "This account already has a business.",
  already_member: "You are already in this business.",
  owner_fixed: "The owner cannot be changed or removed.",
  business_not_ready: "Business is not switched on yet. The database still needs its update.",
  invalid_request: "Please check what you entered and try again.",
};

export const businessErrorCode = (error: unknown) => (isApiError(error) ? error.code : undefined);

/** A failed request in plain words. */
export function businessErrorMessage(error: unknown): string {
  return WORDS[businessErrorCode(error) ?? ""] ?? friendlyErrorMessage(error);
}
