/** Roles and sections of dYna Business (plan, sections 2 and 6). */

export const ROLES = ["owner", "manager", "accounts", "salesman"] as const;
export type Role = (typeof ROLES)[number];

/** The roles an owner can give; nobody becomes owner through a link. */
export const STAFF_ROLES = ["manager", "accounts", "salesman"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const KINDS = ["retail", "wholesale", "both"] as const;
export type Kind = (typeof KINDS)[number];

export const CURRENCIES = ["PKR", "AED", "SAR", "INR", "BDT", "USD", "EUR", "GBP"] as const;

export const SECTIONS = [
  "sales", "customers", "orders", "quotations", "salesmen",
  "products", "stock", "variants", "purchases", "suppliers", "warehouse",
  "cash", "expenses", "tax",
  "expiry", "salary",
  "watch",
] as const;
export type Section = (typeof SECTIONS)[number];

/** Every other part of the business needs these three. */
export const REQUIRED_SECTIONS: readonly Section[] = ["sales", "products", "stock"];

/** Each section once, in the fixed order, and the required ones always. */
export function cleanSections(chosen: readonly Section[]): Section[] {
  return SECTIONS.filter((section) => REQUIRED_SECTIONS.includes(section) || chosen.includes(section));
}

export const ROLE_WORDS: Record<Role, string> = { owner: "Owner", manager: "Manager", salesman: "Salesman", accounts: "Accounts" };
