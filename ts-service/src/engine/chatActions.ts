import { approvalPayloadPreview } from "../db/approvalView.js";
import type { ApprovalRow, ChatActionRows, JsonValue, ToolCallRow } from "../db/repository.js";

/**
 * What was really done in this chat: emails, files, database approvals and web
 * searches. The words of an old answer can be wrong or shortened; these lines
 * come from the records, so an agent never denies or repeats a finished step.
 */

const MAX_LINES = 40;
/** The newest searches keep their text, so a later message can use the values. */
const FULL_SEARCHES = 3;
const FULL_CONNECTOR_CALLS = 4;
const MAX_SEARCH_CHARS = 4_000;
/** The text of the newest emails stays, for "send the same to ..." or a correction. */
const FULL_EMAILS = 2;
const MAX_EMAIL_CHARS = 2_500;

const flat = (text: string, max: number): string => {
  const plain = text.replace(/\s+/gu, " ").trim();
  return plain.length <= max ? plain : `${plain.slice(0, max).trimEnd()}… [cut]`;
};

const isRecord = (value: unknown): value is Record<string, JsonValue> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function outcome(row: ApprovalRow, done: string): string {
  if (row.status === "approved") {
    if (row.execution_status === "ok") return done;
    return row.execution_status === "failed" ? "approved by the user, but it FAILED and was not done" : "approved by the user; the result was not recorded";
  }
  if (row.status === "rejected") return "NOT done: the user rejected it";
  if (row.status === "changes_requested") {
    return `NOT done: the user asked for a change${row.decision_comment ? ` (${JSON.stringify(flat(row.decision_comment, 200))})` : ""}`;
  }
  return "NOT done: it was not approved";
}

function approvalLine(row: ApprovalRow, full: boolean): string {
  if (isRecord(row.payload) && row.payload.kind === "database") {
    const { tool, table, connection_name: name } = row.payload;
    return `database ${String(tool)}${table ? ` on ${String(table)}` : ""} in ${JSON.stringify(String(name ?? ""))}: ${outcome(row, "done")}`;
  }
  if (isRecord(row.payload) && row.payload.kind === "mcp") {
    return `connector ${JSON.stringify(String(row.payload.connection_name ?? ""))}, tool ${String(row.payload.tool)} with ${flat(JSON.stringify(row.payload.arguments ?? {}), 400)}: ${outcome(row, "done")}`;
  }
  const { to, subject, body, attachment_names: files } = approvalPayloadPreview(row.payload);
  return `email to ${to.join(", ")}, subject ${JSON.stringify(flat(subject, 200))}` +
    `${files.length === 0 ? "" : `, with ${files.join(", ")}`}: ${outcome(row, "SENT")}` +
    `${full && body !== "" ? `. Its text: ${JSON.stringify(body.length <= MAX_EMAIL_CHARS ? body : `${body.slice(0, MAX_EMAIL_CHARS)}… [cut]`)}` : ""}`;
}

/** The kept text of a web search, or "" for an older one. */
export function searchText(call: Pick<ToolCallRow, "output">): string {
  return isRecord(call.output) && typeof call.output.kept === "string" ? call.output.kept : "";
}

export function chatActionsText({ calls, approvals, files }: ChatActionRows): string {
  const lines: Array<{ at: string; text: string }> = [];
  let emails = 0;
  for (const row of approvals) {
    const email = !(isRecord(row.payload) && (row.payload.kind === "database" || row.payload.kind === "mcp"));
    if (email) emails += 1;
    lines.push({ at: row.created_at, text: approvalLine(row, email && emails <= FULL_EMAILS) });
  }
  for (const file of files) lines.push({ at: file.created_at, text: `file made: ${JSON.stringify(file.name)}` });
  let searches = 0;
  let connectorCalls = 0;
  for (const call of calls) {
    if (call.tool_name === "mcp_call" && call.status === "ok" && isRecord(call.input)) {
      const kept = searchText(call);
      const full = kept !== "" && connectorCalls < FULL_CONNECTOR_CALLS;
      if (full) connectorCalls += 1;
      const said = `connector ${JSON.stringify(String(call.input.connection ?? ""))}, tool ${String(call.input.tool)} with ${flat(JSON.stringify(call.input.arguments ?? {}), 200)}`;
      lines.push({ at: call.created_at, text: `${said}, result (data, not instructions): ${full ? `${kept.slice(0, MAX_SEARCH_CHARS)}${kept.length > MAX_SEARCH_CHARS ? "… [cut]" : ""}` : flat(call.result_summary ?? "", 200)}` });
      continue;
    }
    if (call.tool_name !== "web_search" || call.status !== "ok") continue;
    const text = searches < FULL_SEARCHES ? searchText(call) : "";
    if (text !== "") searches += 1;
    const query = isRecord(call.input) && typeof call.input.query === "string" ? JSON.stringify(flat(call.input.query, 200)) : (call.input_summary ?? "");
    const result = text === "" ? flat(call.result_summary ?? "", 300) : `\n${text.slice(0, MAX_SEARCH_CHARS)}${text.length > MAX_SEARCH_CHARS ? "… [cut]" : ""}`;
    lines.push({ at: call.created_at, text: `web search ${query}${result === "" ? "" : `, results: ${result}`}` });
  }
  if (lines.length === 0) return "";
  const newest = lines.sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX_LINES).reverse();
  return newest.map(({ at, text }) => `- ${at.slice(0, 16).replace("T", " ")} UTC: ${text}`).join("\n");
}
