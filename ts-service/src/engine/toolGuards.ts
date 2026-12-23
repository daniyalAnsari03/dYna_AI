import type { FunctionTool, Tool } from "@openai/agents";
import { FILE_HELD_BACK, minimalFileToolInput, isFileTool } from "../tools/fileSupport.js";
import { SEND_EMAIL_TOOL_NAME, minimalEmailToolInput } from "../tools/sendEmail.js";
import { WEB_SEARCH_TOOL_NAME } from "../tools/webSearch.js";

/**
 * Backend locks around tool calls (plan A5.2, A5.5, A5.6).
 *
 * - Call limits: a counter per agent step; when the limit is reached the tool
 *   answers with an "Error: limit reached ..." text and does not run.
 * - Short, redacted summaries of a call's input and result, used for the
 *   Reviewer's evidence and for the tool call history columns.
 */

/** Manager limits per run (plan A5.2). */
export const MANAGER_TOOL_LIMITS: Readonly<Record<string, number>> = {
  web_search: 5,
  create_pdf: 1,
  create_xlsx: 1,
  create_md: 1,
  send_email: 1,
};

export const MAX_TOOL_SUMMARY_CHARS = 500;

export function toolLimitMessage(toolName: string, limit: number): string {
  return `Error: limit reached for ${toolName} in this step (${limit}).`;
}

/** One counter shared by the wrapped tools of one agent step. */
export class ToolCallCounter {
  private readonly used = new Map<string, number>();

  constructor(private readonly limits: Readonly<Record<string, number | undefined>>) {}

  limitFor(toolName: string): number | undefined {
    return this.limits[toolName];
  }

  /** Reserves one call; returns the limit message when no call is left. */
  reserve(toolName: string): string | null {
    const limit = this.limitFor(toolName);
    const used = this.used.get(toolName) ?? 0;
    if (limit !== undefined && used >= limit) {
      return toolLimitMessage(toolName, limit);
    }
    this.used.set(toolName, used + 1);
    return null;
  }

  /** Gives one call back that did nothing yet. */
  release(toolName: string): void {
    this.used.set(toolName, Math.max(0, (this.used.get(toolName) ?? 0) - 1));
  }

  count(toolName: string): number {
    return this.used.get(toolName) ?? 0;
  }
}

/**
 * Wraps a function tool so a call over its limit returns the limit message
 * instead of running. Never used for send_email: its limit lives inside the
 * tool so the SDK keeps the parsed approval input (see createSendEmailTool).
 */
export function withCallLimit(tool: Tool, counter: ToolCallCounter): Tool {
  if (
    tool.type !== "function" ||
    tool.name === SEND_EMAIL_TOOL_NAME ||
    counter.limitFor(tool.name) === undefined
  ) {
    return tool;
  }
  const original = tool as FunctionTool;
  return {
    ...original,
    invoke: async (...args: Parameters<FunctionTool["invoke"]>) => {
      const blocked = counter.reserve(original.name);
      if (blocked !== null) {
        return blocked;
      }
      const output: unknown = await original.invoke(...args);
      // happens once per table at most, see connectors/fileRows.ts
      if (typeof output === "string" && output.startsWith(FILE_HELD_BACK)) counter.release(original.name);
      return output;
    },
  } as Tool;
}

