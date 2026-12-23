import type { SupabaseClient } from "../db/client.js";
import {
  MEMORY_CATEGORIES,
  isAppliesWhen,
  type AppliesWhen,
  type MemoryCategory,
  type MemoryRepository,
} from "./repository.js";
import { allowedAppliesWhen, detectTaskKind } from "./taskKind.js";

export const MAX_ALWAYS_ON_MEMORIES = 8;
export const MAX_ALWAYS_ON_CHARS = 1200;
export const MAX_RETRIEVED_MEMORIES = 5;
export const MAX_RETRIEVED_CHARS = 1200;
export const MAX_COMBINED_MEMORIES = 10;
export const MAX_COMBINED_CHARS = 2000;

const MAX_RETRIEVAL_CANDIDATES = 30;
const MAX_QUERY_TERMS = 12;

const ALWAYS_ON_CATEGORIES: readonly MemoryCategory[] = [
  "preference",
  "instruction",
];

const MEMORIES_TABLE = "user_memories";
const RETRIEVAL_COLUMNS =
  "id, user_id, category, applies_when, content, status, updated_at";

const STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "into",
  "about",
  "please",
  "make",
  "create",
  "ke",
  "ki",
  "ka",
  "ko",
  "se",
  "mein",
  "main",
  "aur",
  "hai",
  "hain",
  "karo",
  "kar",
  "kro",
  "karke",
  "mere",
  "meri",
  "liye",
  "ek",
  "yeh",
  "wo",
  "banao",
  "bana",
  "likho",
  "karna",
]);

const SUFFIXES = ["ing", "es", "ed", "s"] as const;

