import { t } from "./businessWords";
import type { IconName } from "@/components/ui/icons";

/** Names, words and choices of dYna Business. The server checks every right again. */
export type Role = "owner" | "manager" | "accounts" | "salesman";
export type StaffRole = Exclude<Role, "owner">;
export type Kind = "retail" | "wholesale" | "both";
export type Section =
  | "sales" | "customers" | "orders" | "quotations" | "salesmen"
  | "products" | "stock" | "variants" | "purchases" | "suppliers" | "warehouse"
  | "cash" | "expenses" | "tax"
  | "expiry" | "salary" | "watch";

export type Shop = {
  name: string;
  kind: Kind;
  city: string | null;
  currency: string;
  sections: Section[];
  created_at: string;
};
export type ShopForm = Omit<Shop, "created_at">;
export type Me = { user_id: string; name: string; email: string | null; role: Role };
export type MyBusiness = { shop: Shop; me: Me };
export type Member = { user_id: string; name: string; email: string | null; role: Role; joined_at: string; /** percent off a bill; null: no limit */ discount_limit?: number | null };
export type Invite = { id: string; name: string; role: StaffRole; expires_at: string; expired: boolean };
export type Team = { members: Member[]; invites: Invite[] };
export type Change = {
  id: string;
  actor: string;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
};

export const ROLE_LABEL: Record<Role, string> = {
  get owner() { return t("Owner"); },
  get manager() { return t("Manager"); },
  get accounts() { return t("Accounts"); },
  get salesman() { return t("Salesman"); },
};

/** What each role sees and changes, as on the Team screen. */
export const ROLE_TEXT: Record<Role, { short: string; row: string; see: string; change: string }> = {
  owner: { get short() { return t("Everything"); }, get row() { return t("Sees everything"); }, get see() { return t("Everything"); }, get change() { return t("Everything"); } },
  manager: {
    get short() { return t("Everything but the team"); },
    get row() { return t("Sees everything but cannot change the team"); },
    get see() { return t("Everything"); },
    get change() { return t("Everything but the team"); },
  },
  accounts: {
    get short() { return t("Sales, cash and bills"); },
    get row() { return t("Sees sales, cash and bills"); },
    get see() { return t("Sales, cash, bills"); },
    get change() { return t("Bills, expenses"); },
  },
  salesman: {
    get short() { return t("Stock and own orders"); },
    get row() { return t("Sees products, stock and own orders"); },
    get see() { return t("Stock, own orders"); },
    get change() { return t("New orders"); },
  },
};

export const STAFF: readonly { role: StaffRole; icon: IconName }[] = [
  { role: "manager", icon: "shieldPlain" },
  { role: "accounts", icon: "cash" },
  { role: "salesman", icon: "sale" },
];

export const KINDS: readonly { kind: Kind; label: string; text: string; icon: IconName }[] = [
  { kind: "retail", get label() { return t("Retail"); }, get text() { return t("A shop that sells to the public"); }, icon: "shop" },
  { kind: "wholesale", get label() { return t("Wholesale"); }, get text() { return t("Sells to other shops in big amounts"); }, icon: "truck" },
  { kind: "both", get label() { return t("Both"); }, get text() { return t("Retail and wholesale together"); }, icon: "box" },
];

/** "Retail", "Wholesale" or "Retail & wholesale" */
export const kindName = (kind: Kind) =>
  kind === "both" ? t("Retail & wholesale") : kind === "retail" ? t("Retail") : t("Wholesale");

export const CURRENCIES: readonly { code: string; name: string }[] = [
  { code: "PKR", get name() { return t("Pakistani rupee"); } },
  { code: "AED", get name() { return t("UAE dirham"); } },
  { code: "SAR", get name() { return t("Saudi riyal"); } },
  { code: "INR", get name() { return t("Indian rupee"); } },
  { code: "BDT", get name() { return t("Bangladeshi taka"); } },
  { code: "USD", get name() { return t("US dollar"); } },
  { code: "EUR", get name() { return t("Euro"); } },
  { code: "GBP", get name() { return t("British pound"); } },
];

