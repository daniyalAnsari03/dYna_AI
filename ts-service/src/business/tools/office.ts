import { z } from "zod";
import { Day, Id } from "../inputs.js";
import { problem } from "../problems.js";
import { defineTool } from "../registry.js";
import { CURRENCIES, SECTIONS } from "../rules/roles.js";
import type { Employee } from "../store.js";
import { noticeText } from "../notices.js";
import { moment } from "../rules/dates.js";
import { NOTICE_KINDS } from "../store.js";
import { areaTable, staffTable, teamTable } from "../staffViews.js";
import { ALL, BOOKS, HEADS, maybeMoney } from "./fields.js";
import { PLACES, sees } from "./reading.js";
import { remember } from "./shared.js";

/** The people who work here, the team with a login, areas, places and the shop itself: everything the pages can do, by a card. */

const NOTHING_SAVED = "Nothing is saved until the person presses Allow. ";
const A = "00000000-0000-4000-8000-000000000008";
const employeeId = Id.describe("The employee_id from list_staff or from the staff in the facts. Never invent one.");
const month = z.string().regex(/^\d{4}-\d{2}$/).describe("The month as YYYY-MM.");

export const listStaff = defineTool({
  name: "list_staff", does: "read", agents: ["accounts", "front_desk"], short: "show who works here: how many, their work, salary and phone",
  description:
    "Lists the people who work in the shop, with their work, phone, monthly salary, first day and open advances. " +
    "Use it for 'how many staff do we have', 'who works here', 'what is the salary of the helper', and before a change of one person. " +
    "Do not use it for who came to work (list_attendance) or for people with a login (list_team). " +
    "Nothing has to be called first. " +
    "It returns how_many_work_here_now and one row per person with employee_id; zero means that nobody is written in the staff list yet.",
  input: { who: z.enum(["now", "left", "all"]).describe("now = who works here today; left = who stopped; all = both.") },
  show: ["none", "table"], roles: BOOKS, sections: ["salary"], step: 7,
  example: { say: "how many staff do we have?", input: { who: "now" } },
  busy: "Looking at the staff list",
  async run({ who }, run, show) {
    const { rows: all } = await run.shop.staff({ employee: null, from: run.today, to: run.today, today: run.today });
    const gone = (row: Employee) => row.left_on !== null && row.left_on < run.today;
    const rows = all.filter((row) => who === "all" || gone(row) === (who === "left"));
    remember(run, rows.slice(0, 5).map((row) => ({ id: row.id, name: `${row.name} (staff)` })).reverse());
    return {
      data: {
        how_many_work_here_now: all.filter((row) => !gone(row)).length, total_count: rows.length, complete: true,
        rows: rows.map((row) => ({
          employee_id: row.id, name: row.name, work: row.job, phone: row.phone, monthly_salary: row.salary, first_day: row.started_on, last_day: row.left_on, open_advances: row.advance_open,
        })),
      },
      ...(show === "table" && rows.length > 0 ? { view: staffTable(rows, run.mine.shop.currency) } : {}),
    };
  },
});

export const listTeam = defineTool({
  name: "list_team", does: "read", agents: ["front_desk", "accounts"], short: "show who has a login for this shop, with role and discount limit",
  description:
    "Lists the people who can open this shop in the app, with their role and their discount limit, and the invites that still wait. " +
    "Use it for 'who is in my team', 'has Example Seller joined', 'what is his role', 'who can log in', and before prepare_member. " +
    "Do not use it for the staff with salary (list_staff). " +
    "Nothing has to be called first. " +
    "It returns one row per person with user_id. A new person joins with a personal link, which only the page Team can make.",
  input: {},
  show: ["none", "table"], roles: HEADS, sections: ["sales", "stock", "products"], step: 7,
  example: { say: "who is in my team?", input: {} },
  busy: "Looking at the team",
  async run(_input, run, show) {
    const { members, invites } = await run.shop.team();
    return {
      data: {
        total_count: members.length, complete: true,
        rows: members.map((row) => ({ user_id: row.user_id, name: row.name, role: row.role, joined_on: row.joined_at.slice(0, 10), discount_limit_percent: row.role === "owner" ? "none, the owner decides" : row.discount_limit ?? "none is set" })),
        invites_that_wait: invites.filter((row) => !row.expired).map((row) => ({ name: row.name, role: row.role })),
      },
      ...(show === "table" ? { view: teamTable(members, run.zone) } : {}),
    };
  },
});

