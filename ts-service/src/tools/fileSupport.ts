import { randomUUID } from "node:crypto";
import type { FileInsert, FileRow, TaskRepository } from "../db/repository.js";
import type { FileData } from "../files/dataTables.js";
import type { XlsxDataRows } from "../review/validators.js";
import type { FileStorage } from "../storage/fileStorage.js";

/**
 * Shared safety rules for the E0.6a file tools.
 *
 * File names are reduced to a bare, safe, correctly-extended name; bytes go to
 * a private storage object under the owner and task ids, and only a short
 * name/size line is returned to the model.
 */

export const PDF_TOOL_NAME = "create_pdf";
export const XLSX_TOOL_NAME = "create_xlsx";
export const MD_TOOL_NAME = "create_md";
export const PDF_MIME = "application/pdf";
export const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const MD_MIME = "text/markdown";
export const MAX_FILES_PER_TASK = 10;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_FILE_NAME_CHARS = 80;

const FILE_TOOL_NAMES: ReadonlySet<string> = new Set([
  PDF_TOOL_NAME,
  XLSX_TOOL_NAME,
  MD_TOOL_NAME,
]);

export type FileExtension = ".pdf" | ".xlsx" | ".md";

export type FileToolResult = {
  toolName: string;
  id: string;
  name: string;
  sizeBytes: number;
  preview?: string;
  full_text?: string;
  data_rows?: XlsxDataRows;
  ownerId?: string;
};

/** Storage + repository handles a file tool needs, injected per run. */
export type FileToolOptions = {
  userId?: string;
  taskId?: string;
  repo?: TaskRepository;
  storage?: FileStorage;
  /** Called after a file row was written; lets runTask persist name and size. */
  onFileCreated?: (result: FileToolResult) => void | Promise<void>;
  /** Compact text preview appended to tool result so Reviewer can see content. */
  previewText?: string;
  /** Full produced text, recorded only in the current run for checks. */
  fullText?: string;
  /** Structured XLSX row counts, carried into the review validators. */
  dataRows?: XlsxDataRows;
  /** Code-level filename override used to keep one file name per deliverable. */
  forcedFileName?: string;
  /** Earlier messages of the same chat, oldest first. */
  chatTaskIds?: readonly string[];
  /** Layout and colors of the file, kept so the next one looks different. */
  design?: string;
  /** Says which database rows the file still misses; null when nothing is missing. */
  missingRows?: (fileText: string) => Promise<string | null>;
  /** Tables of the database that the file must hold, with their rows. */
  dataTables?: (file: { text: string; headings: string[] }) => Promise<FileData | null>;
  /** The file is only made when it gets rows of the database. */
  onlyWithData?: boolean;
  /** The message of the user, to tell a wished design from one the agent chose. */
  userWords?: string;
  /** Planner member id that created the file, used for revision ownership. */
  ownerId?: string;
};

/** Start of the answer when a file was held back because database rows are missing. */
export const FILE_HELD_BACK = "The file is not saved yet, because rows were missing.";

/** Rows for a data file; a file with only counts is refused through `hold`. */
export async function dataFor(options: FileToolOptions, text: string, headings: string[]): Promise<FileData | null> {
  const data = (await options.dataTables?.({ text, headings })) ?? null;
  if (options.onlyWithData === true && (data === null || (data.hold === null && data.tables.length === 0))) {
    return { tables: [], missing: [], hold: "Error: the file was not made, because there are no rows for it." };
  }
  return data;
}

export function isFileTool(toolName: string): boolean {
  return FILE_TOOL_NAMES.has(toolName);
}

const SAFE_SEGMENT = /[^A-Za-z0-9._-]/g;

/** User and task ids become single safe path segments (UUIDs unchanged). */
export function safePathSegment(value: string): string {
  const cleaned = value.replace(SAFE_SEGMENT, "_").replace(/\.{2,}/g, ".");
  return cleaned.length > 0 ? cleaned : "unknown";
}

/**
 * Reduces any model-supplied file name to a bare name made of
 * `[A-Za-z0-9._-]`, with the forced extension and at most 80 characters.
 * Path separators and `..` never survive.
 */
export function sanitizeFileName(
  fileName: string,
  extension: FileExtension,
): string {
  const lastSegment = fileName.split(/[\\/]/).pop() ?? "";
  let cleaned = lastSegment
    .replace(SAFE_SEGMENT, "_")
    .replace(/\.{2,}/g, ".")
    .replace(/^[._-]+/, "")
    .replace(/[._-]+$/, "");

  if (cleaned.length === 0) {
    cleaned = "file";
  }

  const lower = cleaned.toLowerCase();
  const stem = lower.endsWith(extension)
    ? cleaned.slice(0, cleaned.length - extension.length)
    : cleaned;
  const safeStem = stem.replace(/[._-]+$/, "") || "file";
  const maxStemChars = MAX_FILE_NAME_CHARS - extension.length;
  const limitedStem =
    safeStem.length <= maxStemChars
      ? safeStem
      : safeStem.slice(0, maxStemChars).replace(/[._-]+$/, "") || "file";

  return `${limitedStem}${extension}`;
}