export const REQUIRED: readonly Section[] = ["sales", "products", "stock"];

export const SECTION_GROUPS: readonly { title: string; items: readonly { key: Section; label: string }[] }[] = [
  {
    get title() { return t("Selling"); },
    items: [
      { key: "sales", get label() { return t("Sales & returns"); } },
      { key: "customers", get label() { return t("Customers & credit"); } },
      { key: "orders", get label() { return t("Orders & delivery"); } },
      { key: "quotations", get label() { return t("Price offers & price lists"); } },
      { key: "salesmen", get label() { return t("Salesmen & areas"); } },
    ],
  },
  {
    get title() { return t("Buying & stock"); },
    items: [
      { key: "products", get label() { return t("Products"); } },
      { key: "stock", get label() { return t("Stock"); } },
      { key: "variants", get label() { return t("Sizes & colours"); } },
      { key: "purchases", get label() { return t("Purchases"); } },
      { key: "suppliers", get label() { return t("Suppliers"); } },
      { key: "warehouse", get label() { return t("Godown / branches"); } },
    ],
  },
  {
    get title() { return t("Money"); },
    items: [
      { key: "cash", get label() { return t("Cash & bank"); } },
      { key: "expenses", get label() { return t("Expenses"); } },
      { key: "tax", get label() { return t("Tax (GST)"); } },
    ],
  },
  {
    get title() { return t("More"); },
    items: [
      { key: "expiry", get label() { return t("Expiry dates"); } },
      { key: "salary", get label() { return t("Salary & attendance"); } },
      { key: "watch", get label() { return t("Price check & discount limit"); } },
    ],
  },
];

const EVERY = SECTION_GROUPS.flatMap((group) => group.items.map((item) => item.key));
const OFF_AT_FIRST: readonly Section[] = ["variants", "warehouse", "tax", "expiry", "salary", "watch"];
const WHOLESALE_ONLY: readonly Section[] = ["orders", "quotations", "salesmen"];

/** The sections that are on before the owner touches them. */
export function firstSections(kind: Kind): Section[] {
  return EVERY.filter(
    (key) => !OFF_AT_FIRST.includes(key) && (kind !== "retail" || !WHOLESALE_ONLY.includes(key)),
  );
}

export function toggleSection(sections: readonly Section[], key: Section): Section[] {
  if (REQUIRED.includes(key)) return [...sections];
  return EVERY.filter((item) => (item === key ? !sections.includes(key) : sections.includes(item)));
}

export type NavItem = { href: string; label: string; icon: IconName };

type NavRule = { page: string; label: string; icon: IconName; roles: readonly Role[]; any?: readonly Section[]; none?: readonly Section[] };
const ALL: readonly Role[] = ["owner", "manager", "accounts", "salesman"];
const LEADERS: readonly Role[] = ["owner", "manager"];
const NAV: readonly NavRule[] = [
  { page: "", get label() { return t("Home"); }, icon: "home", roles: ALL },
  { page: "sales", get label() { return t("Sales"); }, icon: "sale", roles: ALL },
  { page: "products", get label() { return t("Products & stock"); }, icon: "box", roles: [...LEADERS, "salesman"] },
  { page: "customers", get label() { return t("Customers"); }, icon: "users", roles: ALL, any: ["customers"] },
  { page: "suppliers", get label() { return t("Suppliers & buying"); }, icon: "truck", roles: [...LEADERS, "accounts"], any: ["suppliers", "purchases"] },
  { page: "places", get label() { return t("Godown / branches"); }, icon: "shop", roles: [...LEADERS, "salesman"], any: ["warehouse"] },
  { page: "given", get label() { return t("Goods given to show"); }, icon: "share", roles: LEADERS, any: ["sales"] },
  { page: "expiry", get label() { return t("Expiry dates"); }, icon: "clock", roles: [...LEADERS, "salesman"], any: ["expiry"] },
  { page: "cash", get label() { return t("Cash & expenses"); }, icon: "cash", roles: [...LEADERS, "accounts"], any: ["cash", "expenses"] },
  { page: "staff", get label() { return t("Staff & salary"); }, icon: "wallet", roles: [...LEADERS, "accounts"], any: ["salary"] },
  { page: "tax", get label() { return t("Tax (GST)"); }, icon: "file", roles: [...LEADERS, "accounts"], any: ["tax"] },
  { page: "orders", get label() { return t("Orders & price offers"); }, icon: "file", roles: [...LEADERS, "salesman"], any: ["orders", "quotations"] },
  { page: "orders", get label() { return t("Areas"); }, icon: "users", roles: LEADERS, any: ["salesmen"], none: ["orders", "quotations"] },
  { page: "reports", get label() { return t("Reports"); }, icon: "chart", roles: [...LEADERS, "accounts"] },
  { page: "checks", get label() { return t("Please check"); }, icon: "check", roles: LEADERS, any: ["watch", "sales"] },
  { page: "team", get label() { return t("Team"); }, icon: "shieldPlain", roles: LEADERS },
];