export const prepareEmployee = defineTool({
  name: "prepare_employee", does: "prepare", agents: ["accounts"], short: "add a person to the staff, or change name, work, phone, salary or last day",
  description:
    `Prepares a card that adds one person to the staff list or changes one. ${NOTHING_SAVED}` +
    "Use it for 'add a helper, salary 25000', for a new salary, and when somebody leaves (left_on). " +
    "Do not use it to pay a salary (prepare_salary) or to give somebody a login (page Team). " +
    "Call list_staff first, so that nobody is added twice. " +
    "A new person needs a name, a monthly salary and the first day: ask for all that is missing in one short question. For a change send null for everything that stays. " +
    "It returns the details before and after.",
  input: {
    employee_id: Id.nullable().describe("null for a new person; for a change the employee_id from list_staff."),
    name: z.string().min(1).max(80).nullable().describe("The name as it was said; null only for a change that leaves it."),
    phone: z.string().max(30).nullable().describe("Phone number; null when none was said."),
    job: z.string().max(60).nullable().describe("The work, for example helper or salesman; null when it was not said."),
    salary: maybeMoney("The salary of one month; null when it was not said."),
    started_on: Day.nullable().describe("The first day of work; today only when the person said today or from now. null when it was not said."),
    left_on: Day.nullable().describe("The last day of work, only when the person leaves; otherwise null."),
    works_again: z.boolean().describe("true only when somebody who left works here again; otherwise false."),
  },
  roles: HEADS, sections: ["salary"], step: 7,
  example: { say: "add Example Helper, salary 25 thousand, from today", input: { employee_id: null, name: "Example Helper", phone: null, job: "helper", salary: 25000, started_on: "2026-01-15", left_on: null, works_again: false } },
  busy: "Making the card",
  card: "employee",
  async toInput(input, run) {
    if (input.employee_id === null) {
      const missing = [...(input.name === null ? ["the name"] : []), ...(input.salary === null ? ["the salary of one month"] : []), ...(input.started_on === null ? ["the first day of work"] : [])];
      if (missing.length > 0) return problem("missing", `Missing: ${missing.join(", ")}.`, "Make no card yet. Ask for all of it in one short question.");
      return { employee_id: null, rev: null, name: input.name!, phone: input.phone, job: input.job, salary: input.salary!, started_on: input.started_on!, left_on: input.left_on };
    }
    const old = (await run.shop.staff({ employee: null, from: run.today, to: run.today, today: run.today })).rows.find((row) => row.id === input.employee_id);
    if (old === undefined) return problem("not_found", "This person is not in the staff list.", "Call list_staff and use an employee_id from its answer.");
    return {
      employee_id: old.id, rev: old.rev, name: input.name ?? old.name, phone: input.phone ?? old.phone, job: input.job ?? old.job, salary: input.salary ?? old.salary,
      started_on: input.started_on ?? old.started_on, left_on: input.works_again ? null : input.left_on ?? old.left_on,
    };
  },
});

