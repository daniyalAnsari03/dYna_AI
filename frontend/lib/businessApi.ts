import { said, t } from "./businessWords";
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
  get not_allowed() { return t("Your job does not allow this."); },
  get no_business() { return t("You are not in this shop now."); },
  get not_found() { return t("This was changed before. Reload the page and try again."); },
  get link_invalid() { return t("This link does not work. It is old or already used."); },
  get has_business() { return t("This account already has a shop."); },
  get already_member() { return t("You are already in this shop."); },
  get owner_fixed() { return t("The owner cannot be changed or removed."); },
  get business_not_ready() { return t("Business is not ready yet. Please try later."); },
  get invalid_request() { return t("Please check what you entered and try again."); },
  get busy() { return t("dYna is still answering in this chat. Wait a moment and send it again."); },
  get already_sent() { return t("This message was already sent."); },
  get changed() { return t("This was changed. Open it again and try once more."); },
  get name_taken() { return t("A product with this name is already in the shop."); },
  get too_little() { return t("There is not enough stock for this."); },
  get unit_fixed() { return t("You cannot change the unit, because stock is saved in it."); },
  get with_others() { return t("Some of these goods are with another shop. Write them as sold or came back first."); },
  get over_limit() { return t("This is above your discount limit. Ask for an OK first."); },
  get card_differs() { return t("This card is old. Reload the page."); },
  get file_type() { return t("This file cannot be read. Use an Excel file that ends in .xlsx, or a photo as JPG or PNG."); },
  get file_too_large() { return t("This file is too large. The limit is 3 MB."); },
  get file_empty() { return t("No list found in this file. Write names like Name and Stock on the top line."); },
};

export const businessErrorCode = (error: unknown) => (isApiError(error) ? error.code : undefined);

/** A failed request in plain words. */
export function businessErrorMessage(error: unknown): string {
  // the server knows the product and the figure, so its sentence comes first
  if (isApiError(error) && typeof error.body?.say === "string") return said(error.body.say);
  return WORDS[businessErrorCode(error) ?? ""] ?? said(friendlyErrorMessage(error));
}
