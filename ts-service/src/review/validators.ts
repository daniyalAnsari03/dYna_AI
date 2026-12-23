import {
  countBodyLines,
  countBodyWords,
  parseLineRequirement,
  parseWordRequirement,
} from "./counting.js";

export type CheckStatus = "passed" | "failed" | "skipped";

export type CheckId =
  | "requested_file_exists"
  | "required_sections"
  | "length_limits"
  | "calculation_consistency"
  | "requested_item_count";

export type CheckResult = {
  id: CheckId;
  label: string;
  status: CheckStatus;
  detail: string;
};

export type XlsxDataRows = {
  per_sheet: { name: string; rows: number }[];
  total: number;
};

export type ValidatorFile = {
  name?: string;
  size_bytes: number | null;
  data_rows?: XlsxDataRows;
  full_text?: string;
};

export type ValidatorInput = {
  goal: string;
  finalText: string;
  files: readonly ValidatorFile[];
  enabledTools: readonly string[];
  fullFileText?: string;
};

export type ValidatorOutcome = {
  checks: CheckResult[];
  status: "passed" | "failed";
};

export const CHECK_LABELS: Readonly<Record<CheckId, string>> = {
  requested_file_exists: "Requested file exists",
  required_sections: "Required sections",
  length_limits: "Length limits",
  calculation_consistency: "Calculation consistency",
  requested_item_count: "Requested item count",
};

const PDF_OR_XLSX_RE = /\b(?:pdf|xlsx|xls|excel|spreadsheet)\b/i;
const SECTION_KEYWORD_RE =
  /\b(?:sections?|headings?)\b\s*(?:named|called|titled|like|including|include|includes|of|:|hon|hain|ye|yeh|ke|ka|mein|should|be)?\s*:?\s*([^.!?\n]+)/gi;
const SECTION_STOP_WORDS = new Set([
  "a",
  "all",
  "an",
  "and",
  "appear",
  "appears",
  "are",
  "aur",
  "be",
  "body",
  "document",
  "each",
  "email",
  "every",
  "final",
  "follow",
  "following",
  "for",
  "from",
  "has",
  "have",
  "hain",
  "hon",
  "include",
  "included",
  "includes",
  "including",
  "is",
  "it",
  "ka",
  "keep",
  "ke",
  "make",
  "mein",
  "must",
  "of",
  "report",
  "should",
  "short",
  "text",
  "that",
  "the",
  "these",
  "this",
  "those",
  "to",
  "with",
  "write",
  "ye",
  "yeh",
]);

type SumCheck = { label: string; expected: number; actual: number };

function check(
  id: CheckId,
  status: CheckStatus,
  detail: string,
): CheckResult {
  return { id, label: CHECK_LABELS[id], status, detail };
}

function stripLeadingSectionStopWords(value: string): string {
  let result = value.trim();
  for (;;) {
    const match = /^([A-Za-z]+)[:,-]?\s+/.exec(result);
    if (match === null) {
      return result;
    }
    const word = (match[1] ?? "").toLowerCase();
    if (word.length <= 1 || !SECTION_STOP_WORDS.has(word)) {
      return result;
    }
    result = result.slice(match[0].length).trim();
  }
}

function isUnreliableSectionName(value: string): boolean {
  if (value.includes(":")) {
    return true;
  }
  const words = value.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length > 6) {
    return true;
  }
  const first = words[0] ?? "";
  return first.length > 1 && SECTION_STOP_WORDS.has(first);
}