const REDACTED = "[redacted]";
const SECRET_PATTERNS: readonly RegExp[] = [
  // OpenAI-style keys.
  /\b(?:sk|rk)-[A-Za-z0-9_-]{8,}\b/g,
  // Tavily keys.
  /\btvly-[A-Za-z0-9_-]{8,}\b/g,
  // JWT-shaped tokens (Supabase keys, login tokens).
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  // Passwords inside connection strings: scheme://user:password@host
  /(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)[^\s@]+(@)/gi,
  // key=value / key: value secrets.
  /\b((?:api[_-]?key|password|passwd|secret|token|authorization)\s*[=:]\s*)["']?[^\s"',;]+/gi,
];
const SECRET_ENV_NAMES = [
  "OPENAI_API_KEY",
  "TAVILY_API_KEY",
  "SUPABASE_SERVICE_KEY",
  "BREVO_SMTP_KEY",
  "BREVO_SMTP_LOGIN",
  "DB_CONNECTOR_KEY",
];

/** Removes configured secrets and secret-looking values from a text. */
export function redactToolText(text: string): string {
  let masked = String(text ?? "");
  for (const name of SECRET_ENV_NAMES) {
    const value = process.env[name]?.trim();
    if (value !== undefined && value.length >= 8) {
      masked = masked.split(value).join(REDACTED);
    }
  }
  for (const pattern of SECRET_PATTERNS) {
    masked = masked.replace(pattern, (match, ...groups: unknown[]) => {
      const prefix = typeof groups[0] === "string" ? groups[0] : "";
      const suffix =
        typeof groups[1] === "string" && groups[1] === "@" ? "@" : "";
      return prefix.length > 0 ? `${prefix}${REDACTED}${suffix}` : REDACTED;
    });
  }
  return masked;
}

/** Collapses whitespace, redacts and caps a summary at 500 characters. */
export function boundedSummary(text: string, max = MAX_TOOL_SUMMARY_CHARS): string {
  const value = redactToolText(String(text ?? "")).replace(/\s+/g, " ").trim();
  return value.length <= max ? value : `${value.slice(0, max - 3).trimEnd()}...`;
}

/**
 * Short input summary: web_search -> the query; file tools -> the file name
 * only; send_email -> recipients/subject/attachment count, never the body.
 */
export function summarizeToolInput(toolName: string, input: unknown): string {
  const raw = typeof input === "string" ? input : JSON.stringify(input ?? {});
  if (toolName === SEND_EMAIL_TOOL_NAME) {
    return boundedSummary(minimalEmailToolInput(raw));
  }
  if (isFileTool(toolName)) {
    return boundedSummary(minimalFileToolInput(raw));
  }
  if (toolName === WEB_SEARCH_TOOL_NAME) {
    try {
      const parsed = JSON.parse(raw) as { query?: unknown; max_results?: unknown };
      if (typeof parsed.query === "string") {
        const max = typeof parsed.max_results === "number" ? `, max_results: ${parsed.max_results}` : "";
        return boundedSummary(`query: "${parsed.query}"${max}`);
      }
    } catch {
      // fall through to the raw text
    }
  }
  return boundedSummary(raw);
}

/**
 * Short result summary: web_search -> result titles + URLs; file tools ->
 * file name + size (+ data rows); send_email -> the sent / error line.
 */
export function summarizeToolResult(toolName: string, output: unknown): string {
  const text = typeof output === "string" ? output : JSON.stringify(output ?? "");
  const trimmed = text.trim();
  if (/^Error:/i.test(trimmed)) {
    return boundedSummary(trimmed.split(/\r?\n/)[0] ?? trimmed);
  }
  if (toolName === WEB_SEARCH_TOOL_NAME) {
    const lines = trimmed.split(/\r?\n/);
    const items: string[] = [];
    for (let index = 0; index < lines.length; index++) {
      const title = /^\d+\.\s+(.*)$/.exec(lines[index] ?? "");
      if (title === null) continue;
      const url = /^\s*URL:\s*(\S+)/.exec(lines[index + 1] ?? "");
      items.push(url === null ? title[1] ?? "" : `${title[1]} <${url[1]}>`);
    }
    return boundedSummary(items.length > 0 ? items.join("; ") : trimmed);
  }
  if (isFileTool(toolName)) {
    const created = /^Created file "([^"]+)" \(id: [^,]+, (\d+) bytes\)/.exec(trimmed);
    const rows = /^Data rows: (.*)$/m.exec(trimmed);
    if (created !== null) {
      return boundedSummary(
        `${created[1]} (${created[2]} bytes)${rows === null ? "" : `; data rows: ${rows[1]}`}`,
      );
    }
  }
  if (toolName === SEND_EMAIL_TOOL_NAME) {
    return boundedSummary(trimmed.split(/\r?\n/)[0] ?? trimmed);
  }
  return boundedSummary(trimmed);
}
