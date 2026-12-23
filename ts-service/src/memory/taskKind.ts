import type { AppliesWhen } from "./repository.js";

export const DOCUMENT_KEYWORDS = [
  "report",
  "reports",
  "document",
  "documents",
  "documentation",
  "doc",
  "docs",
  "essay",
  "essays",
  "pdf",
  "pdfs",
  "excel",
  "xlsx",
  "xls",
  "spreadsheet",
  "proposal",
  "proposals",
  "dastaveez",
  "dastavez",
  "riport",
  "riports",
  "report banao",
  "riport banao",
  "report bana do",
  "riport bana do",
  "document banao",
  "doc banao",
  "pdf banao",
  "excel banao",
  "xlsx banao",
  "essay banao",
  "proposal banao",
  "report chahiye",
  "riport chahiye",
  "document chahiye",
  "pdf chahiye",
  "excel chahiye",
  "xlsx chahiye",
] as const;

export const EMAIL_KEYWORDS = [
  "email",
  "e-mail",
  "emails",
  "e-mails",
  "mail",
  "mails",
  "send email",
  "send an email",
  "write an email",
  "email draft",
  "reply email",
  "email bhejo",
  "email bhej do",
  "email bhejiye",
  "email likho",
  "email likh do",
  "email karo",
  "email kar do",
  "email kar",
  "mail karo",
  "mail bhejo",
  "mail bhej do",
] as const;