function cleanSectionName(raw: string): string | null {
  let value = raw
    .trim()
    .replace(/^[-*•]*(?:\d+[.)])?\s*/, "")
    .replace(/[`"'“”‘’]/g, "")
    .trim();
  value = stripLeadingSectionStopWords(value);
  value = value.replace(/\s+(?:section|heading)s?$/i, "");
  value = value.replace(/[.,;:!?]+$/, "").trim();
  if (value.length < 1 || value.length > 80) {
    return null;
  }
  if (!/[\p{L}]/u.test(value)) {
    return null;
  }
  return value;
}

/** Punctuation and hyphen differences never decide a section match. */
export function normalizeSectionMatchText(value: string): string {
  return String(value ?? "")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseNamedSectionsDetailed(goal: string): {
  sections: string[];
  reliable: boolean;
} {
  const sections: string[] = [];
  const seen = new Set<string>();
  let reliable = true;
  for (const match of String(goal ?? "").matchAll(SECTION_KEYWORD_RE)) {
    // Formatting instructions do not define literal section titles.
    if (/^(?:aur |and )?subheadings?\b|^(?:ke )?(?:darmiyan|beech|between)\b.*\b(?:dividers?|separators?|lines?)\b/i.test((match[1] ?? "").trim())) continue;
    const list = stripLeadingSectionStopWords((match[1] ?? "").trim());
    const candidates = list
      .split(/,|;|\s+(?:and|aur)\s+/i)
      .map(cleanSectionName)
      .filter((value): value is string => value !== null);
    for (const candidate of candidates) {
      if (isUnreliableSectionName(candidate)) {
        reliable = false;
      }
      const key = normalizeSectionMatchText(candidate);
      if (key !== "" && !seen.has(key)) {
        seen.add(key);
        sections.push(candidate);
      }
    }
  }
  return { sections, reliable };
}

export function parseNamedSections(goal: string): string[] {
  return parseNamedSectionsDetailed(goal).sections;
}

export function validateRequestedFileExists(
  input: ValidatorInput,
): CheckResult {
  if (
    !input.enabledTools.includes("Files") ||
    !PDF_OR_XLSX_RE.test(input.goal)
  ) {
    return check(
      "requested_file_exists",
      "skipped",
      "No PDF/XLSX file was requested or Files is off.",
    );
  }
  const nonempty = input.files.filter(
    (file) =>
      typeof file.size_bytes === "number" && Number.isFinite(file.size_bytes)
        ? file.size_bytes > 0
        : false,
  );
  const dual = /\bpdf\b/i.test(input.goal) && /\b(?:xlsx|xls|excel|spreadsheet)\b/i.test(input.goal);
  if (dual) {
    const missing = ["pdf", "xlsx"].filter((extension) =>
      !nonempty.some((file) => file.name?.toLowerCase().endsWith("." + extension)),
    );
    if (missing.length) return check("requested_file_exists", "failed",
      `Missing non-empty file(s) — ${missing.join(", ").toUpperCase()}.`);
  }
  return nonempty.length > 0
    ? check(
        "requested_file_exists",
        "passed",
        "A requested file with size_bytes > 0 exists.",
      )
    : check(
        "requested_file_exists",
        "failed",
        "No file row with size_bytes > 0 was found for the requested PDF/XLSX.",
      );
}

export function validateRequiredSections(input: ValidatorInput): CheckResult {
  const parsed = parseNamedSectionsDetailed(input.goal);
  if (parsed.sections.length === 0) {
    return check(
      "required_sections",
      "skipped",
      "The goal names no sections.",
    );
  }
  if (!parsed.reliable) {
    return check(
      "required_sections",
      "skipped",
      "Section names could not be read reliably",
    );
  }
  const fullText = [
    input.fullFileText ?? "",
    ...input.files.map((file) => file.full_text ?? ""),
    input.finalText,
  ].join("\n");
  const normalized = normalizeSectionMatchText(fullText);
  const missing = parsed.sections.filter(
    (section) => !normalized.includes(normalizeSectionMatchText(section)),
  );
  return missing.length === 0
    ? check(
        "required_sections",
        "passed",
        `All ${parsed.sections.length} named section(s) found.`,
      )
    : check(
        "required_sections",
        "failed",
        `Missing sections: ${missing.join(", ")}.`,
      );
}

export function validateLengthLimits(input: ValidatorInput): CheckResult {
  const lineRequirement = parseLineRequirement(input.goal);
  const wordRequirement = parseWordRequirement(input.goal);
  if (lineRequirement === null && wordRequirement === null) {
    return check(
      "length_limits",
      "skipped",
      "The goal has no line or word requirement.",
    );
  }
  const notes: string[] = [];
  let failed = false;
  if (lineRequirement !== null) {
    const measured = countBodyLines(input.finalText);
    const inside = lineRequirement.contains(measured);
    failed = failed || !inside;
    notes.push(`lines ${measured} vs ${lineRequirement.rangeLabel}`);
  }
  if (wordRequirement !== null) {
    const measured = countBodyWords(input.finalText);
    const inside = wordRequirement.contains(measured);
    failed = failed || !inside;
    notes.push(`words ${measured} vs ${wordRequirement.rangeLabel}`);
  }
  return check(
    "length_limits",
    failed ? "failed" : "passed",
    `${failed ? "Outside" : "Within"} accepted range: ${notes.join("; ")}.`,
  );
}

function parseNumber(value: string): number | null {
  const cleaned = value.trim().replace(/,/g, "");
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
    return null;
  }
  const number = Number(cleaned);
  return Number.isFinite(number) ? number : null;
}

const NUMBER_RE = /-?\d[\d,]*(?:\.\d+)?/;

function lastNumber(cells: readonly string[]): number | null {
  for (let index = cells.length - 1; index >= 0; index -= 1) {
    const match = NUMBER_RE.exec(cells[index] ?? "");
    if (match !== null) {
      return parseNumber(match[0]);
    }
  }
  return null;
}

function inlineSumChecks(text: string): SumCheck[] {
  const result: SumCheck[] = [];
  const regex =
    /(-?\d+(?:\.\d+)?(?:\s*\+\s*-?\d+(?:\.\d+)?)+)\s*=\s*(-?\d+(?:\.\d+)?)/g;
  for (const match of text.matchAll(regex)) {
    const operands = (match[1] ?? "")
      .split("+")
      .map((part) => parseNumber(part))
      .filter((value): value is number => value !== null);
    const expected = parseNumber(match[2] ?? "");
    if (expected !== null && operands.length >= 2) {
      result.push({
        label: "inline sum",
        expected,
        actual: operands.reduce((total, value) => total + value, 0),
      });
    }
  }
  return result;
}

function tableSumChecks(text: string): SumCheck[] {
  const result: SumCheck[] = [];
  const groups: string[][] = [];
  let current: string[] = [];
  for (const line of String(text).split(/\r\n|\r|\n/)) {
    if (/^\s*\|.*\|\s*$/.test(line)) {
      current.push(line);
    } else if (current.length > 0) {
      groups.push(current);
      current = [];
    }
  }
  if (current.length > 0) {
    groups.push(current);
  }

  for (const group of groups) {
    const rows = group.map((line) =>
      line
        .trim()
        .slice(1, -1)
        .split("|")
        .map((cell) => cell.trim()),
    );
    const totalIndex = rows.findIndex((cells) =>
      cells.some((cell) => /^(?:grand\s+)?total\b/i.test(cell)),
    );
    if (totalIndex < 0) {
      continue;
    }
    const expected = lastNumber(rows[totalIndex] ?? []);
    if (expected === null) {
      continue;
    }
    const components: number[] = [];
    for (const [index, cells] of rows.entries()) {
      if (index === totalIndex) {
        continue;
      }
      if (cells.some((cell) => /^(?:subtotal|total|grand total)\b/i.test(cell))) {
        continue;
      }
      const value = lastNumber(cells);
      if (value !== null) {
        components.push(value);
      }
    }
    if (components.length >= 2) {
      result.push({
        label: "table total",
        expected,
        actual: components.reduce((total, value) => total + value, 0),
      });
    }
  }
  return result;
}

function listedSumChecks(text: string): SumCheck[] {
  const result: SumCheck[] = [];
  const lines = String(text).split(/\r\n|\r|\n/);
  const totalLine = /^\s*(?:grand\s+)?total\s*[:\-]?\s*(-?\d[\d,]*(?:\.\d+)?)\s*$/i;
  const itemLine =
    /^\s*[-*]?\s*([A-Za-z][^:\n]{0,60})\s*[:\-]\s*(-?\d[\d,]*(?:\.\d+)?)\s*$/;

  for (const [index, line] of lines.entries()) {
    const totalMatch = totalLine.exec(line);
    if (totalMatch === null) {
      continue;
    }
    const expected = parseNumber(totalMatch[1] ?? "");
    if (expected === null) {
      continue;
    }
    const components: number[] = [];
    for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
      const previous = lines[cursor] ?? "";
      if (previous.trim().length === 0) {
        continue;
      }
      const itemMatch = itemLine.exec(previous);
      if (itemMatch === null) {
        break;
      }
      const name = itemMatch[1] ?? "";
      if (/\b(?:sub)?total\b/i.test(name)) {
        break;
      }
      const value = parseNumber(itemMatch[2] ?? "");
      if (value === null) {
        break;
      }
      components.unshift(value);
    }
    if (components.length >= 2) {
      result.push({
        label: "listed total",
        expected,
        actual: components.reduce((total, value) => total + value, 0),
      });
    }
  }
  return result;
}

export function findStatedSums(text: string): SumCheck[] {
  return [
    ...inlineSumChecks(text),
    ...tableSumChecks(text),
    ...listedSumChecks(text),
  ];
}

export function validateCalculationConsistency(
  input: ValidatorInput,
): CheckResult {
  const sums = findStatedSums(input.finalText);
  if (sums.length === 0) {
    return check(
      "calculation_consistency",
      "skipped",
      "The output has no stated total to recompute.",
    );
  }
  const mismatches = sums.filter(
    (sum) => Math.abs(sum.expected - sum.actual) > 1e-6,
  );
  if (mismatches.length === 0) {
    return check(
      "calculation_consistency",
      "passed",
      `Recomputed ${sums.length} stated total(s) successfully.`,
    );
  }
  return check(
    "calculation_consistency",
    "failed",
    mismatches
      .map(
        (sum) =>
          `Stated ${sum.label} ${sum.expected} does not match computed sum ${sum.actual}`,
      )
      .join("; ") + ".",
  );
}

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
};

const ITEM_NOUNS: ReadonlySet<string> = new Set([
  "store",
  "stores",
  "shop",
  "shops",
  "dukan",
  "dukaan",
  "dukanen",
  "dukaanen",
  "lead",
  "leads",
  "company",
  "companies",
  "competitor",
  "competitors",
  "supplier",
  "suppliers",
  "business",
  "businesses",
  "item",
  "items",
  "row",
  "rows",
  "product",
  "products",
  "customer",
  "customers",
  "client",
  "clients",
  "contact",
  "contacts",
  "prospect",
  "prospects",
]);

const GOAL_TOKEN_RE = /[a-z]+|\d+/g;

/** Pure goal parser: explicit count within three words of an item noun. */
export function parseRequestedItemCount(goal: string): number | null {
  const tokens = String(goal ?? "").toLowerCase().match(GOAL_TOKEN_RE) ?? [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index] ?? "";
    const wordCount = NUMBER_WORDS[token];
    const count = /^\d+$/.test(token) ? Number(token) : wordCount;
    if (count === undefined || !Number.isFinite(count) || count <= 0) {
      continue;
    }
    for (let offset = 1; offset <= 3; offset += 1) {
      if (ITEM_NOUNS.has(tokens[index + offset] ?? "")) {
        return count;
      }
    }
  }
  return null;
}

export function validateRequestedItemCount(input: ValidatorInput): CheckResult {
  const requested = parseRequestedItemCount(input.goal);
  if (requested === null) {
    return check(
      "requested_item_count",
      "skipped",
      "The goal has no explicit requested item count.",
    );
  }
  let latest: ValidatorFile | null = null;
  for (let index = input.files.length - 1; index >= 0; index -= 1) {
    const file = input.files[index];
    if (
      file !== undefined &&
      /\.xlsx$/i.test(file.name ?? "") &&
      file.data_rows !== undefined &&
      Number.isFinite(file.data_rows.total)
    ) {
      latest = file;
      break;
    }
  }
  if (latest === null || latest.data_rows === undefined) {
    return check(
      "requested_item_count",
      "skipped",
      "No XLSX data_rows are known for this task.",
    );
  }
  const rows = Math.max(0, Math.floor(latest.data_rows.total));
  const perSheet =
    latest.data_rows.per_sheet
      .map((sheet) => `${sheet.name}: ${sheet.rows}`)
      .join(", ") || "no sheets";
  if (rows < requested) {
    const missing = requested - rows;
    return check(
      "requested_item_count",
      "failed",
      `requested ${requested}, file has ${rows} data rows (${missing} row${missing === 1 ? "" : "s"} missing). Sheets: ${perSheet}.`,
    );
  }
  return check(
    "requested_item_count",
    "passed",
    `${rows} data rows found; requested ${requested}. Sheets: ${perSheet}.`,
  );
}

export function runValidators(input: ValidatorInput): ValidatorOutcome {
  const checks = [
    validateRequestedFileExists(input),
    validateRequiredSections(input),
    validateLengthLimits(input),
    validateCalculationConsistency(input),
    validateRequestedItemCount(input),
  ];
  return {
    checks,
    status: checks.some((item) => item.status === "failed")
      ? "failed"
      : "passed",
  };
}
