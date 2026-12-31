import type { Usage } from "@openai/agents";
import { z } from "zod";
import {
  MAX_MARKETPLACE_MEMBERS,
  marketplaceInstructions,
  type MarketplacePlanAgent,
} from "../marketplace/rules.js";
import type { AiChoice } from "../aiChoice.js";
import { withSharedLanguageRule } from "./instructions.js";
import { requestedFiles, wantsFile, type RequestedFiles, type WantsFile } from "../memory/taskKind.js";
import {
  getAgentTemplate,
  TEAM_TOOL_NAMES,
  teamToolSchema,
  type TeamTool,
} from "./templates.js";
import { MD_TOOL_NAME, PDF_TOOL_NAME, XLSX_TOOL_NAME } from "../tools/fileSupport.js";
import {
  UI_TOOL_FILES,
  UI_TOOL_WEB_SEARCH,
} from "../tools/registry.js";
import { WEB_SEARCH_TOOL_NAME } from "../tools/webSearch.js";

export const MAX_SUBTASKS = 8;
export const MAX_GOAL_SUMMARY_CHARS = 200;
export const MAX_BRIEF_DELIVERABLE_CHARS = 300;
export const MAX_BRIEF_ITEM_CHARS = 120;
export const MAX_BRIEF_DONE_WHEN_ITEMS = 4;
export const MAX_BRIEF_MUST_NOT_ITEMS = 3;

function cappedLine(maxChars: number) {
  return z
    .string()
    .transform((value) =>
      value.trim().replace(/\s+/gu, " ").slice(0, maxChars),
    );
}

function cappedItems(maxItems: number) {
  return z
    .array(cappedLine(MAX_BRIEF_ITEM_CHARS))
    .transform((items) =>
      items.filter((item) => item.length > 0).slice(0, maxItems),
    );
}

export const goalSummarySchema = cappedLine(MAX_GOAL_SUMMARY_CHARS);

export const subtaskBriefSchema = z
  .object({
    deliverable: cappedLine(MAX_BRIEF_DELIVERABLE_CHARS),
    done_when: cappedItems(MAX_BRIEF_DONE_WHEN_ITEMS),
    must_not: cappedItems(MAX_BRIEF_MUST_NOT_ITEMS),
  })
  .strict()
  .refine(
    (brief) =>
      brief.deliverable.length > 0 &&
      brief.done_when.length >= 2 &&
      brief.done_when.every((item) => item.length > 0),
    { message: "brief needs a deliverable and 2 to 4 done_when items" },
  );

export type SubtaskBrief = z.infer<typeof subtaskBriefSchema>;

export const teamPlanMemberSchema = z
  .object({
    id: z.string().trim().min(1).max(100).optional(),
    template: z.string().trim().min(1),
    focus: z.string().trim().min(1).max(300).optional(),
  })
  .strict();

export const subtaskSchema = z
  .object({
    id: z.string().trim().min(1).max(100),
    title: z.string().trim().min(1).max(300),
    agent_instance_id: z.string().trim().min(1).max(100),
    depends_on: z.array(z.string().trim().min(1).max(100)).max(MAX_SUBTASKS),
    optional: z.boolean().default(false),
    brief: subtaskBriefSchema.optional(),
  })
  .strict();

export const teamPlanSchema = z
  .object({
    goal_summary: goalSummarySchema.optional(),
    agents: z.array(teamPlanMemberSchema).min(1).max(6),
    subtasks: z.array(subtaskSchema).max(MAX_SUBTASKS).optional(),
  })
  .strict();

export type TeamPlan = z.infer<typeof teamPlanSchema>;
export type TeamPlanSource = "planned" | "fallback";

export type ResolvedTeamMember = {
  requiredDocumentTool?: typeof PDF_TOOL_NAME | typeof XLSX_TOOL_NAME;
  id: string;
  template: string;
  name: string;
  position: number;
  focus: string | null;
  tools: TeamTool[];
  instructions?: string;
};

/** One validated, de-duplicated subtask of a team plan. */
export type ValidatedSubtask = {
  id: string;
  title: string;
  agent_instance_id: string;
  depends_on: string[];
  optional: boolean;
  brief?: SubtaskBrief;
};

export type TeamPlanResult = {
  source: TeamPlanSource;
  attempts: 1 | 2;
  members: ResolvedTeamMember[];
  subtasks: ValidatedSubtask[];
  goalSummary: string;
  brief: SubtaskBrief;
};

