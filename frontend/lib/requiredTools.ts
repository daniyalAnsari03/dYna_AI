import type { ToolName } from "@/components/chat/constants";

const TOOL_PATTERNS: Record<ToolName, string[]> = {
  "Web search": [
    "search",
    "research",
    "researching",
    "price",
    "pricing",
    "compare",
    "find",
    "latest",
    "confirm",
    "look up",
    "dekho",
    "talash",
    "internet",
  ],
  Files: [
    "pdf",
    "excel",
    "xlsx",
    ".md",
    "spreadsheet",
    "report",
    "file",
    "document",
    "csv",
    "report banao",
    "file banao",
    "document banao",
  ],
  Code: [
    "code",
    "script",
    "program",
    "programming",
    "calculate",
    "chart",
    "coding",
  ],
  Email: [
    "email",
    "mail",
    "e-mail",
    "send to",
    "mail karo",
    "email karo",
    "send email",
  ],
};

function containsAny(text: string, patterns: string[]) {
  return patterns.some((pattern) => text.includes(pattern));
}

// docs/fix.txt Fix 3: a negation word cancels file/pdf/excel/report keywords in
// the same clause ("file nhi banana", "no report", "without a pdf"), and
// "only email" / "sirf email" means no files. Matches the backend rule in
// app/agents/subtasks.py.
const FILE_WORD_RE = /\b(?:files?|pdf|excel|xlsx|spreadsheet|reports?|docx?|documents?|csv)\b/;
const NEGATION_WORD_RE = /\b(?:no|not|dont|don't|bina|binaa|nhi|nahi|nahin|mat)\b/;
const WITHOUT_FILE_RE =
  /\bwithout\s+(?:a|an|any|the)?\s*(?:files?|pdf|excel|xlsx|spreadsheet|reports?|docx?|documents?|csv)\b/;
const CLAUSE_BOUNDARY_RE = /[.!?;,\n]+|\b(?:but|lekin|however|magar)\b/;
const ONLY_EMAIL_RE = /\b(?:only|sirf|just)\s+(?:an?\s+)?e-?mail\b/;

function noFilesRequested(text: string): boolean {
  let sawFileWord = false;
  for (const clause of text.split(CLAUSE_BOUNDARY_RE)) {
    if (!FILE_WORD_RE.test(clause)) continue;
    sawFileWord = true;
    const negated =
      NEGATION_WORD_RE.test(clause) || WITHOUT_FILE_RE.test(clause);
    if (!negated) return false;
  }
  if (ONLY_EMAIL_RE.test(text)) return true;
  return sawFileWord;
}

const OWN_WORDS_RE = /\b(?:my|our|mer[aei]|hamar[aei]|apn[aei])\b/;
const CHANGE_RE = /\b(?:set|change|update|raise|lower|increase|decrease|badal|barha|ghata|k(?:a|e)?r\s?d(?:o|e|en|ein|ena|ijiye))\b/;
const OUTSIDE_RE = /\b(?:web|internet|online|google|market|search|research\w*|look up)\b/;

/**
 * "Blue Mug ki price 1800 kar do" is work in the user's own shop or database:
 * the word "price" does not mean a web search there.
 */
function isOwnData(text: string, connectors: readonly string[]): boolean {
  if (connectors.length === 0 || OUTSIDE_RE.test(text)) return false;
  return (
    OWN_WORDS_RE.test(text) ||
    CHANGE_RE.test(text) ||
    connectors.some((name) => name.trim().length >= 3 && text.includes(name.trim().toLowerCase()))
  );
}

/** `connectors`: names of the connectors that are on for this question. */
export function getRequiredTools(goal: string, connectors: readonly string[] = []): ToolName[] {
  const text = goal.toLowerCase();
  const required: ToolName[] = [];

  if (containsAny(text, TOOL_PATTERNS["Web search"]) && !isOwnData(text, connectors)) {
    required.push("Web search");
  }
  if (containsAny(text, TOOL_PATTERNS.Files) && !noFilesRequested(text)) {
    required.push("Files");
  }
  if (containsAny(text, TOOL_PATTERNS.Code)) {
    required.push("Code");
  }
  // Match ts-service taskKind: form labels alone do not require sending email.
  const emailContext = text.replace(
    /\bform\s*\(\s*(?:name|e-?mail)(?:\s*,\s*(?:name|e-?mail))+\s*\)/gu,
    "form",
  );
  if (containsAny(emailContext, TOOL_PATTERNS.Email)) {
    required.push("Email");
  }

  return required;
}
