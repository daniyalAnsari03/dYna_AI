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
  owner: "Owner",
  manager: "Manager",
  accounts: "Accounts",
  salesman: "Salesman",
};

/** What each role sees and changes, as on the Team screen. */
export const ROLE_TEXT: Record<Role, { short: string; row: string; see: string; change: string }> = {
  owner: { short: "Everything", row: "Sees everything", see: "Everything", change: "Everything" },
  manager: {
    short: "Everything but the team",
    row: "Sees everything but cannot change the team",
    see: "Everything",
    change: "Everything but the team",
  },
  accounts: {
    short: "Sales, cash and bills",
    row: "Sees sales, cash and bills",
    see: "Sales, cash, bills",
    change: "Bills, expenses",
  },
  salesman: {
    short: "Stock and own orders",
    row: "Sees products, stock and own orders",
    see: "Stock, own orders",
    change: "New orders",
  },
};

export const STAFF: readonly { role: StaffRole; icon: IconName }[] = [
  { role: "manager", icon: "shieldPlain" },
  { role: "accounts", icon: "cash" },
  { role: "salesman", icon: "sale" },
];

export const KINDS: readonly { kind: Kind; label: string; text: string; icon: IconName }[] = [
  { kind: "retail", label: "Retail", text: "A shop that sells to the public", icon: "shop" },
  { kind: "wholesale", label: "Wholesale", text: "Sells to other shops in big amounts", icon: "truck" },
  { kind: "both", label: "Both", text: "Retail and wholesale together", icon: "box" },
];

/** "Retail", "Wholesale" or "Retail & wholesale" */
export const kindName = (kind: Kind) =>
  kind === "both" ? "Retail & wholesale" : kind === "retail" ? "Retail" : "Wholesale";

export const CURRENCIES: readonly { code: string; name: string }[] = [
  { code: "PKR", name: "Pakistani rupee" },
  { code: "AED", name: "UAE dirham" },
  { code: "SAR", name: "Saudi riyal" },
  { code: "INR", name: "Indian rupee" },
  { code: "BDT", name: "Bangladeshi taka" },
  { code: "USD", name: "US dollar" },
  { code: "EUR", name: "Euro" },
  { code: "GBP", name: "British pound" },
];

export const REQUIRED: readonly Section[] = ["sales", "products", "stock"];

