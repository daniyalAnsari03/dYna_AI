import { t } from "./businessWords";
import { saveFile } from "./nativeApp";
import { authHeaders, refreshSessionToken, tsRequest } from "./api";
import { ApiError, NetworkError } from "./errors";
import type { Ai, Level } from "./aiChoice";
import type { NeedsOk } from "./businessWatch";

/** Chats, cards, products and stock of dYna Business: the shapes and the calls. */

// ---------------------------------------------------------------- cards and tables

/** One value, or the old and the new one. */
export type Cell = string | { from: string; to: string };
export type Column = { label: string; number: boolean };
export type Card = {
  delivery?: { order: number; rate: "retail" | "wholesale"; fixed?: boolean };
  title: string;
  name: string | null;
  lines: { label: string; value: Cell }[];
  table: { columns: Column[]; rows: Cell[][]; more: number } | null;
  total: { label: string; value: string } | null;
  warnings: string[];
  /** the colour of each row of the table */
  colours?: (string | null)[];
};
export type CardState = "open" | "saved" | "denied" | "replaced" | "expired";
export type ShownCard = { id: string; kind: string; card: Card; hash: string; state: CardState; saved: string | null; /** above the discount limit */ ok?: NeedsOk | null; /** of the sale this card made; due: null when all is paid, left out when the card does not say */ bill?: { no: number; note: string; total: string; due?: string | null } };
export type Mark = "low" | "out" | "expired" | null;
export type Tile = { label: string; value: string; note: string | null };
/** say: the whole sentence, for sizes that are finished */
export type Attention = { text: string; value: string; mark: Mark; say?: string };
export type TableView = {
  type: "table";
  title: string;
  note: string | null;
  columns: Column[];
  rows: Cell[][];
  marks: Mark[];
  /** the colours of the goods in each row */
  colours?: string[][];
  total: number;
};
/** the PDF of a saved sale, or of an order or a quotation, fetched when Download is pressed */
export type BillView = { type: "bill"; title: string; note: string | null; no: number; paper?: "order" | "quotation"; total?: string; /** still to pay */ due?: string; state?: "paid" | "cancelled" };
/** One series: columns for days or months, a line for many of them, bars for names. */
export type Chart = { form: "columns" | "line" | "bars"; label: string; points: { label: string; value: number; text: string }[] };
/** the rows hold the same figures as the chart */
export type ChartView = Omit<TableView, "type" | "marks"> & { type: "chart"; chart: Chart };
/** a file of a report of this chat, fetched when Download is pressed */
export type ReportView = { type: "report"; title: string; note: string | null; format: "excel" | "pdf"; chat: string; report: string; rows?: number };
export type DashboardView = { type: "dashboard"; title: string; note: string | null; tiles: Tile[]; attention: Attention[]; chart?: Chart | null };
export type View = TableView | BillView | ChartView | ReportView | DashboardView;

// ---------------------------------------------------------------- chats

export type SentFile = { id: string; name: string };
export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  status: "running" | "done" | "failed";
  views: View[];
  files: SentFile[];
  cards: ShownCard[];
};
export type ChatRow = { id: string; title: string; updated_at: string };
export type ChatPart = { id: string; title: string; more: boolean; messages: (ChatMessage & { seq: number })[] };

export type ChatEvent =
  | { type: "started"; answer_id: string }
  | { type: "step"; label: string }
  | { type: "view"; view: View }
  | { type: "card"; card: ShownCard }
  | { type: "text"; text: string }
  | { type: "done"; status: "done" | "failed" };

export type Decision =
  | { outcome: "saved" | "closed" | "renewed" | "needs_ok"; card: ShownCard }
  | { outcome: "failed"; say: string };

export const send = <T>(path: string, method: string, body?: unknown) =>
  tsRequest<T>(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(chosen.length === 0 ? body : { ...(body as object), stock: chosen }) }) });
/** The thaans a person chose go with the one call that is made inside: each form sends its body as it is. */
let chosen: readonly unknown[] = [];
export function withChoices<T>(choices: readonly unknown[], call: () => T): T {
  chosen = choices;
  try {
    return call();
  } finally {
    chosen = [];
  }
}