export type TeamPlannerInput = {
  goal: string;
  enabledTools: readonly string[];
  webSearchEnabled?: boolean;
  attempt: 1 | 2;
  memoryBlock?: string;
  marketplaceAgents?: readonly MarketplacePlanAgent[];
  /** The AI chosen for this message. */
  choice?: AiChoice;
  /** Additive best-effort usage observation for the model-backed planner. */
  usageSink?: (usage: Usage | null) => void;
};

export type TeamPlanner = (
  input: TeamPlannerInput,
) => unknown | Promise<unknown>;

export const FALLBACK_TEMPLATE_KEYS = [
  "researcher",
  "writer",
  "reviewer",
] as const;

export function enabledTeamTools(
  enabledTools: readonly string[],
): Set<TeamTool> {
  const enabled = new Set<TeamTool>();
  for (const uiName of enabledTools) {
    if (uiName === UI_TOOL_WEB_SEARCH) {
      enabled.add(WEB_SEARCH_TOOL_NAME as TeamTool);
    } else if (uiName === UI_TOOL_FILES) {
      enabled.add(PDF_TOOL_NAME as TeamTool);
      enabled.add(XLSX_TOOL_NAME as TeamTool);
      enabled.add(MD_TOOL_NAME as TeamTool);
    }
  }
  return enabled;
}

function intersection(
  allowed: readonly TeamTool[],
  enabled: ReadonlySet<TeamTool>,
): TeamTool[] {
  return TEAM_TOOL_NAMES.filter(
    (tool) => allowed.includes(tool) && enabled.has(tool),
  );
}

function isFileTool(tool: TeamTool): boolean {
  return tool === PDF_TOOL_NAME || tool === XLSX_TOOL_NAME;
}

function applyWantsFile(
  tools: TeamTool[],
  wants: WantsFile,
): TeamTool[] {
  return tools.filter(
    (tool) =>
      (tool !== PDF_TOOL_NAME || wants.pdf) &&
      (tool !== XLSX_TOOL_NAME || wants.xlsx),
  );
}

/** Only the last non-Reviewer file-capable member keeps file tools. */
function keepSingleFileProducer(
  members: readonly ResolvedTeamMember[],
): ResolvedTeamMember[] {
  let producerIndex = -1;
  for (const [index, member] of members.entries()) {
    if (member.template !== "reviewer" && member.tools.some(isFileTool)) {
      producerIndex = index;
    }
  }
  // a Markdown file can be asked for next to a PDF or a workbook
  const isMd = (tool: TeamTool): boolean => tool === MD_TOOL_NAME;
  const mdIndex = members.map((member) => member.template !== "reviewer" && member.tools.some(isMd)).lastIndexOf(true);
  return members.map((member, index) => {
    if (member.template === "reviewer") return member;
    const tools = member.tools.filter((tool) =>
      (index === producerIndex || !isFileTool(tool)) && (index === mdIndex || !isMd(tool)));
    return tools.length === member.tools.length ? member : { ...member, tools };
  });
}

function resolveMember(
  key: string,
  position: number,
  focus: string | null,
  enabled: ReadonlySet<TeamTool>,
  wants: WantsFile,
  explicitId?: string,
  marketplace?: MarketplacePlanAgent,
): ResolvedTeamMember | string {
  const template = getAgentTemplate(key);
  if (template !== undefined) {
    return {
      id: explicitId ?? `agent-${position}`,
      template: template.key,
      name: template.name,
      position,
      focus,
      tools: applyWantsFile(intersection(template.allowed_tools, enabled), wants),
    };
  }
  if (marketplace !== undefined) {
    return {
      id: explicitId ?? `agent-${position}`,
      template: marketplace.key,
      name: marketplace.name,
      position,
      focus,
      tools: applyWantsFile(intersection(marketplace.allowedTools, enabled), wants),
      instructions: withSharedLanguageRule(marketplaceInstructions(marketplace)),
    };
  }
  return `unknown template "${key}"`;
}