export const SECTION_GROUPS: readonly { title: string; items: readonly { key: Section; label: string }[] }[] = [
  {
    title: "Selling",
    items: [
      { key: "sales", label: "Sales & returns" },
      { key: "customers", label: "Customers & credit" },
      { key: "orders", label: "Orders & delivery" },
      { key: "quotations", label: "Price offers & price lists" },
      { key: "salesmen", label: "Salesmen & areas" },
    ],
  },
  {
    title: "Buying & stock",
    items: [
      { key: "products", label: "Products" },
      { key: "stock", label: "Stock" },
      { key: "variants", label: "Sizes & colours" },
      { key: "purchases", label: "Purchases" },
      { key: "suppliers", label: "Suppliers" },
      { key: "warehouse", label: "Godown / branches" },
    ],
  },
  {
    title: "Money",
    items: [
      { key: "cash", label: "Cash & bank" },
      { key: "expenses", label: "Expenses" },
      { key: "tax", label: "Tax (GST)" },
    ],
  },
  {
    title: "More",
    items: [
      { key: "expiry", label: "Expiry dates" },
      { key: "salary", label: "Salary & attendance" },
      { key: "watch", label: "Price check & discount limit" },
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
  { page: "", label: "Home", icon: "home", roles: ALL },
  { page: "sales", label: "Sales", icon: "sale", roles: ALL },
  { page: "products", label: "Products & stock", icon: "box", roles: [...LEADERS, "salesman"] },
  { page: "customers", label: "Customers", icon: "users", roles: ALL, any: ["customers"] },
  { page: "suppliers", label: "Suppliers & buying", icon: "truck", roles: [...LEADERS, "accounts"], any: ["suppliers", "purchases"] },
  { page: "places", label: "Godown / branches", icon: "shop", roles: [...LEADERS, "salesman"], any: ["warehouse"] },
  { page: "given", label: "Goods given to show", icon: "share", roles: LEADERS, any: ["sales"] },
  { page: "expiry", label: "Expiry dates", icon: "clock", roles: [...LEADERS, "salesman"], any: ["expiry"] },
  { page: "cash", label: "Cash & expenses", icon: "cash", roles: [...LEADERS, "accounts"], any: ["cash", "expenses"] },
  { page: "staff", label: "Staff & salary", icon: "wallet", roles: [...LEADERS, "accounts"], any: ["salary"] },
  { page: "tax", label: "Tax (GST)", icon: "file", roles: [...LEADERS, "accounts"], any: ["tax"] },
  { page: "orders", label: "Orders & price offers", icon: "file", roles: [...LEADERS, "salesman"], any: ["orders", "quotations"] },
  { page: "orders", label: "Areas", icon: "users", roles: LEADERS, any: ["salesmen"], none: ["orders", "quotations"] },
  { page: "reports", label: "Reports", icon: "chart", roles: [...LEADERS, "accounts"] },
  { page: "checks", label: "Please check", icon: "check", roles: LEADERS, any: ["watch", "sales"] },
  { page: "team", label: "Team", icon: "shieldPlain", roles: LEADERS },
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

export const firstName = (name: string) => name.trim().split(/\s+/u)[0] ?? name;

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

const FIELD_LABEL: Record<string, string> = { name: "name", kind: "type", city: "city", currency: "currency", sections: "sections" };
const word = (value: unknown) => (typeof value === "string" && value !== "" ? value : "none");
const role = (value: unknown) => ROLE_LABEL[value as Role] ?? word(value);

function fieldText(field: string, value: unknown): string {
  const { from, to } = (value ?? {}) as { from?: unknown; to?: unknown };
  if (field === "sections" && Array.isArray(from) && Array.isArray(to)) {
    const label = (key: unknown) =>
      SECTION_GROUPS.flatMap((group) => group.items).find((item) => item.key === key)?.label ?? String(key);
    const on = to.filter((key) => !from.includes(key)).map(label);
    const off = from.filter((key) => !to.includes(key)).map(label);
    return [on.length ? `on: ${on.join(", ")}` : "", off.length ? `off: ${off.join(", ")}` : ""].filter(Boolean).join("; ");
  }
  if (field === "kind") return `${kindName(from as Kind)} to ${kindName(to as Kind)}`;
  return `${FIELD_LABEL[field] ?? field}: ${word(from)} to ${word(to)}`;
}

const STOCK_REASON: Record<string, string> = {
  received: "new goods came", found: "found", damaged: "damaged", lost: "lost", own_use: "used by us", expired: "expired",
};
const figure = (value: unknown) => (typeof value === "number" ? value.toLocaleString("en-US", { maximumFractionDigits: 3 }) : "none");
const PLACES: Record<string, string> = { easypaisa: "Easypaisa", jazzcash: "JazzCash", cheque: "cheques" };
const place = (value: unknown) => PLACES[String(value)] ?? word(value);
const dated = (value: unknown, text: string, options: Intl.DateTimeFormatOptions) =>
  typeof value === "string" ? new Date(`${text}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...options }) : "";
const day = (value: unknown) => dated(value, String(value), { day: "numeric", month: "short", year: "numeric" });
const month = (value: unknown) => dated(value, `${String(value).slice(0, 7)}-01`, { month: "long", year: "numeric" });
const percent = (value: unknown) => (typeof value === "number" ? `${figure(value)}%` : "none");
const limit = (value: unknown) => (typeof value === "number" ? percent(value) : "no limit");
const items = (details: Record<string, unknown>) =>
  (Array.isArray(details.items) ? details.items : []) as { name?: unknown; from?: unknown; to?: unknown }[];

/** "one, two and 3 more" */
export function namesText(names: readonly string[], total: number): string {
  if (total <= names.length) return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${names.join(", ")} and ${total - names.length} more`;
}

/** One line of "Recent changes" in plain words. */
export function changeText({ actor, action, details }: Change): { title: string; sub: string } {
  const name = word(details.name);
  switch (action) {
    case "shop.created":
      return { title: `${actor} created the business`, sub: name === "none" ? "" : name };
    case "shop.updated":
      return {
        title: `${actor} changed the business`,
        sub: Object.entries(details).map(([field, value]) => fieldText(field, value)).join(", "),
      };
    case "invite.created":
      return { title: `${actor} added ${name} to the team`, sub: role(details.role) };
    case "invite.renewed":
      return { title: `${actor} made a new link for ${name}`, sub: role(details.role) };
    case "invite.cancelled":
      return { title: `${actor} cancelled the link of ${name}`, sub: role(details.role) };
    case "member.joined":
      return { title: `${actor} joined`, sub: role(details.role) };
    case "member.role_changed":
      return { title: `${actor} changed the job of ${name}`, sub: `${role(details.from)} to ${role(details.to)}` };
    case "member.limit":
      return { title: `${actor} changed the discount limit of ${name}`, sub: `${limit(details.from)} to ${limit(details.to)}` };
    case "check.seen":
      return { title: `${actor} checked sale ${String(details.no)}`, sub: "" };
    case "ask.allowed":
      return { title: `${actor} allowed ${name} a lower price`, sub: `${percent(details.percent)} less` };
    case "ask.refused":
      return { title: `${actor} did not allow ${name} a lower price`, sub: `${percent(details.percent)} less` };
    case "member.removed":
      return { title: `${actor} removed ${name}`, sub: role(details.role) };
    case "product.created":
      return { title: `${actor} added a product`, sub: name };
    case "product.updated":
      return { title: `${actor} changed a product`, sub: name };
    case "product.archived":
      return { title: `${actor} removed a product from the list`, sub: name };
    case "prices.changed":
      return { title: `${actor} changed prices`, sub: namesText(items(details).slice(0, 2).map((item) => word(item.name)), items(details).length) };
    case "given.out":
    case "given.back":
      return {
        title: action === "given.out" ? `${actor} gave goods to ${name} to show` : `${actor} took goods back from ${name}`,
        sub: namesText(items(details).slice(0, 2).map((item) => word(item.name)), items(details).length),
      };
    case "given.sold":
      return { title: `${name} sold goods given to show`, sub: `sale ${String(details.sale_no)}, ${figure(details.total)}, saved by ${actor}` };
    case "stock.adjusted":
      return {
        title: `${actor} changed the stock of ${name}`,
        sub: `${figure(details.from)} to ${figure(details.to)} ${word(details.unit)}, ${STOCK_REASON[String(details.reason)] ?? word(details.reason)}`,
      };
    case "stock.counted": {
      const [first] = items(details);
      const one = items(details).length === 1;
      return {
        title: `${actor} counted stock`,
        sub: one ? `${word(first?.name)}: ${figure(first?.from)} to ${figure(first?.to)}`
          : namesText(items(details).slice(0, 2).map((item) => word(item.name)), items(details).length),
      };
    }
    case "products.imported":
      return { title: `${actor} added ${figure(details.count)} products from Excel`, sub: word(details.file) };
    case "customer.created":
      return { title: `${actor} added a customer`, sub: name };
    case "customer.updated":
      return { title: `${actor} changed a customer`, sub: name };
    case "customer.paid":
      return { title: `${actor} saved a payment of ${name}`, sub: figure(details.amount) };
    case "sale.created":
      return { title: `${actor} made sale ${String(details.no)}`, sub: [name === "none" ? "" : name, figure(details.total)].filter(Boolean).join(", ") };
    case "sale.returned":
      return { title: `${actor} took goods of sale ${String(details.sale_no)} back`, sub: figure(details.total) };
    case "sale.cancelled":
      return { title: `${actor} cancelled sale ${String(details.no)}`, sub: figure(details.total) };
    case "order.created":
      return { title: `${actor} took order ${String(details.no)}`, sub: `${name}, ${figure(details.total)}` };
    case "order.linked":
      return { title: `${actor} linked order ${String(details.no)} to bill ${String(details.sale_no)}`, sub: `${name}, no new sale` };
    case "order.delivered":
      return { title: `${actor} delivered order ${String(details.no)}`, sub: `sale ${String(details.sale_no)}, ${name}, ${figure(details.bill_total ?? details.total)}` };
    case "order.cancelled":
      return { title: `${actor} cancelled order ${String(details.no)}`, sub: `${name}, ${figure(details.total)}` };
    case "quotation.created":
      return { title: `${actor} made price offer ${String(details.no)}`, sub: [name === "none" ? "" : name, figure(details.total)].filter(Boolean).join(", ") };
    case "rates.created":
      return { title: `${actor} made the price list ${name}`, sub: `prices: ${figure(details.prices)}, customers: ${figure(details.customers)}` };
    case "rates.updated":
      return { title: `${actor} changed the price list ${name}`, sub: `prices: ${figure(details.prices)}, customers: ${figure(details.customers)}` };
    case "rates.removed":
      return { title: `${actor} removed a price list`, sub: name };
    case "area.saved":
      return {
        title: `${actor} changed the area ${name}`,
        sub: [word(details.from) === "none" || details.from === details.name ? "" : `before: ${word(details.from)}`, word(details.seller) === "none" ? "" : `looked after by ${word(details.seller)}`].filter(Boolean).join(", "),
      };
    case "supplier.created":
      return { title: `${actor} added a supplier`, sub: name };
    case "supplier.updated":
      return { title: `${actor} changed a supplier`, sub: name };
    case "supplier.paid":
      return { title: `${actor} paid ${name}`, sub: figure(details.amount) };
    case "purchase.created":
      return { title: `${actor} saved purchase ${String(details.no)}`, sub: [name === "none" ? "" : name, figure(details.total)].filter(Boolean).join(", ") };
    case "purchase.returned":
      return { title: `${actor} sent goods of purchase ${String(details.purchase_no)} back`, sub: figure(details.total) };
    case "purchase.cancelled":
      return { title: `${actor} cancelled purchase ${String(details.no)}`, sub: figure(details.total) };
    case "expense.created":
      return { title: `${actor} saved expense ${String(details.no)}`, sub: `${name}, ${figure(details.total)}` };
    case "expense.cancelled":
      return { title: `${actor} cancelled expense ${String(details.no)}`, sub: `${name}, ${figure(details.total)}` };
    case "warehouse.created":
      return { title: `${actor} added a place for goods`, sub: name };
    case "warehouse.renamed":
      return { title: `${actor} renamed a place for goods`, sub: `${word(details.from)} to ${name}` };
    case "warehouse.removed":
      return { title: `${actor} removed a place for goods`, sub: name };
    case "stock.transferred":
      return { title: `${actor} moved ${name}`, sub: `${figure(details.qty)} ${word(details.unit)}, ${word(details.from)} to ${word(details.to)}` };
    case "employee.created":
      return { title: `${actor} added ${name} to the staff`, sub: "" };
    case "employee.updated":
      return { title: `${actor} changed ${name}`, sub: typeof details.to === "number" ? `salary ${figure(details.from)} to ${figure(details.to)}` : "" };
    case "employee.left":
      return { title: `${actor} saved the last day of ${name}`, sub: "" };
    case "attendance.saved":
      return {
        title: `${actor} marked attendance`,
        sub: [day(details.day), details.count === 1 ? name : `${figure(details.count)} people`, typeof details.corrected === "number" && details.corrected > 0 ? `${figure(details.corrected)} corrected` : ""].filter(Boolean).join(", "),
      };
    case "advance.given":
      return { title: `${actor} gave ${name} an advance`, sub: figure(details.total) };
    case "salary.paid":
      return { title: `${actor} paid the salary of ${name}`, sub: [month(details.month), figure(details.total)].filter(Boolean).join(", ") };
    case "salary.cancelled":
      return { title: `${actor} cancelled the salary of ${name}`, sub: [month(details.month), figure(details.total)].filter(Boolean).join(", ") };
    case "gst.saved":
      return { title: `${actor} changed the GST rate`, sub: `${percent(details.from)} to ${percent(details.to)}` };
    case "money.moved":
      return { title: `${actor} moved money`, sub: `${place(details.from)} to ${place(details.to)}, ${figure(details.total)}` };
    case "owner.money_in":
      return { title: `${actor} saved money the owner put in`, sub: figure(details.total) };
    case "owner.money_out":
      return { title: `${actor} saved money the owner took out`, sub: figure(details.total) };
    case "money.counted":
      return {
        title: name === "cash" ? `${actor} counted the cash` : `${actor} wrote the money in ${place(name)}`,
        sub: [
          figure(details.total),
          typeof details.difference !== "number" || details.difference === 0 ? "" : `${figure(Math.abs(details.difference))} ${details.difference < 0 ? "missing" : "too much"}`,
        ].filter(Boolean).join(", "),
      };
    default:
      return { title: `${actor} made a change`, sub: "" };
  }
}