/** The same words the card has: a phone number with too few digits. */
export function shortPhone(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (phone.trim() === "" || (digits.length >= 10 && !(digits.startsWith("03") && digits.length < 11))) return null;
  return t`This phone number has only ${digits.length} ${digits.length === 1 ? "digit" : "digits"}. Please check it.`;
}

export const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export const listChats = (offset = 0, limit = 30) =>
  tsRequest<{ total: number; rows: ChatRow[] }>(`/business/chats?limit=${limit}&offset=${offset}`);
export const readChat = (id: string, before?: number) =>
  tsRequest<ChatPart>(`/business/chats/${id}${before === undefined ? "" : `?before=${before}`}`);
export const deleteChat = (id: string) => send<unknown>(`/business/chats/${id}`, "DELETE");
export const changeDeliveryRate = ({ id, hash, card }: ShownCard, rate: "retail" | "wholesale") =>
  send<{ card: ShownCard }>(`/business/orders/order/${card.delivery!.order}/status`, "POST", { draft: id, hash, rate });
export const allowCard = ({ id, hash }: ShownCard) => send<Decision>(`/business/drafts/${id}/allow`, "POST", { hash });
export const denyCard = ({ id }: ShownCard) => send<Decision>(`/business/drafts/${id}/deny`, "POST");

const base = () => process.env.NEXT_PUBLIC_TS_API_URL ?? "http://localhost:4000";

/** The same login rule as every other call: one silent refresh, then the answer counts. */
async function open(path: string, init: RequestInit): Promise<Response> {
  const go = async (headers: Record<string, string>) => {
    try {
      return await fetch(`${base()}${path}`, { ...init, headers: { ...headers, ...init.headers } });
    } catch {
      throw new NetworkError(t("No connection. Try again."));
    }
  };
  let response = await go(await authHeaders());
  if (response.status === 401) {
    const token = await refreshSessionToken();
    if (token !== null) response = await go({ Authorization: `Bearer ${token}` });
  }
  if (response.ok) return response;
  const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const code = typeof body?.error === "string" ? body.error : undefined;
  throw new ApiError(code ?? t`Something went wrong ( ${response.status})`, response.status, code, body ?? undefined);
}

/** Cuts the arriving text into events; half an event waits for its other half. */
export function eventReader(): (piece: string) => ChatEvent[] {
  let rest = "";
  return (piece) => {
    const blocks = (rest + piece).split("\n\n");
    rest = blocks.pop() ?? "";
    return blocks.flatMap((block) => {
      if (!block.startsWith("data: ")) return [];
      try {
        return [JSON.parse(block.slice(6)) as ChatEvent];
      } catch {
        return [];
      }
    });
  };
}

