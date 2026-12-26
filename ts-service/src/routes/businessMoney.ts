import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { Cards } from "../business/drafts.js";
import { METHODS, Money, type Inputs } from "../business/inputs.js";
import { isProblem } from "../business/problems.js";
import { usesSizes } from "../business/registry.js";
import { cellsOf, cashReport, changesReport, duesReport, peopleReport, profitReport, reportTitle, salesReport, stockReport, type Made, type Report, type ReportDesk } from "../business/reports.js";
import { REPORT_FORMATS, reportFile, type ReportFormat } from "../business/reportFile.js";
import { whatText } from "../business/moneyViews.js";
import { dayIn, isDay, zoneOf } from "../business/rules/dates.js";
import type { Role } from "../business/rules/roles.js";
import { ROLES } from "../business/rules/roles.js";
import type { DraftKind, Mine } from "../business/store.js";
import { XLSX_MIME } from "../tools/fileSupport.js";
import { line, parse, parseId, Refused, type Door, type Entry } from "./businessDoor.js";
import { refuse } from "./businessStock.js";

/** Cash, expenses and reports on the screens. No model: the sums, the cards and the SQL of the chat. */

const HEADS: readonly Role[] = ["owner", "manager"];
const BOOKS: readonly Role[] = ["owner", "manager", "accounts"];

const day = z.string().refine(isDay);
const requestId = z.string().uuid();
const note = line(300).nullable();
const amount = Money.positive();
const method = z.enum(METHODS);
const zone = z.string().max(60).optional();

const bookSchema = z.strictObject({ from: day, to: day, account: z.string().uuid().optional() }).refine(({ from, to }) => from <= to);
const expensesSchema = z.strictObject({
  from: day, to: day, category: z.string().trim().min(1).max(40).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
}).refine(({ from, to }) => from <= to);
const noSchema = z.object({ no: z.coerce.number().int().positive().max(2_000_000_000) });
const expenseSchema = z.strictObject({ request_id: requestId, category: line(40), amount, method, date: day, note });
const cancelSchema = z.strictObject({ request_id: requestId, reason: line(200) });
const moveSchema = z.strictObject({ request_id: requestId, from_id: z.string().uuid(), to_id: z.string().uuid(), amount, date: day, note });
const ownerSchema = z.strictObject({ request_id: requestId, kind: z.enum(["in", "out"]), amount, method, date: day, note });
const countSchema = z.strictObject({ request_id: requestId, method, date: day, counted: Money, note });

const days = { from: day, to: day };
const REPORTS = {
  profit: { roles: HEADS, schema: z.object({ ...days, group: z.enum(["none", "day", "month", "product", "category", "customer", "size", "colour", "part"]).default("none") }) },
  sales: { roles: BOOKS, schema: z.object({ ...days, group: z.enum(["day", "month", "product", "category", "customer", "salesman", "size", "colour", "part", "set"]).default("day") }) },
  dues: { roles: BOOKS, schema: z.object({ kind: z.enum(["collect", "pay"]).default("collect"), days: z.coerce.number().int().min(0).max(3650).default(0) }) },
  stock: { roles: HEADS, schema: z.object({ kind: z.enum(["value", "not_selling", "running_out"]).default("value"), days: z.coerce.number().int().min(1).max(365).default(60) }) },
  money: { roles: BOOKS, schema: z.object(days) },
  people: { roles: HEADS, schema: z.object({ ...days, member: z.string().trim().min(1).max(80).optional() }) },
  changes: { roles: HEADS, schema: z.object({ ...days, member: z.string().trim().min(1).max(80).optional() }) },
} as const;
type ReportName = keyof typeof REPORTS;
const nameSchema = z.object({ name: z.enum(Object.keys(REPORTS) as [ReportName, ...ReportName[]]) });
const chatReportSchema = z.object({ id: z.string().uuid(), report: z.string().uuid() });
const fileSchema = z.strictObject({ format: z.enum(REPORT_FORMATS), title: z.string().max(80).optional() });

async function made(name: ReportName, query: Record<string, unknown>, desk: ReportDesk): Promise<Made> {
  // days that are the wrong way round are a wrong request, not an empty report
  const inOrder = <T extends { from: string; to: string }>(input: T): T => {
    if (input.from > input.to) throw new Refused(400, "invalid_request");
    return input;
  };
  switch (name) {
    case "profit": return profitReport(desk, inOrder(parse(REPORTS.profit.schema, query)));
    case "sales": return salesReport(desk, { ...inOrder(parse(REPORTS.sales.schema, query)), order: "high", limit: 370 });
    case "dues": {
      const input = parse(REPORTS.dues.schema, query);
      return duesReport(desk, { kind: input.kind, older: input.days });
    }
    case "stock": return stockReport(desk, parse(REPORTS.stock.schema, query));
    case "money": return cashReport(desk, inOrder(parse(REPORTS.money.schema, query)));
    case "people": {
      const input = inOrder(parse(REPORTS.people.schema, query));
      return peopleReport(desk, { ...input, member: input.member ?? null });
    }
    case "changes": {
      const input = inOrder(parse(REPORTS.changes.schema, query));
      return changesReport(desk, { ...input, member: input.member ?? null, limit: 500, offset: 0 });
    }
  }
}