/** The rows of the sidebar: only sections that are on, and only what the role sees. */
export function businessNav(role: Role, sections: readonly Section[]): NavItem[] {
  return NAV.filter(
    (rule) =>
      rule.roles.includes(role) &&
      (rule.any === undefined || rule.any.some((key) => sections.includes(key))) &&
      !rule.none?.some((key) => sections.includes(key)),
  ).map(({ page, label, icon }) => ({ href: page === "" ? "/business" : `/business/${page}`, label, icon }));
}

/** The three pages in the phone's bottom row; the rest is under "More". */
export function phoneNav(items: readonly NavItem[]): NavItem[] {
  const wanted = ["/business", "/business/sales", "/business/products", "/business/cash", "/business/customers"];
  return wanted.flatMap((href) => items.find((item) => item.href === href) ?? []).slice(0, 3);
}

/** Settings of the person: name, look and log out. */
export const ACCOUNT = "/business/account";

/** The chats whose name holds the words, in the order they came. */
export function findChats<T extends { title: string }>(chats: readonly T[], query: string): T[] {
  const needle = query.trim().toLowerCase();
  return chats.filter((chat) => chat.title.toLowerCase().includes(needle));
}

/** One or two letters for the round picture: two words give one letter each. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/u).filter(Boolean);
  const letters = words.length > 1 ? words.slice(0, 2).map((word) => [...word][0]) : [...(words[0] ?? "?")].slice(0, 2);
  return letters.join("").toUpperCase();
}

/** The owner and the managers: they add, change and import. */
export const leads = ({ me }: { me: { role: Role } }) => me.role === "owner" || me.role === "manager";

/** Who enters supplier bills and sees what the shop owes. */
export const buys = ({ shop, me }: MyBusiness) =>
  me.role !== "salesman" && (shop.sections.includes("purchases") || shop.sections.includes("suppliers"));

/** "Thursday, 24 December" */
export function dayText(date: Date): string {
  const part = (options: Intl.DateTimeFormatOptions) => date.toLocaleDateString("en-GB", options);
  return `${part({ weekday: "long" })}, ${part({ day: "numeric", month: "long" })}`;
}

