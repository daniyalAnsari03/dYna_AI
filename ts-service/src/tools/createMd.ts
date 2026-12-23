import { tool } from "@openai/agents";
import { z } from "zod";
import { dataNote, markdownWithData } from "../files/dataTables.js";
import { dataFor, MD_MIME, MD_TOOL_NAME, publishFile, type FileToolOptions } from "./fileSupport.js";

/** `create_md` function tool: a Markdown file, saved like a PDF or workbook. */

export const MAX_MD_CHARS = 60_000;
export const MAX_MD_PREVIEW_CHARS = 6000;

export const CREATE_MD_DESCRIPTION =
  "Creates a Markdown (.md) file and attaches it to this task. Use it only " +
  "when the user asked for a .md or Markdown file. Do not use it for a normal " +
  "chat answer, for a PDF (use create_pdf) or for spreadsheets (use " +
  "create_xlsx). Returns the file name and size, or 'Error: …'.";

export const createMdParameters = z
  .object({
    filename: z.string().trim().min(1).max(80)
      .describe("File name without folders, e.g. 'meeting-notes'. '.md' is added if missing."),
    content: z.string().min(1).max(MAX_MD_CHARS)
      .describe("The complete text of the file in Markdown: headings, lists, tables, links and code blocks. Only facts that were given or found."),
  })
  .strict();

export type CreateMdInput = z.infer<typeof createMdParameters>;

/** The text as it is saved: one kind of line end, no fence around all of it. */
export function markdownText(content: string): string {
  let text = content.replace(/^\ufeff/u, "").replace(/\r\n?/gu, "\n").replace(/\u0000/gu, "").trim();
  const fence = /^(`{3,}|~{3,})(?:markdown|md)[ \t]*\n([\s\S]*)\n\1$/iu.exec(text);
  if (fence !== null) text = fence[2]!.trim();
  return `${text}\n`;
}

export function createMdTool(options: FileToolOptions = {}) {
  return tool({
    name: MD_TOOL_NAME,
    description: CREATE_MD_DESCRIPTION,
    parameters: createMdParameters,
    execute: async (input: CreateMdInput): Promise<string> => {
      const written = markdownText(input.content);
      if (written.trim() === "") return "Error: the Markdown file is empty.";
      const data = await dataFor(options, written, [...written.matchAll(/^#{1,6}\s+(.*)$/gmu)].map((found) => found[1]!));
      if (data?.hold) return data.hold;
      const text = data === null ? written : markdownText(markdownWithData(written, data, MAX_MD_CHARS));
      const start = text.length > MAX_MD_PREVIEW_CHARS ? `${text.slice(0, MAX_MD_PREVIEW_CHARS - 20)}\n...[truncated]` : text;
      const result = await publishFile({ ...options, ...(data === null ? {} : { missingRows: undefined }), fullText: text }, MD_TOOL_NAME, Buffer.from(text, "utf8"), input.filename, ".md", MD_MIME, `Markdown preview:\n${start}`);
        return data !== null && result.startsWith("Created file") ? result + dataNote(data, true) : result;
    },
    errorFunction: () => "Error: could not build the Markdown file.",
  });
}
