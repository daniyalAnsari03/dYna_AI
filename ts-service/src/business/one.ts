import { Agent, OpenAIProvider, toolNamespace, toolSearchTool, type AgentInputItem, type FunctionTool, type Model, type ModelRequest } from "@openai/agents";
import { settingsFor } from "./agents.js";
import { allowed, groupSkill, oneSkill, toolFor, usesSizes, type Run, type Tool } from "./registry.js";
import type { Thinking } from "../aiChoice.js";
import { TOOLS } from "./tools/index.js";

/**
 * One agent that keeps the whole message (plan "AI reliability", step 2). A few tools that look something up are always open.
 * The others lie in 11 groups; the agent opens the groups that the jobs need, and gets their tools together with the text
 * that says how the work is done. There are no handoffs. What a role may do is decided by the same `allowed` as before.
 */

/** The switch: without it the front desk and its specialists answer, as before. */
export const oneAgent = (): boolean => process.env.BUSINESS_AGENTS === "one";
export const ONE = "one";

export const OPEN = ["find_product", "find_person", "find_record", "get_overview", "list_customers", "get_full_detail", "make_bill_pdf", "get_total"] as const;

export const GROUPS = {
  sale: { about: "goods that left the shop, came back or were exchanged; bills, sales of a day or of one seller", tools: ["prepare_sale", "prepare_sale_return", "prepare_sale_cancel", "prepare_exchange", "get_sale", "list_sales", "prepare_due_date", "list_orders", "list_sales_to_check"] },
  order: { about: "goods for later, orders that went out, price offers", tools: ["prepare_order", "prepare_order_status", "prepare_quotation", "list_orders", "prepare_sale"] },
  customers: { about: "customers, their limit, ledger, payments, day of payment, reminders, areas", tools: ["prepare_customer", "prepare_customer_payment", "prepare_payment_cancel", "prepare_person_remove", "prepare_due_date", "get_customer_ledger", "list_sales", "list_areas", "prepare_area"] },
  given_and_special: { about: "goods that another shop took only to show; special prices of a customer", tools: ["list_given_goods", "prepare_goods_given", "prepare_given_sold", "prepare_given_back", "get_special_prices", "prepare_special_prices", "prepare_special_prices_off"] },
  money: { about: "expenses, cash, bank, money of the owner, closing the day, GST", tools: ["get_balances", "get_cash_book", "list_expenses", "prepare_expenses", "prepare_expense_cancel", "prepare_money_move", "prepare_owner_money", "prepare_day_closing", "get_gst_summary", "prepare_gst"] },
  staff: { about: "people who work here, attendance, advances, salaries", tools: ["list_staff", "list_attendance", "prepare_attendance", "prepare_staff_advance", "prepare_salary", "prepare_salary_cancel", "prepare_staff_member"] },
  team_and_shop: { about: "people with a login, their role and limit; the shop itself; cheap sales to check, who waits for an OK; notifications; old chats", tools: ["list_team", "prepare_team_member", "prepare_shop", "list_sales_to_check", "prepare_sale_checked", "prepare_ok_answer", "list_notices", "prepare_notices_read", "prepare_notice_settings", "prepare_chat_delete"] },
  products: { about: "new products, names, units, sizes, colours, sets, selling and purchase rates, lists of products, an Excel file", tools: ["list_products", "prepare_product", "prepare_sized_product", "prepare_set", "prepare_product_remove", "prepare_product_import", "prepare_selling_rate", "prepare_purchase_rate", "prepare_thaan_lengths"] },
  stock: { about: "goods that came without a supplier, broke or were lost, a count, godowns, thaans, stock history, expiry", tools: ["list_products", "get_stock_history", "prepare_stock_change", "prepare_stock_count", "prepare_thaan_lengths", "prepare_warehouse_transfer", "prepare_warehouse", "list_given_goods"] },
  purchase: { about: "goods from a supplier, a photo of a bill, suppliers, money to them, what we owe", tools: ["check_bill", "list_purchases", "get_supplier_ledger", "prepare_purchase", "prepare_purchase_return", "prepare_purchase_cancel", "prepare_supplier", "prepare_supplier_payment", "prepare_payment_cancel", "prepare_person_remove", "prepare_purchase_rate"] },
  reports: { about: "profit, best and slow sellers, trends, old debts, stock value, what to order, who changed what, a report as a file", tools: ["get_profit_report", "get_sales_report", "get_dues_report", "get_stock_report", "get_cash_report", "get_person_report", "get_changes", "list_sizes_and_colours", "list_sales_to_check", "make_report_file"] },
} as const satisfies Record<string, { about: string; tools: readonly string[] }>;
export type GroupId = keyof typeof GROUPS;
const IDS = Object.keys(GROUPS) as GroupId[];

const named = (names: readonly string[], run: Run): Tool[] => names.map((name) => {
  const found = TOOLS.find((item) => item.name === name);
  if (found === undefined) throw new Error(`dYna Business: there is no tool ${name}`);
  return found;
}).filter((item) => allowed(item, run.mine));

