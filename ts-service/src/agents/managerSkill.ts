import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

/**
 * Loader for `skills/manager/SKILL.md` (plan A4.1).
 *
 * The file holds the Manager's standard 11-section instructions plus one-line
 * runtime blocks (`<!-- block:NAME -->` ... `<!-- /block -->`). The code picks
 * the blocks that match the run (tools on/off, final team step, dates); the
 * blocks themselves are never sent to the model unless picked.
 */

const MANAGER_SKILL_FILE = new URL(
  "../../skills/manager/SKILL.md",
  import.meta.url,
);

export const MANAGER_BLOCK_NAMES = [
  "dates",
  "team_final",
  "final_deliverable",
  "web_search_on",
  "web_search_off",
  "files_on",
  "files_off",
  "email_on",
  "email_off",
] as const;

export type ManagerBlockName = (typeof MANAGER_BLOCK_NAMES)[number];

export type ManagerSkill = {
  /** Sections 1 to 11, front matter and runtime blocks removed. */
  body: string;
  blocks: Readonly<Record<ManagerBlockName, string>>;
};

const BLOCK_PATTERN =
  /<!--\s*block:([a-z_]+)\s*-->\r?\n([\s\S]*?)\r?\n<!--\s*\/block\s*-->/g;
const COMMENT_PATTERN = /<!--[\s\S]*?-->/g;

export function managerSkillPath(): string {
  return fileURLToPath(MANAGER_SKILL_FILE);
}

/** Parses the raw SKILL.md text; throws a clear error when a block is missing. */
export function parseManagerSkill(raw: string): ManagerSkill {
  const withoutFrontMatter = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
  const found = new Map<string, string>();
  for (const match of withoutFrontMatter.matchAll(BLOCK_PATTERN)) {
    const name = match[1] ?? "";
    const text = (match[2] ?? "").trim().replace(/\s*\r?\n\s*/g, " ");
    found.set(name, text);
  }
  const missing = MANAGER_BLOCK_NAMES.filter(
    (name) => (found.get(name) ?? "").length === 0,
  );
  if (missing.length > 0) {
    throw new Error(
      `Manager SKILL.md at ${managerSkillPath()} is missing runtime block(s): ${missing.join(", ")}.`,
    );
  }
  const body = withoutFrontMatter
    .replace(BLOCK_PATTERN, "")
    .replace(COMMENT_PATTERN, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (body.length === 0) {
    throw new Error(`Manager SKILL.md at ${managerSkillPath()} has no instructions.`);
  }
  const blocks = Object.fromEntries(
    MANAGER_BLOCK_NAMES.map((name) => [name, found.get(name) ?? ""]),
  ) as Record<ManagerBlockName, string>;
  return { body, blocks };
}

let cached: ManagerSkill | undefined;

/** Reads and caches the Manager skill. A read failure is a clear error. */
export async function loadManagerSkill(
  reader: (path: string) => Promise<string> = (path) => readFile(path, "utf8"),
): Promise<ManagerSkill> {
  if (cached !== undefined) {
    return cached;
  }
  let raw: string;
  try {
    raw = await reader(managerSkillPath());
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Unable to load the Manager skill at ${managerSkillPath()}: ${detail}.`,
    );
  }
  cached = parseManagerSkill(raw);
  return cached;
}

/** Fills `{{name}}` placeholders in a block. */
export function fillBlock(
  text: string,
  values: Readonly<Record<string, string>>,
): string {
  return text.replace(/\{\{([a-z_]+)\}\}/g, (match, key: string) =>
    values[key] ?? match,
  );
}
