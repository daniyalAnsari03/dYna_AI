import type { Kind, Role, Section, StaffRole } from "./rules/roles.js";

/**
 * The only file of dYna Business that talks to Supabase (plan, section 4).
 *
 * `forShop` is the one door to the data of a shop. The four methods beside it
 * run before a shop is known: they answer only about the signed-in user, or
 * about the one link whose secret that user holds. Every call is a function in
 * the database that checks the membership again.
 */

export type Shop = {
  name: string;
  kind: Kind;
  city: string | null;
  currency: string;
  sections: Section[];
  created_at: string;
};
export type Me = { user_id: string; name: string; email: string | null; role: Role };
/** The id of the shop stays in the backend. */
export type Mine = { shop_id: string; shop: Shop; me: Me };

export type Member = { user_id: string; name: string; email: string | null; role: Role; joined_at: string };
export type Invite = { id: string; name: string; role: StaffRole; expires_at: string; expired: boolean };
export type Team = { members: Member[]; invites: Invite[] };
export type Change = {
  id: string;
  actor: string;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
};
export type InvitePreview = {
  shop_name: string;
  role: StaffRole;
  state: "ready" | "already_member" | "has_business";
};

export type ShopInput = Pick<Shop, "name" | "kind" | "city" | "currency" | "sections">;
export type Person = { userId: string; name: string; email: string | null };
export type Scope = { shopId: string; userId: string; role: Role };

const PROBLEMS = ["not_found", "not_allowed", "has_business", "already_member", "link_invalid", "owner_fixed"] as const;
export type ProblemCode = (typeof PROBLEMS)[number];

/** Refused by the database; nothing was changed. */
export class BusinessProblem extends Error {
  constructor(readonly code: ProblemCode) {
    super(code);
    this.name = "BusinessProblem";
  }
}

/** The migration of this step was not run yet. */
export class BusinessNotReady extends Error {
  constructor() {
    super("business_not_ready");
    this.name = "BusinessNotReady";
  }
}

/** The part of the Supabase client that is used here. */
export type RpcClient = {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{
    data: unknown;
    error: { code?: string; message: string } | null;
  }>;
};

export class BusinessStore {
  constructor(private readonly client: RpcClient) {}

  private async call<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.client.rpc(name, args);
    if (error !== null) {
      if (error.code === "PGRST202" || error.code === "42883") throw new BusinessNotReady();
      // the message can hold names, so only the code goes on
      throw new Error(`${name} failed (${error.code ?? "unknown"})`);
    }
    const code = (data as { error?: unknown } | null)?.error;
    if (code !== undefined) {
      const known = PROBLEMS.find((problem) => problem === code);
      throw known === undefined ? new Error(`${name} failed (unknown answer)`) : new BusinessProblem(known);
    }
    return data as T;
  }

  /** The one active membership of this user, read fresh for every request. */
  mine(userId: string): Promise<Mine | null> {
    return this.call("biz_my_shop", { p_user: userId });
  }

  create(owner: Person, shop: ShopInput): Promise<Mine> {
    return this.call("biz_create_shop", {
      p_user: owner.userId, p_person: owner.name, p_email: owner.email,
      p_name: shop.name, p_kind: shop.kind, p_city: shop.city, p_currency: shop.currency, p_sections: shop.sections,
    });
  }

  previewInvite(userId: string, tokenHash: string): Promise<InvitePreview> {
    return this.call("biz_invite_preview", { p_user: userId, p_token_hash: tokenHash });
  }

  join(user: Omit<Person, "name">, tokenHash: string): Promise<Mine> {
    return this.call("biz_join", { p_user: user.userId, p_email: user.email, p_token_hash: tokenHash });
  }

  forShop(scope: Scope) {
    const who = { p_shop: scope.shopId, p_user: scope.userId };
    return {
      update: (changes: Partial<ShopInput>) =>
        this.call<Mine>("biz_update_shop", { ...who, p_changes: changes }),
      team: () => this.call<Team>("biz_team", who),
      addInvite: (name: string, role: StaffRole, tokenHash: string) =>
        this.call<Invite>("biz_add_invite", { ...who, p_name: name, p_role: role, p_token_hash: tokenHash }),
      renewInvite: (id: string, role: StaffRole | null, tokenHash: string) =>
        this.call<Invite>("biz_renew_invite", { ...who, p_invite: id, p_role: role, p_token_hash: tokenHash }),
      cancelInvite: (id: string) => this.call<{ ok: true }>("biz_cancel_invite", { ...who, p_invite: id }),
      changeRole: (member: string, role: StaffRole) =>
        this.call<{ ok: true }>("biz_change_role", { ...who, p_member: member, p_role: role }),
      removeMember: (member: string) => this.call<{ ok: true }>("biz_remove_member", { ...who, p_member: member }),
      changes: (limit: number, offset: number) =>
        this.call<{ total: number; rows: Change[] }>("biz_change_list", { ...who, p_limit: limit, p_offset: offset }),
    };
  }
}
