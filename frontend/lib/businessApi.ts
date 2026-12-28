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
  not_allowed: "Your job does not allow this.",
  no_business: "You are not in this shop now.",
  not_found: "This was changed before. Reload the page and try again.",
  link_invalid: "This link does not work. It is old or already used.",
  has_business: "This account already has a shop.",
  already_member: "You are already in this shop.",
  owner_fixed: "The owner cannot be changed or removed.",
  business_not_ready: "Business is not ready yet. Please try later.",
  invalid_request: "Please check what you entered and try again.",
  busy: "dYna is still answering in this chat. Wait a moment and send it again.",
  already_sent: "This message was already sent.",
  changed: "This was changed. Open it again and try once more.",
  name_taken: "A product with this name is already in the shop.",
  too_little: "There is not enough stock for this.",
  unit_fixed: "You cannot change the unit, because stock is saved in it.",
  with_others: "Some of these goods are with another shop. Write them as sold or came back first.",
  over_limit: "This is above your discount limit. Ask for an OK first.",
  card_differs: "This card is old. Reload the page.",
  file_type: "This file cannot be read. Use an Excel file that ends in .xlsx, or a photo as JPG or PNG.",
  file_too_large: "This file is too large. The limit is 3 MB.",
  file_empty: "No list found in this file. Write names like Name and Stock on the top line.",
};

export const businessErrorCode = (error: unknown) => (isApiError(error) ? error.code : undefined);

/** A failed request in plain words. */
export function businessErrorMessage(error: unknown): string {
  // the server knows the product and the figure, so its sentence comes first
  if (isApiError(error) && typeof error.body?.say === "string") return error.body.say;
  return WORDS[businessErrorCode(error) ?? ""] ?? friendlyErrorMessage(error);
}