export const prepareSalaryCancel = defineTool({
  name: "prepare_salary_cancel", does: "prepare", agents: ["accounts"], short: "cancel a salary that was saved wrong",
  description:
    `Prepares a card that cancels one salary that was saved wrong. It stays in the record, the money and the advances go back. ${NOTHING_SAVED}` +
    "Use it for a mistake; after Allow the right salary can be made with prepare_salary. " +
    "Do not use it for an advance or another expense (prepare_expense_cancel). " +
    "Call list_attendance first for the month, it names the salaries that are paid. " +
    "It returns the amount that goes back.",
  input: { employee_id: employeeId, month, reason: z.string().min(1).max(200).describe("Why, in the person's words. Ask when it was not said.") },
  roles: HEADS, sections: ["salary"], step: 7,
  example: { say: "the January salary of the helper was wrong, cancel it", input: { employee_id: A, month: "2026-01", reason: "it was wrong" } },
  busy: "Making the card",
  card: "salary_cancel",
});

export const prepareGst = defineTool({
  name: "prepare_gst", does: "prepare", agents: ["accounts"], short: "set the GST rate or the tax number",
  description:
    `Prepares a card with the GST rate of the shop and its tax number. ${NOTHING_SAVED}` +
    "Use it for 'GST is 18 percent', 'no GST any more' and 'our tax number is'. The rate is inside the prices of every new sale; earlier sales stay as they are. " +
    "Do not say which rate the law asks for; the person says it. " +
    "Nothing has to be called first. " +
    "It returns the rate and the number before and after.",
  input: {
    rate: z.number().min(0).max(100).nullable().describe("Percent; null when it stays."),
    no_gst: z.boolean().describe("true only when the shop takes no GST any more; otherwise false."),
    tax_no: z.string().max(40).nullable().describe("The tax number as it was said; null when it stays."),
  },
  roles: HEADS, sections: ["tax"], step: 7,
  example: { say: "GST is 18 percent", input: { rate: 18, no_gst: false, tax_no: null } },
  busy: "Making the card",
  card: "gst",
  async toInput({ rate, no_gst, tax_no }, run) {
    const old = await run.shop.tax();
    return { rate: no_gst ? null : rate ?? old.rate, tax_no: tax_no ?? old.tax_no, rev: old.rev };
  },
});

export const prepareShop = defineTool({
  name: "prepare_shop", does: "prepare", agents: ["accounts"], short: "change the shop: name, city, currency, how it sells, parts of the app on or off",
  description:
    `Prepares a card that changes the details of the shop itself. ${NOTHING_SAVED}` +
    "Use it for a new name or city, for 'we sell wholesale too', and to switch a part of the app on or off, such as warehouse for godowns, salary for the staff, tax for GST or watch for discount limits. " +
    "Do not use it for one person's limit (prepare_member), a godown itself (prepare_warehouse) or money in the bank (prepare_day_closing). " +
    "Nothing has to be called first. " +
    "It returns every detail before and after. A part that is switched off keeps its records.",
  input: {
    name: z.string().min(1).max(80).nullable().describe("The new name; null when it stays."),
    kind: z.enum(["retail", "wholesale", "both"]).nullable().describe("How the shop sells; null when it stays."),
    city: z.string().max(60).nullable().describe("The city; null when it stays."),
    currency: z.enum(CURRENCIES).nullable().describe("The currency; null when it stays."),
    add_sections: z.array(z.enum(SECTIONS)).max(17).describe("Parts to switch on; empty for none."),
    remove_sections: z.array(z.enum(SECTIONS)).max(17).describe("Parts to switch off; empty for none."),
  },
  roles: ["owner"], sections: ["sales", "stock", "products"], step: 7,
  example: { say: "switch on the godowns", input: { name: null, kind: null, city: null, currency: null, add_sections: ["warehouse"], remove_sections: [] } },
  busy: "Making the card",
  card: "shop",
});

