import { NonRetryableSubtaskError } from "./scheduler.js";

/**
 * Handoff block check (plan A3.1, A5.4).
 *
 * Every built-in team member except the Reviewer ends its answer with:
 *
 *   FACTS:
 *   - <fact> | source: <...> | date: <...>
 *   NOTES:
 *   - <...>
 *
 * Text parsing was kept instead of SDK structured output (`outputType`):
 * the Writer's answer is the user-facing Markdown deliverable and the
 * review/validator pipeline works on that text.
 */

export const HANDOFF_RETRY_MESSAGE =
  "Add the FACTS and NOTES blocks. Reply with only these two blocks, in this exact format:\n" +
  "FACTS:\n- <fact> | source: <URL or \"supplied material\" or tool name> | date: <date or \"n/a\">\n" +
  "NOTES:\n- <anything missing, doubtful, not found>";

const FACTS_LINE = /^[ \t]*(?:\*\*)?FACTS(?:\*\*)?:[ \t]*(?:\*\*)?[ \t]*$/gm;
const NOTES_LINE = /^[ \t]*(?:\*\*)?NOTES(?:\*\*)?:[ \t]*(?:\*\*)?[ \t]*$/m;

/** Index of the last "FACTS:" line that is followed by a "NOTES:" line, or -1. */
function handoffStart(text: string): number {
  let start = -1;
  for (const match of text.matchAll(FACTS_LINE)) {
    const rest = text.slice((match.index ?? 0) + match[0].length);
    if (NOTES_LINE.test(rest)) {
      start = match.index ?? -1;
    }
  }
  return start;
}

/** True when the text has a FACTS: block followed by a NOTES: block. */
export function hasHandoffBlock(text: string): boolean {
  return handoffStart(String(text ?? "")) >= 0;
}

/** The handoff block (from the last FACTS: line to the end), or "". */
export function extractHandoffBlock(text: string): string {
  const value = String(text ?? "");
  const start = handoffStart(value);
  return start < 0 ? "" : value.slice(start).trim();
}

/** The answer without its trailing handoff block (what the user should see). */
export function stripHandoffBlock(text: string): string {
  const value = String(text ?? "");
  const start = handoffStart(value);
  return start < 0 ? value : value.slice(0, start).trimEnd();
}

export class HandoffMissingError extends NonRetryableSubtaskError {
  constructor(agentName: string) {
    super(
      `${agentName} did not add the FACTS and NOTES blocks after one retry, so this step failed.`,
    );
    this.name = "HandoffMissingError";
  }
}