/** `${userId}/${taskId}/${randomUUID()}-${safeName}` (no model text in path). */
export function buildStoragePath(
  userId: string,
  taskId: string,
  safeName: string,
): string {
  return `${safePathSegment(userId)}/${safePathSegment(taskId)}/${randomUUID()}-${safeName}`;
}

/**
 * The only file-tool input persisted or streamed: the requested filename.
 * Document bodies are never written to tool_calls or the SSE snapshot.
 */
export function minimalFileToolInput(input: string): string {
  try {
    const parsed: unknown = JSON.parse(input);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "filename" in parsed &&
      typeof (parsed as { filename?: unknown }).filename === "string"
    ) {
      return JSON.stringify({ filename: (parsed as { filename: string }).filename });
    }
  } catch {
    // Unparseable arguments are still withdrawn completely.
  }
  return "{}";
}

const MAX_KEPT_TEXT_CHARS = 40_000;

function errorText(message: string): string {
  return `Error: ${message}`;
}

/**
 * Uploads bytes, writes the `files` row and returns the short model-visible
 * text (`<name> (<bytes> bytes)`). Every failure becomes `Error: ...`; an
 * upload failure leaves no row behind.
 */
export async function publishFile(
  options: FileToolOptions,
  toolName: string,
  bytes: Buffer,
  requestedName: string,
  extension: FileExtension,
  mimeType: string,
  previewText?: string,
): Promise<string> {
  const { userId, taskId, repo, storage } = options;
  if (
    userId === undefined ||
    taskId === undefined ||
    repo === undefined ||
    storage === undefined
  ) {
    return errorText("file creation is not available for this task.");
  }

  if (bytes.length > MAX_FILE_BYTES) {
    return errorText("file is too large (max 5 MB).");
  }

  if (options.missingRows !== undefined && options.fullText !== undefined) {
    // the check is a help: when it cannot run, the file is made as before
    const missing = await options.missingRows(options.fullText).catch(() => null);
    if (missing !== null) return missing;
  }

  let existingCount: number;
  try {
    existingCount = (await repo.listFiles(taskId)).length;
  } catch {
    return errorText("could not check the existing files for this task.");
  }
  if (existingCount >= MAX_FILES_PER_TASK) {
    return errorText(
      `this task already has the maximum of ${MAX_FILES_PER_TASK} files.`,
    );
  }

  const forced = options.forcedFileName;
  const safeName = sanitizeFileName(
    // the kept name belongs to a file of the same kind
    forced !== undefined && forced.toLowerCase().endsWith(extension) ? forced : requestedName,
    extension,
  );
  const storagePath = buildStoragePath(userId, taskId, safeName);

  try {
    await storage.upload({
      path: storagePath,
      data: bytes,
      contentType: mimeType,
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes("is not available")) {
      return errorText(error.message);
    }
    return errorText("could not upload the file to storage.");
  }

  let insertedRow: FileRow;
  try {
    insertedRow = await repo.insertFile({
      task_id: taskId,
      name: safeName,
      mime_type: mimeType,
      storage_path: storagePath,
      size_bytes: bytes.length,
      ...(options.design === undefined ? {} : { design: options.design }),
    });
  } catch {
    return errorText("could not register the file.");
  }

  if (options.fullText !== undefined && extension !== ".md") {
    // only a help for later messages; the file itself is already saved
    await storage.uploadText?.(storagePath, options.fullText.slice(0, MAX_KEPT_TEXT_CHARS)).catch(() => undefined);
  }

  const resolvedPreview = previewText ?? options.previewText;
  await options.onFileCreated?.({
    toolName,
    id: insertedRow.id,
    name: safeName,
    sizeBytes: bytes.length,
    preview: resolvedPreview,
    full_text: options.fullText,
    ...(options.dataRows === undefined ? {} : { data_rows: options.dataRows }),
    ...(options.ownerId === undefined ? {} : { ownerId: options.ownerId }),
  });
  if (resolvedPreview !== undefined && resolvedPreview.length > 0) {
    return `Created file "${safeName}" (id: ${insertedRow.id}, ${bytes.length} bytes)\n\n${resolvedPreview}`;
  }
  return `Created file "${safeName}" (id: ${insertedRow.id}, ${bytes.length} bytes)`;
}