export const EMAIL_ADDRESS_RE =
  /[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+/;

const CHAT_ANSWER_KEYWORDS = [
  "chat mein",
  "chat me",
  "chat m",
  "chat main",
  "markdown",
  "reply mein",
  "reply me",
  "jawab mein",
] as const;

const RESEARCH_KEYWORDS = [
  "research",
  "research karo",
  "sources",
  "source",
  "links",
  "link",
  "competitors",
  "competitor",
  "latest",
  "recent",
  "current",
  "up to date",
  "statistics",
  "stats",
  "figures",
  "market data",
  "market trends",
  "verify",
  "citation",
  "citations",
] as const;

export type TaskKindSignals = { document: boolean; email: boolean };

export type WantsFile = { pdf: boolean; xlsx: boolean };

const PDF_FILE_KEYWORDS = [
  "pdf",
  "pdfs",
  "doc",
  "docs",
  "document",
  "documents",
  "documentation",
  "dastaveez",
  "dastavez",
  "پی ڈی ایف",
  "دستاویز",
] as const;

const XLSX_FILE_KEYWORDS = [
  "xlsx",
  "xls",
  "excel",
  "spreadsheet",
  "spreadsheets",
  "ایکسل",
] as const;

const REPORT_WORD_RE = /\b(?:report|reports|riport|riports)\b/iu;
const FILE_WORD_RE =
  /\b(?:file|files|download|downloadable|attach|attachment|attached)\b/iu;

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

const DOCUMENT_PATTERNS = DOCUMENT_KEYWORDS.map(wholePhrasePattern);
const EMAIL_PATTERNS = EMAIL_KEYWORDS.map(wholePhrasePattern);
const PDF_FILE_PATTERNS = PDF_FILE_KEYWORDS.map(wholePhrasePattern);
const XLSX_FILE_PATTERNS = XLSX_FILE_KEYWORDS.map(wholePhrasePattern);
const CHAT_ANSWER_PATTERNS = CHAT_ANSWER_KEYWORDS.map(wholePhrasePattern);
const RESEARCH_PATTERNS = RESEARCH_KEYWORDS.map(wholePhrasePattern);

export function normalizeGoal(goal: string): string {
  return goal.toLowerCase().replace(/\s+/gu, " ").trim();
}

export function detectTaskKind(goal: string): TaskKindSignals {
  const normalized = normalizeGoal(goal);
  // A form's field labels do not request an email. Keep all surrounding intent.
  const emailContext = normalized.replace(
    /\bform\s*\(\s*(?:name|e-?mail)(?:\s*,\s*(?:name|e-?mail))+\s*\)/gu,
    "form",
  );
  return {
    document: DOCUMENT_PATTERNS.some((pattern) => pattern.test(normalized)),
    email:
      EMAIL_PATTERNS.some((pattern) => pattern.test(emailContext)) ||
      EMAIL_ADDRESS_RE.test(normalized),
  };
}

const MD_NAMED_RE =
  /(?<![\p{L}\p{N}_])(?:[\p{L}\p{N}_-]*\.md|md[\s-]*(?:files?|formats?|version|documents?|docs?|bana\w*|mein|main|men|me|m|ma|chahiye))(?![\p{L}\p{N}_])|\b(?:files?|pdfs?|excel|xlsx)\b[^.!?\n]{0,24}\bmd\b/iu;
const MARKDOWN_FILE_RE =
  /\bmarkdown\b[^.!?\n]{0,40}\b(?:files?|documents?|docs?|download\w*|attach\w*|export\w*)\b|\b(?:files?|pdfs?|excel|xlsx|download|export|save)\b[^.!?\n]{0,40}\bmarkdown\b/iu;

/** The user asked for a Markdown file, not only for an answer in Markdown. */
export function wantsMarkdownFile(goal: string): boolean {
  const normalized = normalizeGoal(goal);
  return MD_NAMED_RE.test(normalized) || MARKDOWN_FILE_RE.test(normalized);
}

export function wantsFile(goal: string): WantsFile {
  const normalized = normalizeGoal(goal);
  // "the report as an .md file" is not a wish for a PDF
  const onlyMarkdown = wantsMarkdownFile(goal) && !/\bpdfs?\b/iu.test(normalized);
  return {
    pdf: !onlyMarkdown &&
      (PDF_FILE_PATTERNS.some((pattern) => pattern.test(normalized)) ||
      (REPORT_WORD_RE.test(normalized) && FILE_WORD_RE.test(normalized))),
    xlsx: XLSX_FILE_PATTERNS.some((pattern) => pattern.test(normalized)),
  };
}

export type RequestedFiles = WantsFile & { md: boolean };

/**
 * The files a message asks for. A short answer ("urdu script", "haan bana do")
 * names none; `pending` then holds what an earlier message of the chat asked
 * for and did not get. A message that names a file itself decides alone.
 */
export function requestedFiles(goal: string, pending?: RequestedFiles): RequestedFiles {
  const own = { ...wantsFile(goal), md: wantsMarkdownFile(goal) };
  return own.pdf || own.xlsx || own.md || pending === undefined ? own : pending;
}

const SOME_FILE_RE =
  /(?<![\p{L}\p{N}_])(?:files?|fail\s+bana\w*|download\w*|export\w*|sheets?|invoices?|فائل|فائلیں|فائلز|شیٹ|انوائس|ڈاؤن\s?لوڈ|مارک\s?ڈاؤن)(?![\p{L}\p{N}_])/iu;

/** "file bana do" names no kind: every file tool is offered, and the agent picks or asks. */
export function mentionsFile(goal: string): boolean {
  return Object.values(requestedFiles(goal)).includes(true) || SOME_FILE_RE.test(normalizeGoal(goal));
}

// also "databse", "dataabse" and "databas"
const DATABASE_RE = /(?<![\p{L}\p{N}_])(?:dat\p{L}{0,2}b\p{L}{0,2}s\p{L}{0,2}|data\s+base|ڈیٹا\s?بیس)(?![\p{L}\p{N}_])/iu;
const OUTSIDE_WORK_RE =
  /(?<![\p{L}\p{N}_])(?:market\p{L}*|competitors?|trends?|strateg\p{L}*|launch\p{L}*|budget|business\s+plan|startup|sources?|internet|online\s+search|web|google|news|research\p{L}*|tahqeeq|تحقیق|مارکیٹ)(?![\p{L}\p{N}_])/iu;
const letters = (text: string): string => text.toLowerCase().replace(/['’`]/gu, "").replace(/[^\p{L}\p{N}]/gu, " ").replace(/\s+/gu, " ").trim();

/** "catgories" and "categories" have the same letters without the vowels. */
const bones = (word: string): string => (word.length < 6 ? word : word[0]! + word.slice(1).replace(/[aeiou]/gu, ""));
/** Last words that say nothing about a table: "order ki details" is not store_details. */
const GENERAL_WORDS = new Set(["details", "detail", "items", "item", "data", "info", "list", "messages", "settings"]);

/** The tables of the database that a text names, also in the singular or with a small typing mistake. */
export function namedTables(text: string, tables: readonly string[]): string[] {
  const words = ` ${letters(text).split(" ").map(bones).join(" ")} `;
  const has = (form: string) => form.length >= 4 && words.includes(` ${form.split(" ").map(bones).join(" ")} `);
  const one = (form: string) => form.replace(/ies$/u, "y").replace(/s$/u, "");
  const plain = tables.map((table) => letters(table.replace(/^.*\./u, "").replace(/_/gu, " ")));
  return tables.filter((_, index) => {
    const name = plain[index]!;
    if (has(name) || has(one(name))) return true;
    const last = name.split(" ").at(-1)!;
    // "categories" means the table of that name, not sub_categories
    return last !== name && !GENERAL_WORDS.has(last) && !plain.includes(last) && (has(last) || has(one(last)));
  });
}

/**
 * The job needs the user's own connected database and nothing from outside:
 * the message says "database", the name of the connection, or two of its tables.
 */
export function ownDatabaseJob(goal: string, connection: string, tables: readonly string[]): boolean {
  if (OUTSIDE_WORK_RE.test(goal)) return false;
  const name = letters(connection);
  if (name.length >= 3 && ` ${letters(goal)} `.includes(` ${name} `)) return true;
  return DATABASE_RE.test(goal) || namedTables(goal, tables).length >= 2;
}

const wordOf = (list: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}_])(?:${list})(?![\\p{L}\\p{N}_])`, "iu");
/** The user wants a text about the data, or a part of it, and not the data itself. */
const NOT_THE_DATA_RE = wordOf(
  "khulasa|summary|summari[sz]e|overview|analysis|analy[sz]e|tajziya|insights?|invoices?|receipt|letter|top|sirf|only|" +
    "low\\s+stock|out[\\s-]+of[\\s-]+stock|latest|last|aakhri|akhri|خلاصہ|خلاصے|تجزیہ|صرف|انوائس",
);
const ALL_DATA_RE = wordOf(
  "data|sara|sari|sary|saray|sare|sab|complete|completely|entire|all|full|puri|pura|poori|poora|pure|mukammal|tamam|export|" +
    "records?|rows?|ڈیٹا|سارا|ساری|سارے|سب|تمام|مکمل|پورا|پوری",
);
const REPORT_RE = wordOf("reports?|performance|رپورٹ");

/** Which tables a file must hold in full, from the words of the user. */
export function wantedTables(
  goal: string,
  connection: string,
  tables: readonly string[],
): { tables: string[]; /** all tables that were read */ all: boolean; /** nothing says that the rows are not wanted */ data: boolean } {
  if (OUTSIDE_WORK_RE.test(goal) || NOT_THE_DATA_RE.test(goal)) return { tables: [], all: false, data: false };
  const all = ALL_DATA_RE.test(goal);
  const named = namedTables(goal, tables);
  if (named.length > 0) return { tables: all || !REPORT_RE.test(goal) ? named : [], all: false, data: true };
  const own = ownDatabaseJob(goal, connection, tables);
  return { tables: [], all: all || (own && !REPORT_RE.test(goal)), data: true };
}

const FOLLOW_UP_WORDS = wordOf(
  "ab|is|iss|iski|isko|iska|isi|ki|ka|ke|k|ko|m|me|mein|main|mai|bhi|aur|or|and|file|files|pdf|excel|xlsx|xls|sheet|md|markdown|bana\\p{L}*|bna\\p{L}*|do|dedo|de|dein|" +
    "please|plz|yeh|ye|yahi|wahi|same|report|now|in|as|a|an|the|this|that|it|make|create|give|also|to|into|convert|kar|karo|kardo|kr|kro|krdo|wali|wala|mjhay|mjhy|mujhe|mujhay|format|ok|han|haan|" +
    "اب|اس|اسی|کی|کا|کو|میں|بھی|اور|فائل|بنا|دو|دیں|یہ",
);
/** "ab pdf m do": only another form of what the message before it asked for. */
function onlyAnotherFile(goal: string): boolean {
  const words = goal.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ");
  return mentionsFile(goal) && words.length <= 10 && words.every((word) => FOLLOW_UP_WORDS.test(word));
}

/** The tables for a file; a short "now as a PDF" means those of the message before it. */
export function tablesForFile(
  goal: string,
  earlierGoals: readonly string[],
  connection: string,
  tables: readonly string[],
): ReturnType<typeof wantedTables> {
  const own = wantedTables(goal, connection, tables);
  if (own.tables.length > 0 || own.all || !own.data || !onlyAnotherFile(goal)) return own;
  for (const earlier of [...earlierGoals].reverse()) {
    const before = wantedTables(earlier, connection, tables);
    if (before.tables.length > 0 || before.all) return before;
    if (!onlyAnotherFile(earlier)) break;
  }
  return own;
}

const MAKE_RE = wordOf("bana\\p{L}*|bna\\p{L}*|create|make|generate|export|prepare|tayy?ar|do|dedo|dein|chahiye|chaiye|give|بنا\\p{L}*|دو|دیں|چاہیے");
/** A question about files, or a file that is there already. */
const NO_FILE_WISH_RE =
  /(?<![\p{L}\p{N}_])(?:kya\s+hot[ai]|kaise|kese|kyun|kiun|kitn[aei]|how|what|why|can\s+(?:i|you)|(?:is|iss|us|this|that|the)\s+(?:pdf|excel|file)|(?:pdf|excel|xlsx|file|md)\s+(?:ki\s+zaroorat\s+)?(?:nahi|nahin|nhi|nh|mat|na)|(?:no|not|don'?t|without)\s+(?:\p{L}+\s+){0,2}(?:pdf|excel|file))(?![\p{L}\p{N}_])/iu;

/** The message asks to make a file, and does not only talk about one. */
export function asksToMakeFile(goal: string): boolean {
  return Object.values(requestedFiles(goal)).includes(true) && MAKE_RE.test(goal) && !NO_FILE_WISH_RE.test(goal);
}

export function chatAnswerRequested(goal: string): boolean {
  const normalized = normalizeGoal(goal);
  return CHAT_ANSWER_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function needsResearch(goal: string): boolean {
  const normalized = normalizeGoal(goal);
  return RESEARCH_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function allowedAppliesWhen(signals: TaskKindSignals): AppliesWhen[] {
  const allowed: AppliesWhen[] = ["always"];
  if (signals.document) {
    allowed.push("documents");
  }
  if (signals.email) {
    allowed.push("email");
  }
  if (!signals.document && !signals.email) {
    allowed.push("chat");
  }
  return allowed;
}

export function isMemoryEligible(
  appliesWhen: AppliesWhen,
  signals: TaskKindSignals,
): boolean {
  switch (appliesWhen) {
    case "always":
      return true;
    case "documents":
      return signals.document;
    case "email":
      return signals.email;
    case "chat":
      return !signals.document && !signals.email;
  }
}