export const prepareMember = defineTool({
  name: "prepare_member", does: "prepare", agents: ["accounts"], short: "change the role or the discount limit of a person with a login, or take the person out",
  description:
    `Prepares a card for one person of the team: a discount limit, another role, or out of the team. ${NOTHING_SAVED}` +
    "Use it for 'he may give 5 percent discount', 'make her a manager' and 'take him out of the team'. " +
    "Do not use it for the salary or the staff list (prepare_employee), and not for a new person: the invite link is made on the page Team. " +
    "Call list_team first for the user_id. " +
    "It returns what changes.",
  input: {
    user_id: Id.describe("The user_id from list_team. Never invent one."),
    do: z.enum(["limit", "role", "remove"]).describe("limit = the discount limit; role = another role; remove = out of the team."),
    limit: z.number().min(0).max(100).nullable().describe("Only with limit: the percent below the normal price; null for no limit at all, only when the person said so. Ask when no number was said."),
    new_role: z.enum(["manager", "salesman", "accounts"]).nullable().describe("Only with role; otherwise null."),
  },
  roles: ["owner"], sections: ["sales", "stock", "products"], step: 7,
  example: { say: "Example Seller may give 5 percent", input: { user_id: A, do: "limit", limit: 5, new_role: null } },
  busy: "Making the card",
  card: "member",
});

export const listAreas = defineTool({
  name: "list_areas", does: "read", agents: ["sales"], short: "show the areas, their customers and who takes care of them",
  description:
    "Lists the areas of the customers, how many customers each has, what they owe and which person of the team takes care of it. " +
    "Use it for 'which areas do we have' and before prepare_area. " +
    "Do not use it for the area of one customer (find_person). " +
    "Nothing has to be called first. " +
    "It returns the areas and the people of the team with user_id.",
  input: {},
  show: ["none", "table"], roles: HEADS, sections: ["salesmen"], step: 6,
  example: { say: "which areas do we have?", input: {} },
  busy: "Reading the areas",
  async run(_input, run, show) {
    const { rows, without, members } = await run.shop.areas();
    return {
      data: {
        total_count: rows.length, complete: true, customers_without_an_area: without,
        rows: rows.map((row) => ({ area: row.name, customers: row.customers, they_owe: row.owed, taken_care_of_by: row.seller ?? "nobody" })),
        team: members.map((row) => ({ user_id: row.user_id, name: row.name, role: row.role })),
      },
      ...(show === "table" && rows.length > 0 ? { view: areaTable(rows, run.mine.shop.currency) } : {}),
    };
  },
});

export const prepareArea = defineTool({
  name: "prepare_area", does: "prepare", agents: ["sales"], short: "add or rename an area, or say who takes care of it",
  description:
    `Prepares a card for one area of the customers. ${NOTHING_SAVED}` +
    "Use it for a new area, a new name for one, and for 'who looks after this market'. " +
    "Do not use it to put one customer into an area (prepare_customer). " +
    "Call list_areas first. " +
    "It returns the area and who takes care of it.",
  input: {
    from: z.string().max(60).nullable().describe("The area as list_areas names it, for a change; null for a new one."),
    name: z.string().min(1).max(60).describe("The name it has after this card."),
    seller_id: Id.nullable().describe("The user_id of the person who takes care of it, from team of list_areas; null when nobody was said."),
    nobody: z.boolean().describe("true only when nobody takes care of it any more; otherwise false."),
  },
  roles: HEADS, sections: ["salesmen"], step: 6,
  example: { say: "new area Example Market", input: { from: null, name: "Example Market", seller_id: null, nobody: false } },
  busy: "Making the card",
  card: "area",
  async toInput({ nobody, ...input }, run) {
    if (nobody || input.seller_id !== null || input.from === null) return { ...input, seller_id: nobody ? null : input.seller_id };
    const old = (await run.shop.areas()).rows.find((row) => row.name.toLowerCase() === input.from!.toLowerCase());
    return { ...input, seller_id: old?.seller_id ?? null };
  },
});

