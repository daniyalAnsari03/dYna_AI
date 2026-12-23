import { z } from "zod";
import { stripHandoffBlock } from "../engine/handoff.js";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Agent, type Model, type Tool } from "@openai/agents";
import {
  ensureSharedLanguageRule,
  withSharedLanguageRule,
} from "../agents/instructions.js";
import {
  DB_AGENT_NAME,
  DbCallBudget,
  buildDatabaseMap,
  buildDbTools,
  type DbToolContext,
} from "./dbTools.js";

/**
 * The database_operator agent (plan B6). It is not a planner team member:
 * the Manager calls it through the `ask_database` tool (agent as tool), so
 * its approval cards pause and resume the same run (SDK 0.21.0 bubbles nested
 * tool approvals up to the outer run) and the Manager writes the final answer.
 */

export const ASK_DATABASE_TOOL_NAME = "ask_database";
export const DB_OPERATOR_MAX_TURNS = 100;

export const DATABASE_OPERATOR_KEY = "database_operator";

let skillCache: string | undefined;

export async function loadDatabaseOperatorSkill(): Promise<string> {
  if (skillCache !== undefined) return skillCache;
  const path = fileURLToPath(new URL("../../skills/database_operator/SKILL.md", import.meta.url));
  const raw = await readFile(path, "utf8");
  skillCache = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").trim();
  return skillCache;
}

export function askDatabaseDescription(connectionName: string): string {
  return (
    `Asks the Database operator to answer one question about the user's connected database "${connectionName}", ` +
    "or to make one change the user clearly asked for. Use it for any question about data in that database " +
    "(counts, totals, per-month numbers, finding rows, adding or changing a row). Do not use it for general " +
    "questions, web facts or other databases, and do not ask it to change data the user did not ask to change. " +
    "Returns the operator's answer with FACTS from the database tools; changes and some reads wait for the " +
    "user's approval card."
  );
}

export async function buildDatabaseOperatorAgent(
  ctx: DbToolContext,
  options: { model?: Model | string; today: string },
): Promise<Agent> {
  await ensureSharedLanguageRule();
  const skill = await loadDatabaseOperatorSkill();
  const tools = buildDbTools({ ...ctx, agentName: ctx.agentName ?? DB_AGENT_NAME }, new DbCallBudget());
  const map = buildDatabaseMap({
    connection: ctx.connection,
    tables: ctx.tables,
    toolNames: tools.map((entry) => (entry.type === "function" ? entry.name : "")).filter(Boolean),
    timeZone: ctx.timeZone,
    today: options.today,
  });
  return new Agent({
    name: DB_AGENT_NAME,
    instructions: withSharedLanguageRule(`${skill}\n\n${map}`),
    tools,
    // One tool call at a time: one approval card at a time, in order.
    modelSettings: { parallelToolCalls: false },
    ...(options.model === undefined ? {} : { model: options.model }),
  });
}

const askDatabaseSchema = z.object({
  input: z.string().describe("The question, or the one change, for the Database operator."),
  step: z
    .string()
    .nullable()
    .describe(
      "Short label shown on screen for this check: 3 to 6 English words that name what you look at for THIS question, " +
        'for example "Checking orders and stock", "Finding out-of-stock products", "Looking up the return policy". No numbers and no result.',
    ),
});

export async function buildAskDatabaseTool(
  ctx: DbToolContext,
  options: { model?: Model | string; today: string; onAnswer?: (text: string) => void; /** What the file step needs from this read; "" when no file is wanted. */ rowsForFile?: () => Promise<string> },
): Promise<Tool> {
  const cards = new Set<string>();
  const agent = await buildDatabaseOperatorAgent(
    {
      ...ctx,
      onToolCall: (record) => {
        if (record.card !== null) cards.add(record.card.title);
        ctx.onToolCall?.(record);
      },
    },
    options,
  );
  return agent.asTool({
    toolName: ASK_DATABASE_TOOL_NAME,
    toolDescription: askDatabaseDescription(ctx.connection.name),
    parameters: askDatabaseSchema,
    // The operator gets only the question; the step label is for the screen.
    inputBuilder: ({ params }) => params.input,
    runOptions: { maxTurns: DB_OPERATOR_MAX_TURNS },
    customOutputExtractor: async (result) => {
      const text = typeof result.finalOutput === "string" ? result.finalOutput : String(result.finalOutput ?? "");
      options.onAnswer?.(text);
      const rows = await (options.rowsForFile?.() ?? Promise.resolve("")).catch(() => "");
      const data = rows === "" ? "" : `\n\n${rows}`;
      if (cards.size === 0) return text + data;
      const titles = [...cards].map((title) => `"${title}"`).join(", ");
      return `${text}${data}\n\nCARDS ON THE USER'S SCREEN: ${titles}. The user already sees these numbers and rows above your answer.`;
    },
  });
}

/** Answers shorter than this are never replaced: a short reply is fine as it is. */
const MIN_FULL_ANSWER_CHARS = 400;

/**
 * The user sees only the Manager's answer, never the database answer. When the
 * Manager shortened a long database answer to a fraction of it ("the content
 * is given above"), the full database answer is shown instead, without its
 * FACTS/NOTES block. A Manager answer with a file link keeps its text and
 * gets the full answer after it.
 */
export function completeDatabaseAnswer(
  finalText: string,
  databaseAnswer: string | null,
  /** True when a data card is on screen: its rows need no copy in the text. */
  cardShown = false,
): string {
  if (databaseAnswer === null) return finalText;
  const answer = stripHandoffBlock(databaseAnswer);
  const body = (cardShown ? answer.replace(/^\s*\|.*$/gm, "").replace(/\n{3,}/g, "\n\n") : answer).trim();
  if (body.length < MIN_FULL_ANSWER_CHARS) return finalText;
  if (finalText.trim().length >= body.length * 0.6) return finalText;
  return finalText.includes("](") ? `${finalText.trimEnd()}\n\n${body}` : body;
}
