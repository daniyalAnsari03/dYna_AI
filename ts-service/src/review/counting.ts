export type CountRequirement = {
  number: number;
  strict: boolean;
  low: number;
  high: number;
  contains: (measured: number) => boolean;
  rangeLabel: string;
};

const LINE_REQUIREMENT_RE = /\b(\d{1,4})\s*[-\s]?\s*(?:lines?|line\s*ki)\b/i;
const WORD_REQUIREMENT_RE =
  /\b(\d{1,4})\s*[-\s]?\s*(?:words?|alfaaz|alfaz|lafzon|lafz)\b(?:\s*(?:ki|ka|ke)\b)?/i;
const STRICT_WORDS_RE = /\b(?:exactly|exact|precisely|bilkul|theek|thik)\b/i;
const STRICT_WINDOW = 24;
const ALNUM_RE = /[\p{L}\p{N}]/u;

function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  const fraction = value - floor;
  if (Math.abs(fraction - 0.5) < 1e-9) {
    return floor % 2 === 0 ? floor : floor + 1;
  }
  return Math.round(value);
}

export function requirementRange(
  number: number,
  strict: boolean,
): { low: number; high: number } {
  if (!Number.isFinite(number) || number <= 0) {
    return { low: 0, high: 0 };
  }
  if (strict) {
    return { low: number, high: number };
  }
  if (number < 10) {
    return { low: Math.max(1, number - 1), high: number + 1 };
  }
  const delta = Math.max(2, roundHalfEven(0.05 * number));
  return { low: Math.max(1, number - delta), high: number + delta };
}

function buildRequirement(
  text: string,
  match: RegExpExecArray,
): CountRequirement | null {
  const number = Number(match[1]);
  if (!Number.isInteger(number) || number <= 0) {
    return null;
  }
  const start = match.index;
  const countEnd = start + (match[1]?.length ?? 0);
  const window = text.slice(
    Math.max(0, start - STRICT_WINDOW),
    countEnd + STRICT_WINDOW,
  );
  const strict = STRICT_WORDS_RE.test(window);
  const { low, high } = requirementRange(number, strict);
  return {
    number,
    strict,
    low,
    high,
    contains: (measured: number) => low <= measured && measured <= high,
    rangeLabel: `${low}..${high}`,
  };
}

export function parseLineRequirement(
  goal: string | null | undefined,
): CountRequirement | null {
  const text = String(goal ?? "");
  const match = LINE_REQUIREMENT_RE.exec(text);
  return match === null ? null : buildRequirement(text, match);
}

export function parseWordRequirement(
  goal: string | null | undefined,
): CountRequirement | null {
  const text = String(goal ?? "");
  const match = WORD_REQUIREMENT_RE.exec(text);
  return match === null ? null : buildRequirement(text, match);
}

export function countBodyLines(body: string | null | undefined): number {
  const text = String(body ?? "");
  return text
    .split(/\r\n|\r|\n/)
    .filter((line) => line.trim().length > 0).length;
}

export function countBodyWords(body: string | null | undefined): number {
  return String(body ?? "")
    .split(/\s+/)
    .filter((token) => ALNUM_RE.test(token)).length;
}
