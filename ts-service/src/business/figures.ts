/**
 * Every figure of an answer has to come from somewhere: a tool of this run, the
 * person's own words or the facts of the run. A figure from nowhere is found
 * here, before the person sees it.
 */

const TIMES: Record<string, number> = {
  k: 1e3, thousand: 1e3, hazar: 1e3, hazaar: 1e3, hazār: 1e3, lakh: 1e5, lac: 1e5, laakh: 1e5, million: 1e6, crore: 1e7, karor: 1e7,
  "ہزار": 1e3, "لاکھ": 1e5, "کروڑ": 1e7,
};
const NUMBER = /(?<![\p{L}\d.,])(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?:\s?(k|thousand|hazaa?r|lakh|lac|laakh|million|crore|karor|ہزار|لاکھ|کروڑ)(?!\p{L}))?/giu;

const latin = (text: string): string =>
  text.replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660));

type Figure = { text: string; values: number[] };

function figuresIn(line: string): Figure[] {
  // "1. Blue" at the start of a line is the number of the line
  const body = latin(line).replace(/^\s*\d{1,2}[.)]\s/, " ");
  return [...body.matchAll(NUMBER)].map((match) => {
    const plain = Number(match[1]!.replaceAll(",", ""));
    const times = match[2] === undefined ? undefined : TIMES[match[2].toLowerCase()];
    return { text: match[0].trim(), values: times === undefined ? [plain] : [plain, plain * times] };
  });
}

const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const key = (value: number) => String(Math.round(Math.abs(value) * 1000) / 1000);

/** All figures inside tool answers, texts and facts, and how long their lists are. */
export class KnownFigures {
  private readonly keys = new Set<string>();

  add(value: unknown): void {
    if (typeof value === "number") {
      this.keys.add(key(value));
      this.keys.add(key(Math.round(value)));
    } else if (typeof value === "string") {
      if (ID.test(value)) return;
      // also digits inside a word: "1kg", "2026-12-24"
      for (const { values } of value.split("\n").flatMap(figuresIn)) values.forEach((item) => this.keys.add(key(item)));
      for (const digits of latin(value).match(/\d+(?:\.\d+)?/g) ?? []) this.keys.add(key(Number(digits)));
    } else if (Array.isArray(value)) {
      this.keys.add(key(value.length));
      value.forEach((item) => this.add(item));
    } else if (typeof value === "object" && value !== null) {
      Object.values(value).forEach((item) => this.add(item));
    }
  }

  has(value: number): boolean {
    return this.keys.has(key(value));
  }

  /** Figures of this text that nobody gave. */
  unknown(text: string): string[] {
    return [...new Set(text.split("\n").flatMap(figuresIn)
      .filter((figure) => !figure.values.some((value) => this.keys.has(key(value)))).map((figure) => figure.text))];
  }

  /** The text without the sentences that hold a figure from nowhere. */
  onlyKnown(text: string): string {
    return text.split("\n").map((line) => {
      if (this.unknown(line).length === 0) return line;
      return line.split(/(?<=[.!?۔])\s+/u).filter((sentence) => this.unknown(sentence).length === 0).join(" ");
    }).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
}
