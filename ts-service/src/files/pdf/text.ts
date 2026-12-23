import bidiFactory from "bidi-js";
import { FontBook, isArabic, isUrduFont, type Family, type FontDoc, type Weight } from "./fonts.js";

/** Lays out text of any mix of English, Urdu and numbers, line by line. */
export type Style = {
  family: Family;
  weight: Weight;
  size: number;
  color: string;
  /** height of a line, times the size */
  leading: number;
  /** extra space between letters, never used for Urdu */
  spacing?: number;
};
type Bidi = {
  getEmbeddingLevels(text: string, direction: "ltr" | "rtl"): { levels: Uint8Array };
  getMirroredCharacter(char: string): string | null;
};
type Run = { text: string; font: string; width: number };
export type Line = { runs: Run[]; width: number; height: number; baseline: number; rtl: boolean; urdu: boolean };
export type Align = "start" | "end" | "center" | "left" | "right";

// the types of this package describe its default export one level too deep
const bidi = (bidiFactory as unknown as () => Bidi)();
const STRONG = /\p{L}/u;
// pdfkit lays out words one by one unless a feature is named
const FEATURES: PDFKit.Mixins.OpenTypeFeatures[] = ["kern", "liga"];
/** Urdu letters hang below each other: more room than for English. */
const urduRoom = (size: number) => (size > 24 ? { height: 1.85, above: 1.2 } : { height: 2.15, above: 1.33 });

const REPLACED: Record<string, string> = {
  "\u00a0": " ", "\u2007": " ", "\u202f": " ", "\u2009": " ", "\u2011": "-", "\u20a8": "Rs", "\t": "    ",
};

