import type { AppliesWhen, MemoryCategory } from "./repository.js";
import { detectTaskKind } from "./taskKind.js";

export type Suggestion = {
  content: string;
  category: MemoryCategory;
  applies_when: AppliesWhen;
};

const MAX_SUGGESTIONS = 3;
const MIN_CLAUSE_CHARS = 12;
const MAX_CONTENT_CHARS = 500;

const CLAUSE_SEPARATOR = /[.!?;\n\r\u06D4]+/u;

const TRIGGERS = [
  "always",
  "never",
  "from now on",
  "going forward",
  "every time",
  "remember",
  "keep in mind",
  "hamesha",
  "har baar",
  "yaad rakho",
  "yaad rakhna",
  "ab se",
  "aaindah",
  "kabhi nahi",
  "ہمیشہ",
  "یاد رکھو",
  "ہر بار",
] as const;

const PREFERENCE_TERMS = [
  "english",
  "urdu",
  "roman urdu",
  "excel",
  "xlsx",
  "pdf",
  "format",
  "style",
  "tone",
  "professional",
  "short",
  "detailed",
] as const;

function escapePattern(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function wholePhrasePattern(phrase: string): RegExp {
  const body = phrase
    .split(/\s+/u)
    .map(escapePattern)
    .join("\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}_])${body}(?![\\p{L}\\p{N}_])`, "iu");
}

const TRIGGER_PATTERNS = TRIGGERS.map(wholePhrasePattern);
const PREFERENCE_PATTERNS = PREFERENCE_TERMS.map(wholePhrasePattern);

export function normalizeSuggestionText(text: string): string {
  return text.toLowerCase().replace(/\s+/gu, " ").trim();
}

function cleanClause(clause: string): string | null {
  const content = clause.trim().replace(/\s+/gu, " ").slice(0, MAX_CONTENT_CHARS);
  return content.length >= MIN_CLAUSE_CHARS ? content : null;
}

function isPreference(content: string): boolean {
  return PREFERENCE_PATTERNS.some((pattern) => pattern.test(content));
}

function appliesWhenForClause(content: string): AppliesWhen {
  const signals = detectTaskKind(content);
  if (signals.email) {
    return "email";
  }
  if (signals.document) {
    return "documents";
  }
  return "always";
}

/** Pure, offline extraction of reviewable memory suggestions from a goal. */
export function extractSuggestions(goal: string): Suggestion[] {
  const suggestions: Suggestion[] = [];
  const seen = new Set<string>();
  for (const clause of goal.split(CLAUSE_SEPARATOR)) {
    const content = cleanClause(clause);
    if (content === null) {
      continue;
    }
    const normalized = normalizeSuggestionText(content);
    if (seen.has(normalized) || !TRIGGER_PATTERNS.some((pattern) => pattern.test(content))) {
      continue;
    }
    seen.add(normalized);
    suggestions.push({
      content,
      category: isPreference(content) ? "preference" : "instruction",
      applies_when: appliesWhenForClause(content),
    });
    if (suggestions.length >= MAX_SUGGESTIONS) {
      break;
    }
  }
  return suggestions;
}
