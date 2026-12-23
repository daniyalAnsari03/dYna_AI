/** The same names as TOOL_NAMES in frontend/lib/toolSteps.ts. */
const TOOL_NAMES = [
  "ask_database", "list_tables", "describe_table", "show_rows", "count_rows", "sum_and_group",
  "add_row", "update_row", "delete_row", "web_search", "create_pdf", "create_xlsx", "create_md", "send_email", "start_team",
];

// The database agent ends its text with a line for the Manager that names the
// tool, the date range and the currency. The Manager sometimes copies it into
// the answer, worded differently each time. It is recognised by what it is made
// of: tool names and facts about the lookup, and not one word more. A line that
// says anything else to the reader stays.

const TOOL = new RegExp(
  // with what it was called with: show_rows(orders, limit=1)
  `\\b(?:functions?\\.)?(?:${TOOL_NAMES.join("|")})\\b(?:\\s?\\((?:[^()]|\\([^()]*\\))*\\))?`,
  "gi",
);
const TOOL_MARK = "§";
/** A table or column in backticks. */
const NAME_MARK = "¤";

const USED =
  "(?:used|run|ran|called|calls?|names?|(?:jo )?(?:istemal|istimal|istamal|use)(?: (?:shuda|hue|huay|hua|hui|kiye|kiya|ki|kiye gaye|kiya gaya))?)";
const LABEL = new RegExp(
  `^(?:(?:(?:the|database|db|internal|data) )*(?:tools?|functions?|sources?|zariya|metadata|query info)(?: ${USED})*` +
    `|(?:istemal|istimal|istamal|use|used)(?: (?:shuda|hue|huay|kiye gaye|kiye|kiya gaya))? tools?` +
    `|(?:استعمال (?:شدہ|کیے گئے|ہوئے) )?(?:ٹولز|ٹول)(?: استعمال (?:ہوئے|کیے|ہوا))?|ذریعہ|ماخذ)\\s*(?:[:：=]\\s*|$|(?=${TOOL_MARK}))`,
  "i",
);

/** Facts of the lookup that stand beside the tool, in the agent's own format. */
const RANGE_KEY =
  "(?:date ?ranges?|time ?ranges?|dates?|periods?|time ?zone|currency|tareekh(?: ki range)?|muddat|تاریخ(?: کی حد)?|تاریخیں|مدت|کرنسی|ٹائم زون)";
const PLACE_KEY =
  "(?:tables?(?: used)?|database|connection|columns?|filters?|sort(?:ed by| by)?|order(?:ed by| by)?|limit|offset|rows?(?: checked| returned| read)?|inputs?|ٹیبلز?|ڈیٹا بیس|فلٹر)";
const KEY = `(?:${RANGE_KEY}|${PLACE_KEY})`;
const NOTHING =
  "(?:n/?a|unknown|not (?:set|known|available|applicable|specified)|unspecified|none|nil|all[- ]time|all dates|(?:set|maloom|mojood) nahi(?: hai)?|na ?maloom|koi nahi|معلوم نہیں|سیٹ نہیں|کوئی نہیں|[-–—])";
const FACT = new RegExp(
  `^(?:${RANGE_KEY}\\s*[:：=]\\s*[^:|]{1,60}|${PLACE_KEY}\\s*[:：=]\\s*[^:|?؟]{1,60}|${KEY}\\s+(?:is |hai )?${NOTHING}(?:\\s*[/,]\\s*${NOTHING})*|${NOTHING}|\\d+ rows?(?: checked| returned| read)?)$`,
  "i",
);
/** Where one fact ends and the next begins, whatever sign stands between them. */
const NEXT_FACT = new RegExp(
  `[\\s,،|/–—-]*(?:\\b(?:and|with|aur)\\s+|اور\\s+)?(?<![\\w])(?=${KEY}\\s*(?:[:：=]|\\s(?:is |hai )?${NOTHING}(?![\\w])))`,
  "gi",
);
/** What may stand between tool names: "and", "on team_members", "sorted by x". */
const AROUND_TOOLS = new RegExp(
  `^(?:[${TOOL_MARK}${NAME_MARK}]|[\\s,،+&/–—-]|\\b(?:and|then|aur|phir|se|via|tools?)\\b|اور|سے|\\b(?:on|from|for|sorted by|ordered by|limit)\\s+(?:the\\s+)?[\\w.${NAME_MARK}]+(?:\\s+tables?)?(?:\\s+(?:asc|desc))?|\\b[a-z]+_[a-z_]+\\b)*$`,
  "i",
);

