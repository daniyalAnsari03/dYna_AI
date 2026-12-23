import type { Tool } from "@openai/agents";
import { createImageSearchTool } from "./imageSearch.js";
import { createMdTool } from "./createMd.js";
import { createPdfTool } from "./createPdf.js";
import { createXlsxTool } from "./createXlsx.js";
import type { FileToolOptions } from "./fileSupport.js";
import {
  createSendEmailTool,
  type SendEmailApprovalInfo,
} from "./sendEmail.js";
import type { EmailSender } from "../email/emailSender.js";
import { createWebSearchTool, type TavilySearch } from "./webSearch.js";

/**
 * UI tool name -> SDK tool factory (E0.5, extended in E0.6a).
 *
 * Gating rule: `buildToolsFor` returns ONLY the tools whose UI name is in
 * `enabled_tools`. An unknown UI name is ignored (never an error), and when a
 * UI tool is not enabled the agent receives none of its tools at all rather
 * than disabled ones.
 */

export const UI_TOOL_WEB_SEARCH = "Web search";
export const UI_TOOL_FILES = "Files";
export const UI_TOOL_EMAIL = "Email";

export type ToolContext = FileToolOptions & {
  /** TAVILY_API_KEY; missing only disables live search. */
  tavilyApiKey?: string;
  /** Test seam replacing the real Tavily `search` function. */
  tavilySearch?: TavilySearch;
  /** Email transport seam (E0.6b); missing only makes sends fail clearly. */
  emailSender?: EmailSender;
  /** Display name stored on approval rows created by this agent. */
  agentName?: string;
  /** Earlier messages of the same chat, oldest first. */
  chatTaskIds?: readonly string[];
  /** Says which database rows a file still misses. */
  missingRows?: (fileText: string) => Promise<string | null>;
  /** Tables of the database that a file must hold. */
  dataTables?: FileToolOptions["dataTables"];
  /** The message of the user. */
  userWords?: string;
  /** Lets runTask replace the call id with the DB approval id. */
  onApprovalCreated?: (info: SendEmailApprovalInfo) => void;
  /** Run-level gate checked before an email approval can be created. */
  canSendEmail?: () => boolean | Promise<boolean>;
  /** Max send_email calls for this run (plan A5.2). */
  emailSendLimit?: number;
};

type ToolFactory = (ctx: ToolContext) => Tool[];

const TOOL_FACTORIES: ReadonlyMap<string, ToolFactory> = new Map<
  string,
  ToolFactory
>([
  [
    UI_TOOL_WEB_SEARCH,
    (ctx) => [
      createWebSearchTool({
        apiKey: ctx.tavilyApiKey,
        search: ctx.tavilySearch,
      }),
      createImageSearchTool({ apiKey: ctx.tavilyApiKey, search: ctx.tavilySearch }),
    ],
  ],
  [UI_TOOL_FILES, (ctx) => [createPdfTool(ctx), createXlsxTool(ctx), createMdTool(ctx)]],
  [
    UI_TOOL_EMAIL,
    (ctx) => [
      createSendEmailTool({
        userId: ctx.userId,
        taskId: ctx.taskId,
        repo: ctx.repo,
        storage: ctx.storage,
        sender: ctx.emailSender,
        agentName: ctx.agentName,
        onApprovalCreated: ctx.onApprovalCreated,
        canCreateApproval: ctx.canSendEmail,
        ...(ctx.emailSendLimit === undefined ? {} : { maxSends: ctx.emailSendLimit }),
      }),
    ],
  ],
]);

/** Tools allowed by `enabledTools`, in enabled order; unknown/duplicate skipped. */
export function buildToolsFor(
  enabledTools: readonly string[],
  ctx: ToolContext = {},
): Tool[] {
  const tools: Tool[] = [];
  const seen = new Set<string>();
  for (const uiName of enabledTools) {
    if (seen.has(uiName)) {
      continue;
    }
    seen.add(uiName);
    const factory = TOOL_FACTORIES.get(uiName);
    if (factory !== undefined) {
      tools.push(...factory(ctx));
    }
  }
  return tools;
}
