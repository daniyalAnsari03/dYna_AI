// Cleans the raw task summary before it is rendered as the final answer:
// backend text can contain manager planning noise ("Plan:" + numbered steps),
// reviewer verdicts and agent log lines, which must not reach the chat answer.
// Keep file lists and subsequent run instructions together in the Markdown
// answer, including when the user copies it.
import { withoutToolNote } from "./toolNote";

export type CleanedAnswer = {
  summary: string;
};

const NUMBERED_LINE = /^\d+[.)]/;
const PREVIEW_HEADING = "Created file previews:";

// The word animation handles plain paragraphs, headings and simple lists.
// Render rich answers as a unit so users never see table separators or
// half-written links while a completed task is being replayed.
export function needsMarkdownLayout(text: string): boolean {
  return /^(?: {0,3}(?:~{3,}|>|(?:[-*_][ \t]*){3,}$|(?:\|[ \t]*)?:?-+:?[ \t]*\|))|\*\*|__|`|\]\(/m.test(text);
}

function isPreviewEntryHeader(line: string): boolean {
  const text = line.trim();
  if (!/^[^:\n]{1,120}:\s*$/.test(text)) {
    return false;
  }
  return !/^(?:sources?|files?|reviewer|notes?|checklist|blocking|title|summary|plan|pdf preview|xlsx preview)\b/i.test(
    text,
  );
}

function withoutCreatedFilePreviews(raw: string): string[] {
  const lines = raw.split(/\r?\n/);
  const kept: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const text = lines[index] ?? "";
    if (!text.trim().startsWith(PREVIEW_HEADING)) {
      kept.push(text);
      index += 1;
      continue;
    }
    index += 1;
    while (index < lines.length) {
      const current = lines[index] ?? "";
      if (current.trim().length !== 0) {
        index += 1;
        continue;
      }
      let next = index + 1;
      while (next < lines.length && (lines[next] ?? "").trim().length === 0) {
        next += 1;
      }
      if (next >= lines.length) {
        index = lines.length;
        break;
      }
      if (isPreviewEntryHeader(lines[next] ?? "")) {
        index = next;
        continue;
      }
      if (kept.at(-1)?.trim()) kept.push("");
      index = next;
      break;
    }
  }
  return kept;
}

export function cleanAnswer(raw: string | null): CleanedAnswer {
  if (!raw) {
    return { summary: "" };
  }

  const summaryLines: string[] = [];
  const lines = withoutCreatedFilePreviews(raw);

  let skipNumbered = false;
  let fence: string | undefined;

  for (const line of lines) {
    const text = line.trim();
    const marker = text.match(/^(?:`{3,}|~{3,})/)?.[0];
    if (fence || marker) {
      summaryLines.push(line);
      if (!fence) fence = marker;
      else if (text.startsWith(fence) && text === marker) fence = undefined;
      skipNumbered = false;
      continue;
    }

    if (skipNumbered) {
      if (NUMBERED_LINE.test(text)) {
        continue;
      }
      skipNumbered = false;
    }
    if (text.startsWith("Plan:")) {
      skipNumbered = true;
      continue;
    }
    if (text.startsWith("Reviewer verdict:")) {
      continue;
    }
    if (text.includes("finished with") && text.includes("tool calls")) {
      continue;
    }

    summaryLines.push(text ? line : "");
  }

  // drop the literal "Summary:" prefix at the start of the text
  const firstIndex = summaryLines.findIndex((line) => line !== "");
  if (firstIndex !== -1) {
    summaryLines[firstIndex] = summaryLines[firstIndex].replace(
      /^\s*Summary:\s*/,
      "",
    );
  }

  while (summaryLines.length && summaryLines[0] === "") {
    summaryLines.shift();
  }
  while (
    summaryLines.length &&
    summaryLines[summaryLines.length - 1] === ""
  ) {
    summaryLines.pop();
  }

  // an open code block is the answer itself
  return { summary: (fence ? summaryLines : withoutToolNote(summaryLines)).join("\n") };
}
