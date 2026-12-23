import { tool, type FunctionTool } from "@openai/agents";
import { z } from "zod";

/**
 * `start_team` (owner-approved Manager-first routing, 2026-12-21): the Manager
 * gets every request first and calls this tool only for a big job. The Manager
 * agent stops at this tool (SDK `stopAtToolNames`); the engine then plans and
 * runs the team and gives the Manager the reviewed outputs for the final answer.
 */
export const START_TEAM_TOOL_NAME = "start_team";

export const START_TEAM_DESCRIPTION =
  "Hands a big job to the team of specialist agents (research, analysis, writing, review). " +
  "Use it for: research that needs several sources; market size, competitor or business strategy work; a business plan or strategy for starting, growing or pricing a business, even with a given budget; " +
  "a detailed comparison with current data; a long report or a PDF report that needs research; " +
  "fact checking several claims with sources; a job that combines research, analysis and a file. " +
  "Do NOT use it for greetings, small talk, simple questions, explanations, advice, translation, " +
  "rewriting or summarizing pasted text, one quick search, calculations on given numbers, one simple file or sending an email. " +
  "Call it as your first and only action, with no text before or after it. " +
  "Returns a confirmation; the team then does the work and you write the final answer later.";

/** The answer when the job needs the user's database, which the team cannot read. */
export const TEAM_HAS_NO_DATABASE =
  "The team was not started: it cannot read the user's connected database. Do this job yourself now: " +
  "read the data with ask_database, then make the file the user asked for with the file tool, with all rows.";

export const startTeamParameters = z
  .object({
    reason: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .describe("One line: why this job needs the team (for example \"research with sources and a PDF\")."),
  })
  .strict();

export function createStartTeamTool(
  onStart: ((reason: string) => void) | null,
): FunctionTool {
  let started = false;
  return tool({
    name: START_TEAM_TOOL_NAME,
    description: START_TEAM_DESCRIPTION,
    parameters: startTeamParameters,
    execute: async ({ reason }) => {
      if (onStart === null) return TEAM_HAS_NO_DATABASE;
      if (started) {
        return "Error: limit reached for start_team in this step (1).";
      }
      started = true;
      onStart(reason);
      return "The team is starting. Write nothing else.";
    },
  }) as unknown as FunctionTool;
}
