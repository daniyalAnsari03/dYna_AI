import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { answerMessage, type ChatEvent, type Parts } from "../business/chat.js";
import { Cards, shownCard, type Reader } from "../business/drafts.js";
import { zoneOf } from "../business/rules/dates.js";
import { AIS, aiChoiceShape } from "../aiChoice.js";
import { ROLES, type Role } from "../business/rules/roles.js";
import type { ChatMessage } from "../business/store.js";
import { FileProblem, guessColumns, MAX_FILE_BYTES, readWorkbook } from "../business/workbook.js";
import { photoType } from "../business/photo.js";
import { XLSX_MIME } from "../tools/fileSupport.js";
import { idSchema, line, pageSchema, parse, parseId, Refused, type Door } from "./businessDoor.js";

/** The business chat: messages, cards with Allow and Deny, and attached files. */

const BOOKS: readonly Role[] = ["owner", "manager", "accounts"];

const messageSchema = z.strictObject({
  message_id: z.string().uuid(),
  text: z.string().max(8000).transform((text) => text.replace(/\u0000/g, "").trim()),
  timezone: z.string().max(60).optional(),
  files: z.array(z.string().uuid()).max(3).default([]),
  ...aiChoiceShape,
}).refine((body) => body.text !== "" || body.files.length > 0);
const hashSchema = z.strictObject({ hash: z.string().regex(/^[0-9a-f]{64}$/) });
const readSchema = z.strictObject({ before: z.coerce.number().int().positive().optional() });
const fileSchema = z.strictObject({ name: line(120), data: z.string().min(1).max(Math.ceil((MAX_FILE_BYTES * 4) / 3) + 8) });

const titleOf = (text: string, photo: boolean): string => {
  const words = text.replace(/[\p{Cc}\s]+/gu, " ").trim();
  return words === "" ? (photo ? "Photo of a bill" : "Excel file") : words.length <= 60 ? words : `${words.slice(0, 59).trimEnd()}…`;
};

/** A saved message as the page gets it; the ids of named products stay here. */
const shownMessage = (message: ChatMessage, mine: Reader) => {
  const parts = message.parts as Parts;
  return {
    id: message.id, seq: message.seq, role: message.role, text: message.text, status: message.status, created_at: message.created_at,
    views: parts.views ?? [], files: parts.files ?? [], cards: message.cards.map((card) => shownCard(card, mine)),
  };
};

