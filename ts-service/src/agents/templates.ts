import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  ensureSharedLanguageRule,
  withAnswerStyleRule,
  withSharedLanguageRule,
} from "./instructions.js";

export const MARKETPLACE_TOOL_NAMES = [
  "web_search",
  "create_pdf",
  "create_xlsx",
] as const;

export const TEAM_TOOL_NAMES = [
  "web_search",
  "create_pdf",
  "create_xlsx",
  "create_md",
] as const;

export const teamToolSchema = z.enum(TEAM_TOOL_NAMES);
export type TeamTool = z.infer<typeof teamToolSchema>;
export type MarketplaceTool = (typeof MARKETPLACE_TOOL_NAMES)[number];

/** Max calls per tool in one agent step (plan A5.2); a tool with no entry has no extra cap. */
export const toolLimitsSchema = z
  .object({
    web_search: z.number().int().min(1).max(20).optional(),
    create_pdf: z.number().int().min(1).max(5).optional(),
    create_xlsx: z.number().int().min(1).max(5).optional(),
    create_md: z.number().int().min(1).max(5).optional(),
  })
  .strict();

export type ToolLimits = z.infer<typeof toolLimitsSchema>;

export const agentTemplateSchema = z
  .object({
    key: z.string().regex(/^[a-z][a-z0-9_]*$/),
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().min(1).max(300),
    responsibilities: z.array(z.string().trim().min(1)).min(2).max(4),
    allowed_tools: z.array(teamToolSchema),
    tool_limits: toolLimitsSchema,
    skill_path: z.string().trim().min(1),
  })
  .strict()
  .refine(
    (template) =>
      Object.keys(template.tool_limits).every((tool) =>
        template.allowed_tools.includes(tool as TeamTool),
      ),
    { message: "tool_limits may only name tools in allowed_tools" },
  )
  .refine(
    (template) =>
      template.allowed_tools.every(
        (tool) => template.tool_limits[tool] !== undefined,
      ),
    { message: "every allowed tool needs a tool_limits entry" },
  );

export type AgentTemplate = z.infer<typeof agentTemplateSchema>;

const registryInput: unknown[] = [
  {
    key: "researcher",
    name: "Researcher",
    description: "Finds current facts and returns a short sourced summary.",
    responsibilities: [
      "Find current facts from reliable sources",
      "Summarise findings with source links",
      "Flag gaps or conflicting information",
    ],
    allowed_tools: ["web_search"],
    tool_limits: { web_search: 3 },
    skill_path: "researcher",
  },
  {
    key: "market_research_analyst",
    name: "Market Research Analyst",
    description: "Sizes and segments a market using current public sources.",
    responsibilities: [
      "Size and segment the target market",
      "Collect current public market figures",
      "Summarise assumptions behind estimates",
    ],
    allowed_tools: ["web_search"],
    tool_limits: { web_search: 3 },
    skill_path: "market_research_analyst",
  },
  {
    key: "competitor_analyst",
    name: "Competitor Analyst",
    description: "Compares named competitors on the dimensions that matter.",
    responsibilities: [
      "Identify the relevant named competitors",
      "Compare products, pricing and positioning",
      "Summarise the differences that matter",
    ],
    allowed_tools: ["web_search"],
    tool_limits: { web_search: 6 },
    skill_path: "competitor_analyst",
  },
  {
    key: "business_strategist",
    name: "Business Strategist",
    description: "Turns research into practical options and recommendations.",
    responsibilities: [
      "Turn research into practical options",
      "Weigh trade-offs and risks",
      "Recommend a clear course of action",
    ],
    allowed_tools: ["web_search"],
    tool_limits: { web_search: 1 },
    skill_path: "business_strategist",
  },
  {
    key: "data_analyst",
    name: "Data Analyst",
    description: "Checks numbers and produces a compact spreadsheet when needed.",
    responsibilities: [
      "Check figures and calculations",
      "Build compact supporting tables",
      "Explain the method and caveats",
    ],
    allowed_tools: ["web_search", "create_xlsx", "create_md"],
    tool_limits: { web_search: 2, create_xlsx: 1, create_md: 1 },
    skill_path: "data_analyst",
  },
  {
    key: "writer",
    name: "Writer",
    description: "Drafts clear report text and can produce a PDF document.",
    responsibilities: [
      "Draft clear report sections",
      "Use the team's findings accurately",
      "Produce a PDF when requested",
    ],
    // Plan A1: the writer adds no new facts, so it has no web_search.
    allowed_tools: ["create_pdf", "create_md"],
    tool_limits: { create_pdf: 1, create_md: 1 },
    skill_path: "writer",
  },
  {
    key: "reviewer",
    name: "Reviewer",
    description: "Checks the team output against the original goal.",
    responsibilities: [
      "Check the result against the original goal",
      "Identify unsupported claims or gaps",
      "State whether the answer is ready",
    ],
    allowed_tools: [],
    tool_limits: {},
    skill_path: "reviewer",
  },
  {
    key: "summarizer",
    name: "Summarizer",
    description: "Compresses long material into the few points that matter.",
    responsibilities: [
      "Extract the few points that matter",
      "Compress long material without losing meaning",
      "Keep the original context clear",
    ],
    // Plan A1: the summarizer only compresses supplied material: no tools.
    allowed_tools: [],
    tool_limits: {},
    skill_path: "summarizer",
  },
  {
    key: "fact_checker",
    name: "Fact Checker",
    description: "Verifies concrete claims and source URLs.",
    responsibilities: [
      "Verify concrete claims",
      "Check that source URLs support the claims",
      "Report anything that cannot be confirmed",
    ],
    allowed_tools: ["web_search"],
    tool_limits: { web_search: 8 },
    skill_path: "fact_checker",
  },
];

export const agentTemplates: readonly AgentTemplate[] = z
  .array(agentTemplateSchema)
  .parse(registryInput);

const templatesByKey = new Map(
  agentTemplates.map((template) => [template.key, template]),
);

export function getAgentTemplate(key: string): AgentTemplate | undefined {
  return templatesByKey.get(key);
}

export function isKnownTemplateKey(key: string): boolean {
  return templatesByKey.has(key);
}

export function publicTemplate(template: AgentTemplate): {
  key: string;
  name: string;
  description: string;
  responsibilities: string[];
  allowed_tools: TeamTool[];
} {
  return {
    key: template.key,
    name: template.name,
    description: template.description,
    responsibilities: [...template.responsibilities],
    allowed_tools: [...template.allowed_tools],
  };
}

const instructionCache = new Map<string, string>();

/** Members whose text reaches the user and so follow the shared answer style. */
export const ANSWER_STYLE_TEMPLATE_KEYS: ReadonlySet<string> = new Set([
  "writer",
  "summarizer",
  "business_strategist",
]);

function skillFileUrl(template: AgentTemplate): URL {
  return new URL(`../../skills/${template.skill_path}/SKILL.md`, import.meta.url);
}

export async function loadTemplateInstructions(
  template: AgentTemplate,
): Promise<string> {
  const cached = instructionCache.get(template.key);
  if (cached !== undefined) {
    return cached;
  }
  await ensureSharedLanguageRule();
  const path = fileURLToPath(skillFileUrl(template));
  const raw = await readFile(path, "utf8");
  const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").trim();
  const skillInstructions = body.length > 0 ? body : raw.trim();
  const instructions = withSharedLanguageRule(
    ANSWER_STYLE_TEMPLATE_KEYS.has(template.key)
      ? withAnswerStyleRule(skillInstructions)
      : skillInstructions,
  );
  instructionCache.set(template.key, instructions);
  return instructions;
}