/** "3:10 pm" today, "24 Dec" on another day */
export function whenText(iso: string, now = new Date()): string {
  const date = new Date(iso);
  return date.toDateString() === now.toDateString()
    ? date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase()
    : date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

const FIELD_LABEL: Record<string, string> = { get name() { return t("name"); }, get kind() { return t("type"); }, get city() { return t("city"); }, get currency() { return t("currency"); }, get sections() { return t("sections"); } };
const word = (value: unknown) => (typeof value === "string" && value !== "" ? value : t("none"));
const role = (value: unknown) => ROLE_LABEL[value as Role] ?? word(value);

function fieldText(field: string, value: unknown): string {
  const { from, to } = (value ?? {}) as { from?: unknown; to?: unknown };
  if (field === "sections" && Array.isArray(from) && Array.isArray(to)) {
    const label = (key: unknown) =>
      SECTION_GROUPS.flatMap((group) => group.items).find((item) => item.key === key)?.label ?? String(key);
    const on = to.filter((key) => !from.includes(key)).map(label);
    const off = from.filter((key) => !to.includes(key)).map(label);
    return [on.length ? t`on: ${on.join(", ")}` : "", off.length ? t`off: ${off.join(", ")}` : ""].filter(Boolean).join("; ");
  }
  if (field === "kind") return t`${kindName(from as Kind)} to ${kindName(to as Kind)}`;
  return t`${FIELD_LABEL[field] ?? field}: ${word(from)} to ${word(to)}`;
}

const STOCK_REASON: Record<string, string> = {
  get received() { return t("new goods came"); }, get found() { return t("found"); }, get damaged() { return t("damaged"); }, get lost() { return t("lost"); }, get own_use() { return t("used by us"); }, get expired() { return t("expired"); },
};
const figure = (value: unknown) => (typeof value === "number" ? value.toLocaleString("en-US", { maximumFractionDigits: 3 }) : t("none"));
const PLACES: Record<string, string> = { easypaisa: "Easypaisa", jazzcash: "JazzCash", get cheque() { return t("cheques"); } };
const place = (value: unknown) => PLACES[String(value)] ?? word(value);
const dated = (value: unknown, text: string, options: Intl.DateTimeFormatOptions) =>
  typeof value === "string" ? new Date(`${text}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...options }) : "";
const day = (value: unknown) => dated(value, String(value), { day: "numeric", month: "short", year: "numeric" });
const month = (value: unknown) => dated(value, `${String(value).slice(0, 7)}-01`, { month: "long", year: "numeric" });
const percent = (value: unknown) => (typeof value === "number" ? `${figure(value)}%` : t("none"));
const limit = (value: unknown) => (typeof value === "number" ? percent(value) : t("no limit"));
const items = (details: Record<string, unknown>) =>
  (Array.isArray(details.items) ? details.items : []) as { name?: unknown; from?: unknown; to?: unknown }[];

/** "one, two and 3 more" */
export function namesText(names: readonly string[], total: number): string {
  if (total <= names.length) return names.length < 2 ? (names[0] ?? "") : t`${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return t`${names.join(", ")} and ${total - names.length} more`;
}

/** One line of "Recent changes" in plain words. */
export function changeText({ actor, action, details }: Change): { title: string; sub: string } {
  const name = word(details.name);
  switch (action) {
    case "shop.created":
      return { title: t`${actor} created the business`, sub: name === "none" ? "" : name };
    case "shop.updated":
      return {
        title: t`${actor} changed the business`,
        sub: Object.entries(details).map(([field, value]) => fieldText(field, value)).join(", "),
      };
    case "invite.created":
      return { title: t`${actor} added ${name} to the team`, sub: role(details.role) };
    case "invite.renewed":
      return { title: t`${actor} made a new link for ${name}`, sub: role(details.role) };
    case "invite.cancelled":
      return { title: t`${actor} cancelled the link of ${name}`, sub: role(details.role) };
    case "member.joined":
      return { title: t`${actor} joined`, sub: role(details.role) };
    case "member.role_changed":
      return { title: t`${actor} changed the job of ${name}`, sub: t`${role(details.from)} to ${role(details.to)}` };
    case "member.limit":
      return { title: t`${actor} changed the discount limit of ${name}`, sub: t`${limit(details.from)} to ${limit(details.to)}` };
    case "check.seen":
      return { title: t`${actor} checked sale ${String(details.no)}`, sub: "" };
    case "ask.allowed":
      return { title: t`${actor} allowed ${name} a lower price`, sub: t`${percent(details.percent)} less` };
    case "ask.refused":
      return { title: t`${actor} did not allow ${name} a lower price`, sub: t`${percent(details.percent)} less` };
    case "member.removed":
      return { title: t`${actor} removed ${name}`, sub: role(details.role) };
    case "product.created":
      return { title: t`${actor} added a product`, sub: name };
    case "product.updated":
      return { title: t`${actor} changed a product`, sub: name };
    case "product.archived":
      return { title: t`${actor} removed a product from the list`, sub: name };
    case "prices.changed":
      return { title: t`${actor} changed prices`, sub: namesText(items(details).slice(0, 2).map((item) => word(item.name)), items(details).length) };
    case "given.out":
    case "given.back":
      return {
        title: action === "given.out" ? t`${actor} gave goods to ${name} to show` : t`${actor} took goods back from ${name}`,
        sub: namesText(items(details).slice(0, 2).map((item) => word(item.name)), items(details).length),
      };
    case "given.sold":
      return { title: t`${name} sold goods given to show`, sub: t`sale ${String(details.sale_no)}, ${figure(details.total)}, saved by ${actor}` };
    case "stock.adjusted":
      return {
        title: t`${actor} changed the stock of ${name}`,
        sub: t`${figure(details.from)} to ${figure(details.to)} ${word(details.unit)}, ${STOCK_REASON[String(details.reason)] ?? word(details.reason)}`,
      };
    case "stock.counted": {
      const [first] = items(details);
      const one = items(details).length === 1;
      return {
        title: t`${actor} counted stock`,
        sub: one ? t`${word(first?.name)}: ${figure(first?.from)} to ${figure(first?.to)}`
          : namesText(items(details).slice(0, 2).map((item) => word(item.name)), items(details).length),
      };
    }
    case "products.imported":
      return { title: t`${actor} added ${figure(details.count)} products from Excel`, sub: word(details.file) };
    case "customer.created":
      return { title: t`${actor} added a customer`, sub: name };
    case "customer.updated":
      return { title: t`${actor} changed a customer`, sub: name };
    case "customer.paid":
      return { title: t`${actor} saved a payment of ${name}`, sub: figure(details.amount) };
    case "sale.created":
      return { title: t`${actor} made sale ${String(details.no)}`, sub: [name === "none" ? "" : name, figure(details.total)].filter(Boolean).join(", ") };
    case "sale.returned":
      return { title: t`${actor} took goods of sale ${String(details.sale_no)} back`, sub: figure(details.total) };
    case "sale.cancelled":
      return { title: t`${actor} cancelled sale ${String(details.no)}`, sub: figure(details.total) };
    case "order.created":
      return { title: t`${actor} took order ${String(details.no)}`, sub: `${name}, ${figure(details.total)}` };
    case "order.linked":
      return { title: t`${actor} linked order ${String(details.no)} to bill ${String(details.sale_no)}`, sub: t`${name}, no new sale` };
    case "order.delivered":
      return { title: t`${actor} delivered order ${String(details.no)}`, sub: t`sale ${String(details.sale_no)}, ${name}, ${figure(details.bill_total ?? details.total)}` };
    case "order.cancelled":
      return { title: t`${actor} cancelled order ${String(details.no)}`, sub: `${name}, ${figure(details.total)}` };
    case "quotation.created":
      return { title: t`${actor} made price offer ${String(details.no)}`, sub: [name === "none" ? "" : name, figure(details.total)].filter(Boolean).join(", ") };
    case "rates.created":
      return { title: t`${actor} made the price list ${name}`, sub: t`prices: ${figure(details.prices)}, customers: ${figure(details.customers)}` };
    case "rates.updated":
      return { title: t`${actor} changed the price list ${name}`, sub: t`prices: ${figure(details.prices)}, customers: ${figure(details.customers)}` };
    case "rates.removed":
      return { title: t`${actor} removed a price list`, sub: name };
    case "area.saved":
      return {
        title: t`${actor} changed the area ${name}`,
        sub: [word(details.from) === "none" || details.from === details.name ? "" : t`before: ${word(details.from)}`, word(details.seller) === "none" ? "" : t`looked after by ${word(details.seller)}`].filter(Boolean).join(", "),
      };
    case "supplier.created":
      return { title: t`${actor} added a supplier`, sub: name };
    case "supplier.updated":
      return { title: t`${actor} changed a supplier`, sub: name };
    case "supplier.paid":
      return { title: t`${actor} paid ${name}`, sub: figure(details.amount) };
    case "purchase.created":
      return { title: t`${actor} saved purchase ${String(details.no)}`, sub: [name === "none" ? "" : name, figure(details.total)].filter(Boolean).join(", ") };
    case "purchase.returned":
      return { title: t`${actor} sent goods of purchase ${String(details.purchase_no)} back`, sub: figure(details.total) };
    case "purchase.cancelled":
      return { title: t`${actor} cancelled purchase ${String(details.no)}`, sub: figure(details.total) };
    case "expense.created":
      return { title: t`${actor} saved expense ${String(details.no)}`, sub: `${name}, ${figure(details.total)}` };
    case "expense.cancelled":
      return { title: t`${actor} cancelled expense ${String(details.no)}`, sub: `${name}, ${figure(details.total)}` };
    case "warehouse.created":
      return { title: t`${actor} added a place for goods`, sub: name };
    case "warehouse.renamed":
      return { title: t`${actor} renamed a place for goods`, sub: t`${word(details.from)} to ${name}` };
    case "warehouse.removed":
      return { title: t`${actor} removed a place for goods`, sub: name };
    case "stock.transferred":
      return { title: t`${actor} moved ${name}`, sub: t`${figure(details.qty)} ${word(details.unit)}, ${word(details.from)} to ${word(details.to)}` };
    case "employee.created":
      return { title: t`${actor} added ${name} to the staff`, sub: "" };
    case "employee.updated":
      return { title: t`${actor} changed ${name}`, sub: typeof details.to === "number" ? t`salary ${figure(details.from)} to ${figure(details.to)}` : "" };
    case "employee.left":
      return { title: t`${actor} saved the last day of ${name}`, sub: "" };
    case "attendance.saved":
      return {
        title: t`${actor} marked attendance`,
        sub: [day(details.day), details.count === 1 ? name : t`${figure(details.count)} people`, typeof details.corrected === "number" && details.corrected > 0 ? t`${figure(details.corrected)} corrected` : ""].filter(Boolean).join(", "),
      };
    case "advance.given":
      return { title: t`${actor} gave ${name} an advance`, sub: figure(details.total) };
    case "salary.paid":
      return { title: t`${actor} paid the salary of ${name}`, sub: [month(details.month), figure(details.total)].filter(Boolean).join(", ") };
    case "salary.cancelled":
      return { title: t`${actor} cancelled the salary of ${name}`, sub: [month(details.month), figure(details.total)].filter(Boolean).join(", ") };
    case "gst.saved":
      return { title: t`${actor} changed the GST rate`, sub: t`${percent(details.from)} to ${percent(details.to)}` };
    case "money.moved":
      return { title: t`${actor} moved money`, sub: t`${place(details.from)} to ${place(details.to)}, ${figure(details.total)}` };
    case "owner.money_in":
      return { title: t`${actor} saved money the owner put in`, sub: figure(details.total) };
    case "owner.money_out":
      return { title: t`${actor} saved money the owner took out`, sub: figure(details.total) };
    case "money.counted":
      return {
        title: name === "cash" ? t`${actor} counted the cash` : t`${actor} wrote the money in ${place(name)}`,
        sub: [
          figure(details.total),
          typeof details.difference !== "number" || details.difference === 0 ? "" : `${figure(Math.abs(details.difference))} ${details.difference < 0 ? t("missing") : t("too much")}`,
        ].filter(Boolean).join(", "),
      };
    default:
      return { title: t`${actor} made a change`, sub: "" };
  }
}

/** Who sees the cheap sales to check. */
export const watches = (business: MyBusiness) => leads(business);