function words(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function sanitizeTerm(term: string): string {
  return term.replace(/[^\p{L}\p{N}]/gu, "");
}

function stripSuffix(word: string): string {
  for (const suffix of SUFFIXES) {
    if (word.endsWith(suffix) && word.length - suffix.length >= 4) {
      return word.slice(0, -suffix.length);
    }
  }
  return word;
}

function goalTerms(goal: string): string[] {
  const terms: string[] = [];
  const seen = new Set<string>();
  for (const raw of words(goal)) {
    if (raw.length < 3 || STOPWORDS.has(raw)) {
      continue;
    }
    const term = sanitizeTerm(stripSuffix(raw));
    if (term.length === 0 || seen.has(term)) {
      continue;
    }
    seen.add(term);
    terms.push(term);
    if (terms.length >= MAX_QUERY_TERMS) {
      break;
    }
  }
  return terms;
}

function toTsQuery(terms: readonly string[]): string {
  return terms.map((term) => `${term}:*`).join(" | ");
}

export function buildTsQuery(goal: string): string {
  return toTsQuery(goalTerms(goal));
}

function scoreMemory(terms: readonly string[], content: string): number {
  const memoryWords = words(content);
  let score = 0;
  for (const term of terms) {
    if (memoryWords.some((word) => word.startsWith(term))) {
      score += 1;
    }
  }
  return score;
}

export type MemoryGroup = "alwaysOn" | "matched";

export type RetrievedMemory = {
  id: string;
  user_id: string;
  category: MemoryCategory;
  applies_when: AppliesWhen;
  content: string;
  status: "active";
  updated_at: string;
  group: MemoryGroup;
};

type MemoryRow = Omit<RetrievedMemory, "group">;

export type MemoryRetrievalDeps = {
  memory: Pick<MemoryRepository, "getSettings">;
  client: SupabaseClient;
};

let configuredDeps: MemoryRetrievalDeps | undefined;

export function configureMemoryRetrieval(deps: MemoryRetrievalDeps): void {
  configuredDeps = deps;
}

function isMemoryCategory(value: string): value is MemoryCategory {
  return (MEMORY_CATEGORIES as readonly string[]).includes(value);
}

function normalizedAppliesWhen(value: unknown): AppliesWhen | null {
  if (value === undefined || value === null) {
    return "always";
  }
  return isAppliesWhen(value) ? value : null;
}

function usableRows(
  data: unknown,
  userId: string,
  categories: readonly MemoryCategory[],
  allowed: readonly AppliesWhen[],
): MemoryRow[] {
  if (!Array.isArray(data)) {
    return [];
  }
  const seen = new Set<string>();
  const rows: MemoryRow[] = [];
  for (const candidate of data) {
    if (typeof candidate !== "object" || candidate === null) {
      continue;
    }
    const memory = candidate as MemoryRow;
    const appliesWhen = normalizedAppliesWhen(memory.applies_when);
    if (
      typeof memory.id !== "string" ||
      typeof memory.content !== "string" ||
      typeof memory.updated_at !== "string" ||
      memory.user_id !== userId ||
      memory.status !== "active" ||
      !isMemoryCategory(memory.category) ||
      !categories.includes(memory.category) ||
      appliesWhen === null ||
      !allowed.includes(appliesWhen) ||
      seen.has(memory.id)
    ) {
      continue;
    }
    seen.add(memory.id);
    rows.push({ ...memory, applies_when: appliesWhen });
  }
  return rows;
}

function selectWithinLimits(
  rows: readonly MemoryRow[],
  maxCount: number,
  maxChars: number,
): MemoryRow[] {
  const selected: MemoryRow[] = [];
  let totalChars = 0;
  for (const memory of rows) {
    if (selected.length >= maxCount) {
      break;
    }
    if (totalChars + memory.content.length > maxChars) {
      continue;
    }
    selected.push(memory);
    totalChars += memory.content.length;
  }
  return selected;
}

async function retrieveAlwaysOn(
  userId: string,
  categories: readonly MemoryCategory[],
  allowed: readonly AppliesWhen[],
  deps: MemoryRetrievalDeps,
): Promise<RetrievedMemory[]> {
  const styleCategories = ALWAYS_ON_CATEGORIES.filter((category) =>
    categories.includes(category),
  );
  if (styleCategories.length === 0) {
    return [];
  }
  const { data, error } = await deps.client
    .from(MEMORIES_TABLE)
    .select(RETRIEVAL_COLUMNS)
    .eq("user_id", userId)
    .eq("status", "active")
    .in("category", styleCategories)
    .in("applies_when", [...allowed])
    .order("updated_at", { ascending: false })
    .limit(MAX_RETRIEVAL_CANDIDATES);
  if (error !== null) {
    return [];
  }
  const candidates = usableRows(
    data,
    userId,
    styleCategories,
    allowed,
  ).sort((left, right) =>
    right.updated_at.localeCompare(left.updated_at),
  );
  return selectWithinLimits(
    candidates,
    MAX_ALWAYS_ON_MEMORIES,
    MAX_ALWAYS_ON_CHARS,
  ).map((memory) => ({ ...memory, group: "alwaysOn" }));
}

async function retrieveMatched(
  userId: string,
  goal: string,
  categories: readonly MemoryCategory[],
  allowed: readonly AppliesWhen[],
  excludedIds: ReadonlySet<string>,
  deps: MemoryRetrievalDeps,
): Promise<RetrievedMemory[]> {
  const terms = goalTerms(goal);
  if (terms.length === 0) {
    return [];
  }
  const { data, error } = await deps.client
    .from(MEMORIES_TABLE)
    .select(RETRIEVAL_COLUMNS)
    .eq("user_id", userId)
    .eq("status", "active")
    .in("category", categories)
    .in("applies_when", [...allowed])
    .textSearch("search", toTsQuery(terms), { config: "simple" })
    .order("updated_at", { ascending: false })
    .limit(MAX_RETRIEVAL_CANDIDATES);
  if (error !== null) {
    return [];
  }
  const ranked = usableRows(data, userId, categories, allowed)
    .filter((memory) => !excludedIds.has(memory.id))
    .map((memory) => ({
      memory,
      score: scoreMemory(terms, memory.content),
    }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) =>
      right.score === left.score
        ? right.memory.updated_at.localeCompare(left.memory.updated_at)
        : right.score - left.score,
    );
  return selectWithinLimits(
    ranked.map((entry) => entry.memory),
    MAX_RETRIEVED_MEMORIES,
    MAX_RETRIEVED_CHARS,
  ).map((memory) => ({ ...memory, group: "matched" }));
}

function applyCombinedLimits(
  alwaysOn: readonly RetrievedMemory[],
  matched: readonly RetrievedMemory[],
): RetrievedMemory[] {
  const style = [...alwaysOn];
  const hits = [...matched];
  let totalChars = [...style, ...hits].reduce(
    (sum, memory) => sum + memory.content.length,
    0,
  );
  while (
    style.length + hits.length > MAX_COMBINED_MEMORIES ||
    totalChars > MAX_COMBINED_CHARS
  ) {
    if (hits.length > 0) {
      const dropped = hits.pop();
      if (dropped !== undefined) {
        totalChars -= dropped.content.length;
      }
      continue;
    }
    if (style.length > 0) {
      const dropped = style.pop();
      if (dropped !== undefined) {
        totalChars -= dropped.content.length;
      }
      continue;
    }
    break;
  }
  return [...style, ...hits];
}

/**
 * Returns active memories in two groups: always-on style/rule memories and
 * goal-matched keyword hits. Returns [] when memory is disabled, no category
 * is allowed, or retrieval fails. Every query is scoped to the requesting user.
 */
export async function retrieveMemories(
  userId: string,
  goal: string,
  deps: MemoryRetrievalDeps | undefined = configuredDeps,
): Promise<RetrievedMemory[]> {
  if (deps === undefined) {
    return [];
  }
  try {
    const settings = await deps.memory.getSettings(userId);
    if (!settings.enabled) {
      return [];
    }
    const categories = settings.allowed_categories.filter(isMemoryCategory);
    if (categories.length === 0) {
      return [];
    }
    const allowed = allowedAppliesWhen(detectTaskKind(goal));
    const alwaysOn = await retrieveAlwaysOn(userId, categories, allowed, deps);
    const matched = await retrieveMatched(
      userId,
      goal,
      categories,
      allowed,
      new Set(alwaysOn.map((memory) => memory.id)),
      deps,
    );
    return applyCombinedLimits(alwaysOn, matched);
  } catch {
    return [];
  }
}