export const prepareWarehouse = defineTool({
  name: "prepare_warehouse", does: "prepare", agents: ["stock"], short: "add, rename or take away a godown",
  description:
    `Prepares a card for a place where goods lie. ${NOTHING_SAVED}` +
    "Use it for 'add a second godown', for another name, and to take an empty one away. " +
    "Do not use it to move goods (prepare_warehouse_transfer). " +
    "Nothing has to be called first: the places with their ids are in the facts. " +
    "It returns the place. One with goods in it cannot be taken away.",
  input: {
    warehouse_id: Id.nullable().describe("null for a new place; for a change its id from the facts."),
    name: z.string().min(1).max(60).nullable().describe("The name after this card; null only when it is taken away."),
    remove: z.boolean().describe("true only to take the place away; otherwise false."),
  },
  roles: HEADS, sections: ["warehouse"], step: 7,
  example: { say: "add a godown called Example Godown", input: { warehouse_id: null, name: "Example Godown", remove: false } },
  busy: "Making the card",
  card: "warehouse",
  async toInput(input, run) {
    const name = input.name ?? (sees(run.mine, ...PLACES) ? (await run.shop.places()).rows.find((row) => row.id === input.warehouse_id)?.name : undefined);
    return name === undefined ? problem("missing_name", "A place needs a name.", "Ask for the name.") : { ...input, name };
  },
});

export const prepareCheckSeen = defineTool({
  name: "prepare_check_seen", does: "prepare", agents: ["accounts"], short: "mark sales below the normal price as seen",
  description:
    "Prepares a card that marks sales of the list to check as seen. Nothing is saved until the person presses Allow. " +
    "Use it for 'I looked at sale 12' and 'mark all as seen'. " +
    "Do not use it to look at the list (list_checks) or to cancel a sale. " +
    "Nothing has to be called first when the number is known. " +
    "It returns the sales on the card.",
  input: {
    sale_nos: z.array(z.number().int().positive()).min(1).max(50).nullable().describe("The numbers of the sales; null for all that wait."),
    note: z.string().max(200).nullable().describe("What the person wants to remember about it; null when nothing was said."),
  },
  roles: HEADS, sections: ["watch"], step: 7,
  example: { say: "I looked at sale 12", input: { sale_nos: [12], note: null } },
  busy: "Making the card",
  card: "check_seen",
  toInput: (input, run) => ({ ...input, zone: run.zone }),
});

export const prepareOkAnswer = defineTool({
  name: "prepare_ok_answer", does: "prepare", agents: ["accounts"], short: "say yes or no to a person of the team who asked for an OK",
  description:
    "Prepares a card with the answer to somebody of the team who waits for an OK for a sale. Nothing is saved until the person presses Allow. " +
    "Use it for 'allow the sale of Example Seller' and 'say no to him'. " +
    "Do not use it for a sale of the person themselves: nobody allows the own sale. " +
    "Nothing has to be called first. " +
    "It returns who asked and the minutes left.",
  input: {
    who: z.string().max(80).nullable().describe("Name of the person who asked, as it was said; null when no name was said."),
    allow: z.boolean().describe("true for yes, false for no; only as the person said it."),
  },
  roles: HEADS, sections: ["watch"], step: 7,
  example: { say: "allow the sale of Example Seller", input: { who: "Example Seller", allow: true } },
  busy: "Making the card",
  card: "ask_answer",
});

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable();
export const prepareNoticeSettings = defineTool({
  name: "prepare_notice_settings", does: "prepare", agents: ["front_desk"], short: "change what rings on the phone, the quiet hours and the time of the summary",
  description:
    "Prepares a card that changes the notifications of this person alone. Nothing is saved until the person presses Allow. " +
    "Use it for 'do not ring at night', 'tell me about every sale' and 'send the summary at 9'. " +
    "Do not use it to make a phone ring for the first time: that needs the button Turn on in Notifications, on that phone. " +
    "Nothing has to be called first. " +
    "It returns what changes.",
  input: {
    turn_on: z.array(z.enum(NOTICE_KINDS)).max(10).describe("Kinds that shall ring; an empty list when none. ask = somebody needs the OK, answer = answer to the own question, cheap_sale = sale below the normal price, stock = low stock, sale_undone = sale cancelled or goods back, joined = somebody joined, summary = summary of the day, udhaar_old = old money to get, supplier_due = supplier to pay, sale = every sale."),
    turn_off: z.array(z.enum(NOTICE_KINDS)).max(10).describe("Kinds that shall not ring any more; an empty list when none."),
    quiet: z.boolean().nullable().describe("Quiet hours on or off; null when not said."),
    quiet_from: clock.describe("Start of the quiet hours as HH:MM; null when not said."),
    quiet_to: clock.describe("End of the quiet hours as HH:MM; null when not said."),
    ask_in_quiet: z.boolean().nullable().describe("Whether a question for an OK rings in the quiet hours too; null when not said."),
    summary_at: clock.describe("Time of the summary as HH:MM; null when not said."),
  },
  roles: ALL, sections: ["products", "stock", "sales"], step: 7,
  example: { say: "do not ring at night from 11 to 8", input: { turn_on: [], turn_off: [], quiet: true, quiet_from: "23:00", quiet_to: "08:00", ask_in_quiet: null, summary_at: null } },
  busy: "Making the card",
  card: "notice_settings",
  toInput: (input, run) => ({ ...input, zone: run.zone }),
});