/** Sends one message and hands over every event of the answer. */
export async function ask(
  chatId: string,
  message: { id: string; text: string; files: readonly string[]; ai?: Ai; thinking?: Level },
  onEvent: (event: ChatEvent) => void,
): Promise<void> {
  const response = await open(`/business/chats/${chatId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message_id: message.id, text: message.text, timezone: zone(), files: message.files, ai: message.ai, thinking: message.thinking }),
  });
  const reader = response.body?.getReader();
  if (reader === undefined) return;
  const decoder = new TextDecoder();
  const read = eventReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    for (const event of read(decoder.decode(value, { stream: true }))) onEvent(event);
  }
}

// ---------------------------------------------------------------- Excel files

/** Size and colour are only there for a shop that uses them; the guess of the server tells. */
export const FIELDS = ["name", "size", "colour", "category", "unit", "qty", "cost", "retail", "wholesale"] as const;
export type Field = (typeof FIELDS)[number];
export type ColumnChoice = Record<Exclude<Field, "size" | "colour">, string | null> & { size?: string | null; colour?: string | null };
export type SheetFile = {
  id: string;
  name: string;
  columns: string[];
  rows: number;
  left_out: number;
  first_rows: (string | number | null)[][];
  guess: ColumnChoice;
};
export const MAX_FILE_BYTES = 3 * 1024 * 1024;

const base64 = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,/, ""));
    reader.onerror = () => reject(new Error(t("The file could not be read.")));
    reader.readAsDataURL(file);
  });

// ---------------------------------------------------------------- photos of bills

export const PHOTO_TYPES = "image/jpeg,image/png,image/webp";
export const isPhoto = (name: string) => /\.(jpe?g|png|webp)$/i.test(name);
/** Large enough to read small handwriting, small enough to send from a phone. */
const PHOTO_SIDE = 2200;

/** Turns the photo upright and makes it smaller; the picture itself when the browser cannot. */
async function smaller(file: File): Promise<Blob> {
  try {
    const picture = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, PHOTO_SIDE / Math.max(picture.width, picture.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(picture.width * scale);
    canvas.height = Math.round(picture.height * scale);
    const context = canvas.getContext("2d");
    if (context === null) return file;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    for (const quality of [0.85, 0.6]) {
      const made = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (made !== null && made.size <= MAX_FILE_BYTES) return made;
    }
    return file;
  } catch {
    return file;
  }
}

export async function uploadPhoto(file: File): Promise<SentFile> {
  if (!isPhoto(file.name) && !PHOTO_TYPES.split(",").includes(file.type)) throw new ApiError("file_type", 400, "file_type");
  const picture = await smaller(file);
  if (picture.size > MAX_FILE_BYTES) throw new ApiError("file_too_large", 413, "file_too_large");
  const name = `${file.name.replace(/\.[^.]*$/, "").slice(-100) || "photo"}.jpg`;
  return send<SentFile>("/business/files", "POST", { name, data: await base64(picture) });
}

/** Only .xlsx, up to 3 MB; anything else is refused before it is sent. */
export async function uploadSheet(file: File): Promise<SheetFile> {
  if (!/\.xlsx$/i.test(file.name)) throw new ApiError("file_type", 400, "file_type");
  if (file.size > MAX_FILE_BYTES) throw new ApiError("file_too_large", 413, "file_too_large");
  if (file.size === 0) throw new ApiError("file_empty", 400, "file_empty");
  return send<SheetFile>("/business/files", "POST", { name: file.name.slice(-120), data: await base64(file) });
}

// ---------------------------------------------------------------- products and stock

export type Unit = { name: string; contains: number };
export type Product = {
  id: string;
  name: string;
  category: string | null;
  base_unit: string;
  units: Unit[];
  nicknames: string[];
  stock: number;
  low_stock_at: number | null;
  state: "ok" | "low" | "out";
  retail: number | null;
  wholesale: number | null;
  rev: number;
  /** not sent to a role that may not see purchase rates */
  cost?: number | null;
  /** every purchase rate in stock, when there is more than one */
  costs?: number[];
  /** how much of the stock other shops have to show; missing when there is none */
  with_others?: number;
  /** only for one size and colour of a product that has them */
  style_id?: string;
  style?: string;
  size?: string | null;
  colour?: string | null;
  description?: string | null;
};
export const unitsOf = (product: Pick<Product, "base_unit" | "units">): Unit[] => [{ name: product.base_unit, contains: 1 }, ...product.units];
export type ProductList = { total: number; rows: Product[]; categories: string[] };
export type OverviewData = { tiles: Tile[]; attention: Attention[]; products: number | null; low: number; /** sales to look at, and questions that wait; only for who can answer */ checks?: number; asks?: number };
export type ProductForm = {
  name: string;
  category: string | null;
  base_unit: string;
  units: Unit[];
  nicknames: string[];
  low_stock_at: number | null;
  retail: number | null;
  wholesale: number | null;
  /** what the shop wants to remember about it, for itself and its customers */
  description?: string | null;
};
export type Opening = { qty: number; unit: string; cost: number | null };
export type Reason = "received" | "found" | "damaged" | "lost" | "own_use" | "expired";
export const REASONS: readonly { reason: Reason; label: string; text: string; comes: boolean }[] = [
  { reason: "received", get label() { return t("Goods came in"); }, get text() { return t("New stock from a supplier"); }, comes: true },
  { reason: "found", get label() { return t("Found"); }, get text() { return t("It was there but not saved"); }, comes: true },
  { reason: "damaged", get label() { return t("Damaged"); }, get text() { return t("Broken or spoiled"); }, comes: false },
  { reason: "lost", get label() { return t("Lost"); }, get text() { return t("Missing or stolen"); }, comes: false },
  { reason: "own_use", get label() { return t("Own use"); }, get text() { return t("Taken for the shop or home"); }, comes: false },
  { reason: "expired", get label() { return t("Expired"); }, get text() { return t("Expired"); }, comes: false },
];
export type Saved = { card: ShownCard };

export const getOverview = () => tsRequest<OverviewData>(`/business/overview?${new URLSearchParams({ timezone: zone() })}`);

export function listProducts(query: { filter: "all" | "low"; query: string; category: string | null; offset: number }) {
  const params = new URLSearchParams({ filter: query.filter, query: query.query, limit: "50", offset: String(query.offset) });
  if (query.category !== null) params.set("category", query.category);
  return tsRequest<ProductList>(`/business/products?${params}`);
}

export const addProduct = (requestId: string, form: ProductForm, opening: Opening | null) =>
  send<Saved>("/business/products", "POST", { request_id: requestId, ...form, opening });
export const editProduct = (requestId: string, { id, rev }: Product, form: ProductForm) =>
  send<Saved>(`/business/products/${id}`, "PUT", { request_id: requestId, rev, ...form });
export const changeStock = (
  requestId: string,
  id: string,
  body: { change: number; unit: string; reason: Reason; cost: number | null; note: string | null },
) => send<Saved>(`/business/products/${id}/stock`, "POST", { request_id: requestId, ...body });
export const countStock = (requestId: string, id: string, counted: number, unit: string) =>
  send<Saved>(`/business/products/${id}/count`, "POST", { request_id: requestId, counted, unit });
export const archiveProduct = (requestId: string, id: string) =>
  send<Saved>(`/business/products/${id}/archive`, "POST", { request_id: requestId });
export const productHistory = (id: string) =>
  tsRequest<TableView>(`/business/products/${id}/history?${new URLSearchParams({ timezone: zone() })}`);
export const prepareImport = (requestId: string, fileId: string, columns: ColumnChoice) =>
  send<Saved>("/business/products/import", "POST", { request_id: requestId, file_id: fileId, columns });

/** The Excel file of all products; the day is that of this device, as 2026-12-31. */
export const downloadProducts = () =>
  downloadFile(
    `/business/products/export?${new URLSearchParams({ timezone: zone() })}`,
    `products-${new Intl.DateTimeFormat("en-CA").format(new Date())}.xlsx`,
  );

/** A picture of the server as an address for an img; give it back with URL.revokeObjectURL. */
export const readPicture = async (path: string) => URL.createObjectURL(await (await open(path, {})).blob());

/** A photo that was sent in a chat, only for the person who sent it. */
export const getSentPhoto = (id: string) => readPicture(`/business/files/${id}`);

export const readFile = async (path: string): Promise<Blob> => (await open(path, {})).blob();

/** A file of the server, saved on the device. */
export async function downloadFile(path: string, name: string): Promise<void> {
  const response = await open(path, {});
  await saveFile(await response.blob(), name);
}

// ---------------------------------------------------------------- numbers on the screens

const NUMBER = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
/** "1,800" and "0.5"; a missing value is a dash */
export const amount = (value: number | null | undefined) =>
  value === null || value === undefined ? "—" : NUMBER.format(value);

/** "Rs 3,500" */
export const cash = (value: number, currency: string) => `${value < 0 ? "-" : ""}${currency === "PKR" ? "Rs" : currency} ${amount(Math.abs(Math.round(value * 100) / 100))}`;

/** What a person types: "1,800", " 12.5 ", also with Urdu digits. null = empty, NaN = no number. */
export function typedNumber(text: string): number | null {
  const plain = text
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))
    .replace(/[,٬\s]/g, "")
    .replace("٫", ".");
  if (plain === "") return null;
  return /^\d+(\.\d*)?$|^\.\d+$/.test(plain) ? Number(plain) : Number.NaN;
}