function plain(line: string): string {
  return line
    .trim()
    .replace(/^(?:#{1,6}\s+|[-*•+]\s+|\d+[.)]\s+|>\s*)+/, "")
    .replace(/[`*]/g, "")
    .replace(/^_+|_+$/g, "")
    .trim();
}

/** "(…)" or "[…]" around the whole line. */
function unwrapped(text: string): string {
  return /^\([^()]*(?:\([^()]*\)[^()]*)*\)[.۔]?$|^\[[^[\]]*\][.۔]?$/.test(text)
    ? text.replace(/[.۔]$/, "").slice(1, -1).trim()
    : text;
}

/** "Tools run: list_tables; describe_table on ...": two tools after a label are never meant for the reader. */
function isToolList(lines: readonly string[]): boolean {
  if (lines.length !== 1) return false;
  const text = unwrapped(plain(lines[0]));
  const rest = text.replace(TOOL, TOOL_MARK).replace(LABEL, "");
  return rest !== text.replace(TOOL, TOOL_MARK) && rest.trimStart().startsWith(TOOL_MARK) && new Set(text.match(TOOL)?.map((name) => name.replace(/\W[\s\S]*$/, "").toLowerCase())).size >= 2;
}

function isNote(lines: readonly string[]): boolean {
  if (isToolList(lines)) return true;
  if (lines.some((line) => /^\s*(?:`{3}|~{3}|\|)/.test(line))) return false;
  const named = lines.map((line) => line.replace(TOOL, TOOL_MARK).replace(/`[\w.]+`/g, NAME_MARK));
  const text = named.map((line) => unwrapped(plain(line))).filter(Boolean).join("; ");
  if (text.length > 3000) return false;
  if (/https?:|www\.|\]\(|[?؟]/i.test(text)) return false;
  let labelled = false;
  const parts = text
    .replace(NEXT_FACT, "; ")
    .split(/[;؛|]|[.۔](?=[\s;|]|$)/)
    .map((part) => {
      const rest = part.trim().replace(LABEL, "");
      if (rest !== part.trim()) labelled = true;
      return rest.replace(/^[\s,،–—-]+|[\s,،.۔–—-]+$/g, "");
    })
    .filter(Boolean);
  const facts = parts.filter((part) => FACT.test(part));
  const tools = parts.filter((part) => part.includes(TOOL_MARK) && AROUND_TOOLS.test(part));
  if (parts.length === 0 || facts.length + tools.length !== parts.length) return false;
  // tool names alone, without a label, could be the answer itself
  if (tools.length > 0) return labelled || facts.length > 0;
  // the same line with the table in place of the tool
  const has = (key: string) => facts.some((part) => new RegExp(`^${key}`, "i").test(part));
  return has("tables?") && has("(?:date|time) ?ranges?") && has("currency");
}

const EMPTY = /^\s*$/;
const DIVIDER = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;

function trimEnd(lines: readonly string[]): string[] {
  const kept = [...lines];
  while (kept.length > 0 && (EMPTY.test(kept[kept.length - 1]) || DIVIDER.test(kept[kept.length - 1]))) kept.pop();
  return kept;
}

/** The text before a note that ends these lines, or null when none does. */
function beforeNote(lines: readonly string[]): string[] | null {
  // the note is one line, or a label or heading with a few lines below it
  let found: string[] | null = null;
  for (let start = lines.length - 1; start > 0 && start >= lines.length - 12; start -= 1) {
    if (EMPTY.test(lines[start])) continue;
    if (!isNote(lines.slice(start, lines.length))) {
      // facts alone may still belong to a tool named above them
      const line = unwrapped(plain(lines[start]));
      if (FACT.test(line) || new RegExp(TOOL.source, "i").test(line)) continue;
      break;
    }
    const kept = trimEnd(lines.slice(0, start));
    if (kept.length > 0) found = kept;
  }
  return found;
}

/** The answer without the line about internal tools that closes it. */
export function withoutToolNote(lines: readonly string[]): string[] {
  let end = lines.length;
  while (end > 0 && EMPTY.test(lines[end - 1])) end -= 1;
  const closed = beforeNote(lines.slice(0, end));
  if (closed !== null) return closed;
  // a closing question may stand after it
  let start = end;
  while (start > 0 && !EMPTY.test(lines[start - 1])) start -= 1;
  const last = lines.slice(start, end);
  if (last.length > 0 && /[?؟][*_\s]*$/.test(last[last.length - 1])) {
    let above = start;
    while (above > 0 && EMPTY.test(lines[above - 1])) above -= 1;
    const kept = beforeNote(lines.slice(0, above));
    if (kept !== null) return [...kept, "", ...last];
  }
  return [...lines];
}