export const listNotices = defineTool({
  name: "list_notices", does: "read", agents: ["front_desk"], short: "show the notifications of this person",
  description:
    "Reads the notifications of this person, newest first, as they stand behind the bell. " +
    "Use it for 'what is new' and 'what did the bell say'. " +
    "Do not use it for sales, stock or money: the other tools know those now, a notification is from the time it came. " +
    "Nothing has to be called first. " +
    "It returns the text, the time and whether it was read.",
  input: { limit: z.number().int().min(1).max(50).describe("How many; take 20.") },
  show: ["none"], roles: ALL, sections: ["products", "stock", "sales"], step: 7,
  example: { say: "what is new?", input: { limit: 20 } },
  busy: "Looking at the notifications",
  async run({ limit }, run) {
    const { rows, unread, total } = await run.shop.notices(limit, 0);
    return { data: { not_read: unread, total_count: total, complete: rows.length >= total, rows: rows.map((row) => {
      const { title, body } = noticeText(row.kind, row.details, run.mine.shop.currency);
      return { at: moment(run.zone, new Date(row.at)), title, text: body, read: row.read };
    }) } };
  },
});

export const prepareNoticesRead = defineTool({
  name: "prepare_notices_read", does: "prepare", agents: ["front_desk"], short: "mark all notifications as read",
  description:
    "Prepares a card that marks every notification of this person as read. Nothing is saved until the person presses Allow. " +
    "Use it for 'mark all as read'. " +
    "Do not use it to mark cheap sales as seen (prepare_check_seen of the accounts specialist). " +
    "Nothing has to be called first. " +
    "It returns how many there are.",
  input: {},
  roles: ALL, sections: ["products", "stock", "sales"], step: 7,
  example: { say: "mark all notifications as read", input: {} },
  busy: "Making the card",
  card: "notices_read",
  toInput: () => ({}),
});

export const prepareChatDelete = defineTool({
  name: "prepare_chat_delete", does: "prepare", agents: ["front_desk"], short: "delete an old chat of this person",
  description:
    "Prepares a card that deletes one other chat of this person. What was saved from it stays. Nothing is saved until the person presses Allow. " +
    "Use it for 'delete the chat about the rent'. " +
    "Do not use it for the chat you are in, and you cannot read other chats. " +
    "Nothing has to be called first. " +
    "It returns the chat, or the titles to choose from.",
  input: { title: z.string().min(1).max(80).describe("The title of the chat, or a word of it, as the person said it.") },
  roles: ALL, sections: ["products", "stock", "sales"], step: 7,
  example: { say: "delete the chat about the rent", input: { title: "rent" } },
  busy: "Making the card",
  card: "chat_delete",
  toInput: (input, run) => ({ ...input, this_chat: run.chatId }),
});