/** A salesman never had the reports; the one list in it that their role could open stays away from them as well. */
const hidden = (id: GroupId, run: Run): boolean => id === "reports" && run.mine.me.role === "salesman";

/** Every tool that this person can reach with the one agent, by group. */
export const reachable = (run: Run) => ({ open: named(OPEN, run), groups: IDS.filter((id) => !hidden(id, run)).map((id) => ({ id, tools: named(GROUPS[id].tools, run) })).filter(({ tools }) => tools.length > 0) });

type Item = Awaited<ReturnType<Model["getResponse"]>>["output"][number];
type Named = { type?: string; name?: string; namespace?: string };
/**
 * The names of the tools are unique, so a call with a wrong group, or with none, is still clear: it goes to that tool.
 * Without this the whole answer ended in an error. A tool of a group that is not open yet opens the group, and the agent calls it again.
 */
export function rightGroup(item: Item, request: Pick<ModelRequest, "tools">): Item {
  const call = item as Named & { callId?: string };
  if (call.type !== "function_call" || call.name === undefined) return item;
  const there = (request.tools as Named[]).filter((tool) => tool.name === call.name && tool.type === "function");
  if (there.some((tool) => tool.namespace === call.namespace)) return item;
  if (there[0] !== undefined) {
    const { namespace: _wrong, ...rest } = call;
    return { ...rest, ...(there[0].namespace === undefined ? {} : { namespace: there[0].namespace }) } as Item;
  }
  const groups = IDS.filter((id) => (GROUPS[id].tools as readonly string[]).includes(call.name!)).slice(0, 1);
  return { type: "tool_search_call", call_id: call.callId, execution: "client", status: "completed", arguments: { groups } } as unknown as Item;
}

/** Tools that were loaded later stand in the history already. Sent again at the top, they would change the start of the request, and nothing of it would be cached. */
function slim(model: Model): Model {
  const without = (request: ModelRequest): ModelRequest => ({ ...request, tools: request.tools.filter((item) => (item as { namespace?: string }).namespace === undefined) });
  return { getResponse: async (request) => { const answer = await model.getResponse(without(request)); return { ...answer, output: answer.output.map((item) => rightGroup(item, request)) }; }, getStreamedResponse: (request) => model.getStreamedResponse(without(request)) };
}
const models = new Map<string, Promise<Model>>();
export function modelOf(model: string | Model): Promise<Model> {
  if (typeof model !== "string") return Promise.resolve(slim(model));
  let made = models.get(model);
  if (made === undefined) { made = Promise.resolve(new OpenAIProvider().getModel(model)).then(slim); models.set(model, made); }
  return made;
}

export type Opened = Map<string, FunctionTool[]>;

/** `facts` is the part of the facts that stays the same through a chat; what changes stands at the end of the messages. */
export async function buildOne(run: Run, facts: string, model: string | Model, opened: Opened, thinking: Thinking = "low"): Promise<Agent> {
  const { open, groups } = reachable(run);
  const sizes = usesSizes(run.mine);
  // the descriptions speak of specialists; here they are groups
  const make = (item: Tool): FunctionTool => { const made = toolFor(item, run); return { ...made, description: made.description.replace(/\bthe (\w+(?: or \w+)?) specialists?\b/g, "another group: $1").replace("the specialists have", "the groups have") }; };
  const ids = groups.map(({ id }) => id);
  const search = toolSearchTool({
    execution: "client",
    description: `Opens groups of tools, with the text that says how their work is done. Open all groups that the message needs in one call.\n${groups.map(({ id, tools }) => `- ${id}: ${GROUPS[id].about}. Tools: ${tools.map((item) => item.name).join(", ")}`).join("\n")}`,
    parameters: { type: "object", properties: { groups: { type: "array", items: { type: "string", enum: ids }, description: "The groups to open." } }, required: ["groups"], additionalProperties: false },
    execute: ({ toolCall }) => {
      const asked = (toolCall.arguments as { groups?: unknown } | null)?.groups;
      return ids.filter((id) => Array.isArray(asked) && asked.includes(id)).flatMap((id) => {
        let made = opened.get(id);
        if (made === undefined) {
          made = [...toolNamespace({ name: id, description: groupSkill(id), tools: groups.find((group) => group.id === id)!.tools.map(make) })];
          opened.set(id, made);
        }
        return made;
      });
    },
  });
  return new Agent({
    name: ONE, instructions: `${oneSkill(sizes)}\n\n---\n\n${facts}`, model: await modelOf(model), modelSettings: settingsFor(model, thinking),
    tools: [...open.map(make), ...(groups.length === 0 ? [] : [search])],
  });
}

/** The names of the card tools that were opened in this answer. */
export const openedCards = (opened: Opened): string[] => [...opened.values()].flat().map((item) => item.name).filter((name) => name.startsWith("prepare_"));

/** The last step of an answer without tools: the same start of the request, so that it stays cached, and no call allowed. */
export const silent = (agent: Agent): Agent => agent.clone({ modelSettings: { ...agent.modelSettings, toolChoice: "none" } });
export type History = AgentInputItem[];