/** Control marks go, special spaces become normal ones, emoji are left out. */
export function cleanText(text: string): string {
  return text
    .replace(/\r\n?|\u2028|\u2029/g, "\n")
    .replace(/[\u00a0\u2007\u202f\u2009\u2011\u20a8\t]/g, (char) => REPLACED[char]!)
    .replace(/\p{Extended_Pictographic}[\ufe0f\u200d\u{1f3fb}-\u{1f3ff}\p{Extended_Pictographic}]* ?/gu, (match) =>
      /^[\u00a9\u00ae\u2122\u2190-\u21ff\u2600-\u27bf] ?$/u.test(match) ? match : "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufe0e\ufe0f]/g, "");
}

export function isRtl(text: string): boolean {
  for (const char of text) if (STRONG.test(char)) return isArabic(char);
  return false;
}

/** More Urdu than English letters. */
export function mostlyUrdu(texts: Iterable<string>): boolean {
  let urdu = 0;
  let other = 0;
  for (const text of texts) {
    for (const char of text) {
      if (isArabic(char)) urdu += 1;
      else if (STRONG.test(char)) other += 1;
    }
  }
  return urdu > other;
}

export class TextEngine {
  readonly fonts: FontBook;
  private readonly widths = new Map<string, number>();
  private readonly names = new Map<string, string | null>();

  constructor(private readonly doc: FontDoc) {
    this.fonts = new FontBook(doc);
  }

  private fontOf(char: string, style: Style): string | null {
    const key = `${style.family}${style.weight}${char}`;
    let name = this.names.get(key);
    if (name === undefined) {
      name = this.fonts.nameFor(char, style.family, style.weight);
      this.names.set(key, name);
    }
    return name;
  }

  /** Pieces of one font; a space between two Urdu words stays with them. */
  private split(text: string, style: Style): { text: string; font: string; from: number }[] {
    const parts: { text: string; font: string; from: number }[] = [];
    const chars = [...text];
    let at = 0;
    chars.forEach((char, index) => {
      let shown = char;
      let font: string | null;
      const last = parts.at(-1);
      if (char === " " && last !== undefined && isUrduFont(last.font) && chars[index + 1] !== undefined && isArabic(chars[index + 1]!)) font = last.font;
      else font = this.fontOf(char, style);
      if (font === null) {
        shown = "?";
        font = this.fontOf("?", style)!;
      }
      if (last !== undefined && last.font === font) last.text += shown;
      else parts.push({ text: shown, font, from: at });
      at += char.length;
    });
    return parts;
  }

  private widthOf(text: string, font: string, style: Style): number {
    const key = `${font}|${text}`;
    let width = this.widths.get(key);
    if (width === undefined) {
      width = this.fonts.get(font).widthOfString(text, 1000, FEATURES as string[]);
      this.widths.set(key, width);
    }
    const spacing = isUrduFont(font) ? 0 : (style.spacing ?? 0) * [...text].length;
    return (width * style.size) / 1000 + spacing;
  }

  width(text: string, style: Style): number {
    return this.split(text, style).reduce((sum, part) => sum + this.widthOf(part.text, part.font, style), 0);
  }

  /** One line in the order in which it is drawn from left to right. */
  private line(text: string, style: Style, rtl: boolean, levels: Uint8Array): Line {
    const parts: { text: string; font: string; level: number }[] = [];
    for (const piece of this.split(text, style)) {
      let at = piece.from;
      for (const char of piece.text) {
        const level = levels[at] ?? 0;
        const last = parts.at(-1);
        if (last !== undefined && last.font === piece.font && last.level === level) last.text += char;
        else parts.push({ text: char, font: piece.font, level });
        at += char.length;
      }
    }
    const top = Math.max(0, ...parts.map((part) => part.level));
    for (let level = top; level >= 1; level -= 1) {
      for (let i = 0; i < parts.length; i += 1) {
        if (parts[i]!.level < level) continue;
        let end = i;
        while (end < parts.length && parts[end]!.level >= level) end += 1;
        parts.splice(i, end - i, ...parts.slice(i, end).reverse());
        i = end;
      }
    }
    const runs = parts.map((part) => {
      const flip = part.level % 2 === 1 && !isUrduFont(part.font);
      const shown = flip
        ? [...part.text].reverse().map((char) => bidi.getMirroredCharacter(char) ?? char).join("")
        : part.text;
      return { text: shown, font: part.font, width: this.widthOf(shown, part.font, style) };
    });
    const urdu = runs.some((run) => isUrduFont(run.font));
    const plain = this.fonts.get(`${style.family}/latin-${style.weight}`);
    const up = (plain.ascender / 1000) * style.size;
    const down = (-plain.descender / 1000) * style.size;
    const room = urduRoom(style.size);
    const height = Math.max(style.leading, urdu ? room.height : 0) * style.size;
    return {
      runs, rtl, urdu, height,
      width: runs.reduce((sum, run) => sum + run.width, 0),
      baseline: urdu ? (height - room.height * style.size) / 2 + room.above * style.size : (height - up - down) / 2 + up,
    };
  }

  /** Breaks text into lines; a word that is too long is broken as well. */
  lines(text: string, style: Style, width: number, direction?: "rtl" | "ltr"): Line[] {
    const result: Line[] = [];
    for (const part of cleanText(text).split("\n")) {
      const paragraph = part.trim();
      const rtl = direction === undefined ? isRtl(paragraph) : direction === "rtl";
      // the order belongs to the whole paragraph, so brackets stay in pairs
      const { levels } = bidi.getEmbeddingLevels(paragraph, rtl ? "rtl" : "ltr");
      let start = 0;
      let current = "";
      let used = 0;
      const push = () => {
        result.push(this.line(current.trimEnd(), style, rtl, levels.subarray(start)));
        start += current.length;
        current = "";
        used = 0;
      };
      for (const word of paragraph.match(/\S+\s*/gu) ?? []) {
        const size = this.width(word.trimEnd(), style);
        if (used + size > width + 0.01 && current !== "") push();
        if (size > width + 0.01) {
          for (const char of new Intl.Segmenter().segment(word)) {
            if (current !== "" && this.width(current + char.segment.trimEnd(), style) > width) push();
            current += char.segment;
          }
          used = this.width(current, style);
        } else {
          current += word;
          used += this.width(word, style);
        }
      }
      push();
    }
    return result;
  }

  /** The largest of the given sizes with which the text needs at most `max` lines. */
  fit(text: string, style: Style, width: number, sizes: readonly number[], max: number): { style: Style; lines: Line[] } {
    let last: { style: Style; lines: Line[] } | null = null;
    for (const size of sizes) {
      const next = { ...style, size, spacing: ((style.spacing ?? 0) * size) / style.size };
      last = { style: next, lines: this.lines(text, next, width) };
      const longest = Math.max(0, ...cleanText(text).split(/\s+/u).map((word) => this.width(word, next)));
      if (last.lines.length <= max && longest <= width) break;
    }
    return last!;
  }

  /** One size with which every text stays on one line. */
  fitAll(texts: readonly string[], style: Style, width: number, sizes: readonly number[]): Style {
    const size = Math.min(...texts.map((text) => this.fit(text, style, width, sizes, 1).style.size));
    return { ...style, size, spacing: ((style.spacing ?? 0) * size) / style.size };
  }

  draw(line: Line, style: Style, x: number, y: number, width: number, align: Align = "start"): void {
    const side = align === "start" ? (line.rtl ? "right" : "left") : align === "end" ? (line.rtl ? "left" : "right") : align;
    let at = side === "left" ? x : side === "right" ? x + width - line.width : x + (width - line.width) / 2;
    this.doc.fillColor(style.color);
    for (const run of line.runs) {
      if (run.text.trim() !== "") {
        this.doc.font(run.font).fontSize(style.size).text(run.text, at, y + line.baseline, {
          lineBreak: false, baseline: "alphabetic", features: FEATURES,
          characterSpacing: isUrduFont(run.font) ? 0 : (style.spacing ?? 0),
        });
      }
      at += run.width;
    }
  }

  /** Draws all lines and gives back the height. */
  block(lines: readonly Line[], style: Style, x: number, y: number, width: number, align: Align = "start"): number {
    let at = y;
    for (const line of lines) {
      this.draw(line, style, x, at, width, align);
      at += line.height;
    }
    return at - y;
  }
}

export const heightOf = (lines: readonly Line[]): number => lines.reduce((sum, line) => sum + line.height, 0);