const MIME: Record<ReportFormat, [string, string]> = { excel: [XLSX_MIME, "xlsx"], pdf: ["application/pdf", "pdf"] };
async function sendFile(reply: FastifyReply, shop: Mine["shop"], report: Report, title: string, format: ReportFormat) {
  const [mime, ending] = MIME[format];
  // the name of the file in a header has to be plain; the page gives it the real title
  return reply.header("content-type", mime).header("x-content-type-options", "nosniff")
    .header("content-disposition", `attachment; filename="report.${ending}"`).send(await reportFile(shop, report, title, format));
}

export function moneyRoutes(app: FastifyInstance, door: Door): void {
  const { deps, enter } = door;

  /** Only the card with its figures and warnings: the person looks at it and presses Save, which is its Allow. */
  async function card<K extends DraftKind>({ shop, mine }: Entry, reply: FastifyReply, kind: K, id: string, input: Inputs[K]) {
    const result = await new Cards(shop, mine, deps.files()).prepare(kind, input, { chatId: null, answerId: null, id });
    return isProblem(result) ? refuse(reply, result) : { card: result.draft };
  }

  app.get("/business/money/balances", async (request) => (await enter(request, BOOKS)).shop.balances());

  app.get("/business/money/book", async (request) => {
    const { shop } = await enter(request, BOOKS);
    const { from, to, account } = parse(bookSchema, request.query);
    const book = await shop.cashBook(account ?? null, from, to, 500);
    return { ...book, rows: book.rows.map((row) => ({ ...row, what: whatText(row) })) };
  });

  app.get("/business/money/expenses", async (request) => {
    const { shop } = await enter(request, BOOKS);
    const { category, ...list } = parse(expensesSchema, request.query);
    return shop.expenses({ ...list, category: category ?? null });
  });

  app.post("/business/money/expenses", async (request, reply) => {
    const entry = await enter(request, BOOKS);
    const { request_id, ...input } = parse(expenseSchema, request.body);
    return card(entry, reply, "expense", request_id, input);
  });

  app.post("/business/money/expenses/:no/cancel", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { no } = parseId(noSchema, request.params);
    const { request_id, reason } = parse(cancelSchema, request.body);
    return card(entry, reply, "expense_cancel", request_id, { expense_no: no, reason });
  });

  app.post("/business/money/move", async (request, reply) => {
    const entry = await enter(request, BOOKS);
    const { request_id, ...input } = parse(moveSchema, request.body);
    return card(entry, reply, "money_move", request_id, input);
  });

  app.post("/business/money/owner", async (request, reply) => {
    const entry = await enter(request, HEADS);
    const { request_id, ...input } = parse(ownerSchema, request.body);
    return card(entry, reply, "owner_money", request_id, input);
  });

  app.post("/business/money/count", async (request, reply) => {
    const entry = await enter(request, BOOKS);
    const { request_id, ...input } = parse(countSchema, request.body);
    return card(entry, reply, "day_closing", request_id, input);
  });

  // ----------------------------------------------------------------- reports

  app.get("/business/reports/:name", async (request, reply) => {
    const { name } = parseId(nameSchema, request.params);
    const { shop, mine } = await enter(request, REPORTS[name].roles);
    const { timezone, format, ...query } = (request.query ?? {}) as Record<string, unknown>;
    const { currency } = mine.shop;
    const own = zoneOf(parse(zone, timezone), currency);
    // a shop without sizes and colours has nothing to split by them
    if (!usesSizes(mine) && ["size", "colour", "part", "set"].includes(String(query.group))) throw new Refused(400, "invalid_request");
    const { report, data } = await made(name, query, { shop, currency, today: dayIn(own, new Date()), zone: own });
    if (format !== undefined) return sendFile(reply, mine.shop, report, reportTitle(report), parse(z.enum(REPORT_FORMATS), format));
    const { title, note: about, tiles, total, chart, remarks } = report;
    return { report: { title, note: about, tiles, total, chart, remarks, ...cellsOf(report, currency, false) }, ...(name === "changes" || name === "people" ? { team: data.team } : {}) };
  });

  /** The file of a report of an own chat, from the figures that are kept with it. */
  app.get("/business/chats/:id/reports/:report", async (request, reply) => {
    const { shop, mine } = await enter(request, ROLES);
    const { id, report: wanted } = parseId(chatReportSchema, request.params);
    const { format, title } = parse(fileSchema, request.query);
    const report = await shop.chatReport(id, wanted);
    return sendFile(reply, mine.shop, report, line(80).safeParse(title).data ?? reportTitle(report), format);
  });
}
