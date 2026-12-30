import type { Mine } from "../store.js";
import type { Role, Section } from "./roles.js";

/** One of these sections is on, and the role is one of these. */
export const sees = ({ me, shop }: Mine, roles: readonly Role[], sections: readonly Section[]): boolean =>
  roles.includes(me.role) && sections.some((section) => shop.sections.includes(section));
export const BUYING: [readonly Role[], readonly Section[]] = [["owner", "manager", "accounts"], ["purchases", "suppliers"]];
export const STAFF: [readonly Role[], readonly Section[]] = [["owner", "manager", "accounts"], ["salary"]];