export function chatRoutes(app: FastifyInstance, door: Door): void {
  const { deps, enter } = door;

  app.get("/business/chats", async (request) => {
    const { shop } = await enter(request, ROLES);
    const { limit, offset } = parse(pageSchema, request.query);
    return shop.chats(limit, offset);
  });

  app.get("/business/chats/:id", async (request) => {
    const { shop, mine } = await enter(request, ROLES);
    const { id } = parseId(idSchema, request.params);
    const chat = await shop.chat(id, 40, parse(readSchema, request.query).before ?? null);
    return { ...chat, messages: chat.messages.map((message) => shownMessage(message, mine)) };
  });

  app.delete("/business/chats/:id", async (request) => {
    const { shop } = await enter(request, ROLES);
    return shop.hideChat(parseId(idSchema, request.params).id);
  });

  app.post("/business/chats/:id/messages", async (request, reply) => {
    const { shop, mine } = await enter(request, ROLES);
    const { id: chatId } = parseId(idSchema, request.params);
    const body = parse(messageSchema, request.body);
    const photo = body.text === "" && (await shop.file(body.files[0]!)).mime.startsWith("image/");
    const { answer_id: answerId } = await shop.startChat({
      id: chatId, messageId: body.message_id, title: titleOf(body.text, photo), text: body.text, files: body.files,
    });

    // a hijacked answer does not carry the headers that were set before
    const kept: Record<string, string> = {};
    for (const name of ["access-control-allow-origin", "vary"]) {
      const value = reply.getHeader(name);
      if (typeof value === "string") kept[name] = value;
    }
    reply.hijack();
    const { raw } = reply;
    raw.writeHead(200, { ...kept, "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", connection: "keep-alive" });
    let open = true;
    raw.on("close", () => { open = false; });
    raw.on("error", () => { open = false; });
    // without a reader the work goes on: the page finds the saved answer later
    const emit = (event: ChatEvent) => {
      if (open) raw.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    const beat = setInterval(() => { if (open) raw.write(": wait\n\n"); }, 10_000);
    emit({ type: "started", answer_id: answerId });
    const work = answerMessage({
      mine, shop, files: deps.files(), model: body.ai === undefined || typeof deps.model !== "string" ? deps.model : AIS[body.ai], thinking: body.thinking, zone: zoneOf(body.timezone, mine.shop.currency), chatId, answerId, emit,
      log: (reason) => request.log.error({ reason, answerId }, "business answer failed"),
    }).finally(() => {
      clearInterval(beat);
      if (open) raw.end();
    });
    deps.keepAlive(work);
    await work;
  });

  // ---------------------------------------------------------------- cards

  app.post("/business/drafts/:id/allow", async (request) => {
    const { shop, mine } = await enter(request, ROLES);
    const { id } = parseId(idSchema, request.params);
    return new Cards(shop, mine, deps.files()).allow(id, parse(hashSchema, request.body).hash);
  });

  app.post("/business/drafts/:id/deny", async (request) => {
    const { shop, mine } = await enter(request, ROLES);
    const { id } = parseId(idSchema, request.params);
    return { outcome: "closed", card: await new Cards(shop, mine, deps.files()).deny(id) };
  });

  // ---------------------------------------------------------------- files

  /** The photo in a chat, only for the person who sent it. */
  app.get("/business/files/:id", async (request, reply) => {
    const { shop } = await enter(request, ROLES);
    const { mime, path } = await shop.file(parseId(idSchema, request.params).id);
    if (!mime.startsWith("image/")) throw new Refused(404, "not_found");
    return reply.header("content-type", mime).header("x-content-type-options", "nosniff").header("cache-control", "private, max-age=3600").send(await deps.files().download(path));
  });

  app.post("/business/files", { bodyLimit: 5 * 1024 * 1024 }, async (request, reply) => {
    const { shop, mine } = await enter(request, BOOKS);
    const { name, data } = parse(fileSchema, request.body);
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new Refused(400, "invalid_request");
    const bytes = Buffer.from(data, "base64");
    const picture = photoType(bytes);
    if (picture !== null) {
      if (bytes.length > MAX_FILE_BYTES) throw new Refused(413, "file_too_large");
      const id = randomUUID();
      const path = `business/${mine.shop_id}/${id}.${picture.ending}`;
      await deps.files().upload({ path, data: bytes, contentType: picture.mime });
      await shop.addFile({ id, name, mime: picture.mime, size: bytes.length, path });
      return reply.code(201).send({ id, name, photo: true });
    }
    // a list of products is for the roles that may add products
    if (mine.me.role === "accounts") throw new Refused(400, "file_type");
    const sheet = await readWorkbook(bytes).catch((error: unknown) => {
      if (error instanceof FileProblem) throw new Refused(error.code === "file_too_large" ? 413 : 400, error.code);
      throw error;
    });
    const id = randomUUID();
    // the name of the file is only shown; the place is made of ids
    const path = `business/${mine.shop_id}/${id}.xlsx`;
    await deps.files().upload({ path, data: bytes, contentType: XLSX_MIME });
    await shop.addFile({ id, name, mime: XLSX_MIME, size: bytes.length, path });
    return reply.code(201).send({
      id, name, columns: sheet.columns, rows: sheet.rows.length, left_out: sheet.left_out,
      first_rows: sheet.rows.slice(0, 3).map((row) => row.values), guess: guessColumns(sheet.columns, mine.shop.sections.includes("variants")),
    });
  });
}
