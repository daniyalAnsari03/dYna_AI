export type ReviewerVerdict = "pass" | "fail" | "unreadable";

const EMPHASIS_RE = /[*`_#>/]/g;
const LABELED_VERDICT_RE =
  /\b(?:final\s+|overall\s+)?verdict\s*(?::|-|=|\bis\b)\s*(pass|fail)\b/i;
const LOOSE_VERDICT_RE =
  /\b(?:final\s+|overall\s+)?verdict\s+(pass|fail)\b/i;
const STANDALONE_VERDICT_RE = /^(?:pass|fail)[.!]?$/i;

function normalize(output: string): { flat: string; lines: string[] } {
  const lines = String(output ?? "")
    .replace(EMPHASIS_RE, " ")
    .toLowerCase()
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0);
  return { flat: lines.join(" "), lines };
}

export function parseReviewerVerdict(output: string): ReviewerVerdict {
  const { flat, lines } = normalize(output);
  const labeled = LABELED_VERDICT_RE.exec(flat);
  if (labeled !== null) {
    return (labeled[1] ?? "").toLowerCase() === "fail" ? "fail" : "pass";
  }
  const loose = LOOSE_VERDICT_RE.exec(flat);
  if (loose !== null) {
    return (loose[1] ?? "").toLowerCase() === "fail" ? "fail" : "pass";
  }
  for (const line of lines) {
    const standalone = STANDALONE_VERDICT_RE.exec(line);
    if (standalone !== null) {
      return line.toLowerCase().startsWith("fail") ? "fail" : "pass";
    }
  }
  if (/\b(?:review|check)\s+(?:passed|pass)\b/i.test(flat) || /\bpassed\b/i.test(flat) && !/\b(?:fail|failed|failure)\b/i.test(flat)) {
    return "pass";
  }
  if (/\b(?:review|check)\s+(?:failed|fail)\b/i.test(flat)) {
    return "fail";
  }
  return "unreadable";
}

export function reviewerFailed(output: string): boolean {
  return parseReviewerVerdict(output) !== "pass";
}

const NOT_FATAL_RE = /\b(?:not\s+fatal|not\s+blocking|minor)\b/i;
const BLOCKING_EMPHASIS_RE = /[*`_#>`]/g;
const VERDICT_ANYWHERE_RE =
  /\b(?:final\s+|overall\s+)?verdict\s*(?::|-|=|\bis\b)?\s*(?:pass|fail)\b[.!]?/gi;
const STANDALONE_VERDICT_LINE_RE = /^(?:pass|fail)[.!]?$/i;
const BLOCKING_HEADING_RE = /^(?:blocking(?:\s+problems)?|problems(?:\s+list)?)\s*:\s*$/i;
const NOTES_HEADING_RE = /^notes?\s*:\s*$/i;
const CHECKLIST_HEADING_RE = /^checklist\s*:\s*$/i;

export function notFatalMeansPass(
  verdict: ReviewerVerdict,
  output: string,
): ReviewerVerdict {
  if (verdict === "fail" && NOT_FATAL_RE.test(String(output ?? ""))) {
    return "pass";
  }
  return verdict;
}

export function reviewerBlockingItems(output: string): string[] {
  const lines = String(output ?? "")
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(BLOCKING_EMPHASIS_RE, " ").trim());
  const notesIndex = lines.findIndex((line) => NOTES_HEADING_RE.test(line));
  const blockingIndex = lines.findIndex((line) =>
    BLOCKING_HEADING_RE.test(line),
  );
  const start = blockingIndex >= 0 ? blockingIndex + 1 : 0;
  const end = notesIndex >= 0 ? notesIndex : lines.length;
  const items: string[] = [];
  for (let index = start; index < end; index++) {
    let line = (lines[index] ?? "").replace(VERDICT_ANYWHERE_RE, "").trim();
    if (line.length === 0 || STANDALONE_VERDICT_LINE_RE.test(line)) continue;
    if (CHECKLIST_HEADING_RE.test(line)) continue;
    line = line.replace(/^[\s:;,.\-]+/, "").trim();
    if (line.length > 0) items.push(line);
  }
  return items;
}