/** Case/whitespace-insensitive title key used for duplicate merge. */
export function normalizeSubtaskTitle(title: string): string {
  return title.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

/** One-line goal summary built in code; no model or memory text involved. */
export function buildGoalSummary(goal: string): string {
  return goal.trim().replace(/\s+/gu, " ").slice(0, MAX_GOAL_SUMMARY_CHARS);
}

export function buildDeterministicBrief(
  goal: string,
  title?: string,
  pending?: RequestedFiles,
): SubtaskBrief {
  const clean = goal.trim().replace(/\s+/gu, " ");
  const subject = (clean.length > 0 ? clean : "the user's goal").slice(0, 200);
  const scoped =
    title === undefined || title.trim().length === 0
      ? subject
      : `${title.trim().replace(/\s+/gu, " ").slice(0, 120)}: ${subject}`.slice(
          0,
          MAX_BRIEF_DELIVERABLE_CHARS,
        );
  const wants = requestedFiles(goal, pending);
  return {
    deliverable: `Finished work for ${scoped}`.slice(
      0,
      MAX_BRIEF_DELIVERABLE_CHARS,
    ),
    done_when: [
      `The finished result for ${subject} is present in full.`,
      "The work is complete and usable without another plan.",
    ].map((item) => item.slice(0, MAX_BRIEF_ITEM_CHARS)),
    must_not: wants.pdf || wants.xlsx || wants.md ? [] : ["no PDF/Excel file"],
  };
}

function memoryFragments(memoryBlock: string | undefined): string[] {
  if (memoryBlock === undefined) {
    return [];
  }
  const lines = memoryBlock
    .split(/\r?\n/u)
    .map((line) => line.trim().replace(/\s+/gu, " "))
    .filter((line) => line.length >= 12);
  const tokens = memoryBlock
    .split(/\s+/u)
    .map((token) => token.replace(/[^\p{L}\p{N}_-]/gu, ""))
    .filter((token) => token.length >= 12);
  return [...new Set([...lines, ...tokens])];
}

function containsMemory(text: string, fragments: readonly string[]): boolean {
  const normalized = text.replace(/\s+/gu, " ").trim();
  return fragments.some((fragment) => normalized.includes(fragment));
}

function cleanBrief(
  brief: SubtaskBrief | undefined,
  goal: string,
  title: string,
  lines: readonly string[],
): SubtaskBrief {
  if (brief === undefined) {
    return buildDeterministicBrief(goal, title);
  }
  const text = `${brief.deliverable} ${brief.done_when.join(" ")} ${brief.must_not.join(" ")}`;
  return containsMemory(text, lines)
    ? buildDeterministicBrief(goal, title)
    : brief;
}

/** Dependency waves in plan order; null when the graph has a cycle. */
export function subtaskWaves(
  subtasks: readonly ValidatedSubtask[],
): string[][] | null {
  const remaining = new Set(subtasks.map((subtask) => subtask.id));
  const waves: string[][] = [];
  while (remaining.size > 0) {
    const ready = subtasks
      .filter(
        (subtask) =>
          remaining.has(subtask.id) &&
          subtask.depends_on.every(
            (dependency) => !remaining.has(dependency),
          ),
      )
      .map((subtask) => subtask.id);
    if (ready.length === 0) {
      return null;
    }
    waves.push(ready);
    for (const id of ready) {
      remaining.delete(id);
    }
  }
  return waves;
}

function resolveInstanceId(
  value: string,
  members: readonly ResolvedTeamMember[],
): string | null {
  const member = members.find(
    (candidate) => candidate.id === value || candidate.template === value,
  );
  return member?.id ?? null;
}

/**
 * Validates subtasks and merges duplicates (same instance + normalized title).
 * A duplicate's dependants are remapped to the surviving id.
 */
export function validateSubtasks(
  raw: readonly ValidatedSubtask[] | undefined,
  members: readonly ResolvedTeamMember[],
  goal: string,
  memoryLinesList: readonly string[] = [],
): ValidatedSubtask[] | string {
  if (raw === undefined) {
    return [];
  }
  if (raw.length > MAX_SUBTASKS) {
    return "too many subtasks";
  }

  const seenIds = new Set<string>();
  for (const subtask of raw) {
    if (seenIds.has(subtask.id)) {
      return "duplicate subtask id";
    }
    seenIds.add(subtask.id);
  }

  const result: ValidatedSubtask[] = [];
  const byKey = new Map<string, ValidatedSubtask>();
  const rename = new Map<string, string>();
  for (const subtask of raw) {
    const instanceId = resolveInstanceId(subtask.agent_instance_id, members);
    if (instanceId === null) {
      return `subtask "${subtask.id}" has an unknown agent instance`;
    }
    const key = `${instanceId}\u0000${normalizeSubtaskTitle(subtask.title)}`;
    const existing = byKey.get(key);
    if (existing !== undefined) {
      rename.set(subtask.id, existing.id);
      for (const dependency of subtask.depends_on) {
        if (!existing.depends_on.includes(dependency)) {
          existing.depends_on.push(dependency);
        }
      }
      continue;
    }
    const canonical: ValidatedSubtask = {
      id: subtask.id,
      title: subtask.title,
      agent_instance_id: instanceId,
      depends_on: [...subtask.depends_on],
      optional: subtask.optional,
      brief: cleanBrief(subtask.brief, goal, subtask.title, memoryLinesList),
    };
    byKey.set(key, canonical);
    result.push(canonical);
  }

  const finalIds = new Set(result.map((subtask) => subtask.id));
  for (const subtask of result) {
    subtask.depends_on = [
      ...new Set(
        subtask.depends_on
          .map((dependency) => rename.get(dependency) ?? dependency)
          .filter((dependency) => dependency !== subtask.id),
      ),
    ];
    if (subtask.depends_on.some((dependency) => !finalIds.has(dependency))) {
      return `subtask "${subtask.id}" has a missing dependency`;
    }
  }

  if (subtaskWaves(result) === null) {
    return "subtask dependency cycle";
  }
  return result;
}

type ValidatedPlan = {
  members: ResolvedTeamMember[];
  subtasks: ValidatedSubtask[];
  goalSummary: string;
};

function validatePlan(
  candidate: unknown,
  enabled: ReadonlySet<TeamTool>,
  wants: WantsFile,
  marketplaceAgents: readonly MarketplacePlanAgent[] = [],
  goal = "",
  memoryBlock?: string,
): ValidatedPlan | string {
  const memoryLinesList = memoryFragments(memoryBlock);
  const parsed = teamPlanSchema.safeParse(candidate);
  if (!parsed.success) {
    return "invalid plan shape";
  }
  const rawAgents = parsed.data.agents;
  if (rawAgents.length > 6) {
    return "too many agents";
  }
  const reviewerPositions = rawAgents
    .map((member, index) => (member.template === "reviewer" ? index : -1))
    .filter((index) => index >= 0);
  if (reviewerPositions.length !== 1) {
    return "reviewer must appear exactly once";
  }
  if (reviewerPositions[0] !== rawAgents.length - 1) {
    return "reviewer must be last";
  }

  const marketplaceByKey = new Map(
    marketplaceAgents.map((agent): [string, MarketplacePlanAgent] => [agent.key, agent]),
  );
  const marketplaceCount = rawAgents.filter((agent) =>
    marketplaceByKey.has(agent.template),
  ).length;
  if (marketplaceCount > MAX_MARKETPLACE_MEMBERS) {
    return "too many marketplace agents";
  }
  const hasWorker = rawAgents.some((agent) => agent.template !== "reviewer");
  if (!hasWorker) {
    return "at least one non-Reviewer worker is required";
  }

  const members: ResolvedTeamMember[] = [];
  for (const [index, agent] of rawAgents.entries()) {
    const resolved = resolveMember(
      agent.template,
      index + 1,
      agent.focus ?? null,
      enabled,
      wants,
      agent.id,
      marketplaceByKey.get(agent.template),
    );
    if (typeof resolved === "string") {
      return resolved;
    }
    members.push(resolved);
  }

  const fileOwners = keepSingleFileProducer(members);
  const subtasks = validateSubtasks(
    parsed.data.subtasks,
    fileOwners,
    goal,
    memoryLinesList,
  );
  if (typeof subtasks === "string") {
    return subtasks;
  }
  const fallbackSummary = buildGoalSummary(goal);
  const summary = parsed.data.goal_summary ?? fallbackSummary;
  return {
    members: fileOwners,
    subtasks,
    goalSummary: containsMemory(summary, memoryLinesList)
      ? fallbackSummary
      : summary,
  };
}

function fallbackMembers(
  enabled: ReadonlySet<TeamTool>,
  wants: WantsFile,
): ResolvedTeamMember[] {
  return keepSingleFileProducer(
    FALLBACK_TEMPLATE_KEYS.map((key, index) => {
      const resolved = resolveMember(key, index + 1, null, enabled, wants);
      if (typeof resolved === "string") {
        throw new Error(`Fallback template is missing: ${key}`);
      }
      return resolved;
    }),
  );
}

// A PDF and a workbook require two different built-in capabilities. Retain
// the independent research/analysis work, then use one owner per format.
function withDocumentOwners(plan: TeamPlanResult, goal: string, enabled: ReadonlySet<TeamTool>): TeamPlanResult {
  if (!/\bpdfs?\b/i.test(goal)) return plan;
  const wants = wantsFile(goal);
  if (!wants.pdf || !wants.xlsx || !enabled.has(PDF_TOOL_NAME) || !enabled.has(XLSX_TOOL_NAME)) return plan;
  const reviewer = plan.members.find((m) => m.template === "reviewer");
  if (!reviewer) return plan;
  const members = plan.members.filter((m) =>
    !["writer", "data_analyst", "reviewer"].includes(m.template),
  ).slice(0, 3).map((m, index) => ({
    ...m, position: index + 1, tools: m.tools.filter((tool) => !isFileTool(tool)),
  }));
  const selected = new Set(members.map((m) => m.id));
  const prior = plan.subtasks.filter((s) => selected.has(s.agent_instance_id));
  const ids = new Set(prior.map((s) => s.id));
  const subtasks: ValidatedSubtask[] = prior.map((s) => ({
    ...s, depends_on: s.depends_on.filter((id) => ids.has(id)),
  }));
  const unique = (base: string) => {
    let id = base;
    while (ids.has(id) || plan.members.some((member) => member.id === id)) id += "_1";
    ids.add(id);
    return id;
  };
  for (const member of members) {
    if (!subtasks.some((s) => s.agent_instance_id === member.id)) {
      subtasks.push({ id: unique("prepare"), title: member.focus || member.name,
        agent_instance_id: member.id, depends_on: [], optional: false });
    }
  }
  if (subtasks.length > MAX_SUBTASKS - 2) {
    // A capped plan can have several tasks per worker. Consolidate by owner.
    subtasks.splice(0, subtasks.length, ...members.map((m) => ({
      id: unique("prepare"), agent_instance_id: m.id, title: m.focus || m.name,
      optional: false, depends_on: [],
    })));
  }
  for (const [key, title] of [
    ["data_analyst", "Create and save the requested XLSX workbook with create_xlsx. Provide the exact figures for the report."],
    ["writer", "Create and save the requested PDF with create_pdf using the same figures. Return the requested complete chat answer."],
  ] as const) {
    const member = resolveMember(key, members.length + 1, title, enabled, wants, unique(key));
    if (typeof member === "string") throw new Error(member);
    member.requiredDocumentTool = key === "writer" ? PDF_TOOL_NAME : XLSX_TOOL_NAME;
    members.push(member);
    subtasks.push({ id: unique("deliver"), agent_instance_id: member.id, title, optional: false,
      depends_on: subtasks.map((s) => s.id), brief: buildDeterministicBrief(goal, title) });
  }
  members.push({ ...reviewer, position: members.length + 1 });
  return { ...plan, members, subtasks };
}

export async function resolveTeamPlan(input: {
  goal: string;
  /** Files an earlier message asked for and did not get. */
  pendingFiles?: RequestedFiles;
  enabledTools: readonly string[];
  webSearchEnabled?: boolean;
  memoryBlock?: string;
  planner: TeamPlanner;
  marketplaceAgents?: readonly MarketplacePlanAgent[];
  usageSink?: (usage: Usage | null) => void;
}): Promise<TeamPlanResult> {
  const enabled = enabledTeamTools(input.enabledTools);
  const wants = requestedFiles(input.goal, input.pendingFiles);
  if (!wants.md) enabled.delete(MD_TOOL_NAME as TeamTool);
  const webSearchEnabled =
    input.webSearchEnabled ?? input.enabledTools.includes(UI_TOOL_WEB_SEARCH);
  for (const attempt of [1, 2] as const) {
    let candidate: unknown;
    try {
      candidate = await input.planner({
        goal: input.goal,
        enabledTools: [...input.enabledTools],
        webSearchEnabled,
        attempt,
        ...(input.memoryBlock === undefined
          ? {}
          : { memoryBlock: input.memoryBlock }),
        ...(input.marketplaceAgents === undefined
          ? {}
          : { marketplaceAgents: input.marketplaceAgents }),
        ...(input.usageSink === undefined
          ? {}
          : { usageSink: input.usageSink }),
      });
    } catch {
      continue;
    }
    const result = validatePlan(
      candidate,
      enabled,
      wants,
      input.marketplaceAgents,
      input.goal,
      input.memoryBlock,
    );
    if (typeof result !== "string") {
      return withDocumentOwners({
        source: "planned",
        attempts: attempt,
        members: result.members,
        subtasks: result.subtasks,
        goalSummary: result.goalSummary,
        brief: buildDeterministicBrief(input.goal, undefined, input.pendingFiles),
      }, input.goal, enabled);
    }
  }
  const members = fallbackMembers(enabled, wants);
  return withDocumentOwners({
    source: "fallback",
    attempts: 2,
    members,
    subtasks: [],
    goalSummary: buildGoalSummary(input.goal),
    brief: buildDeterministicBrief(input.goal, undefined, input.pendingFiles),
  }, input.goal, enabled);
}
