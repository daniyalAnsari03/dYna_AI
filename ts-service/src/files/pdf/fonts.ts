import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { inflateSync } from "node:zlib";
import * as hb from "harfbuzzjs";

/**
 * Fonts of the PDF designs. All of them are open fonts (SIL OFL) from npm and
 * only the used letters are embedded in a file.
 */
export type Family =
  | "manrope" | "source-serif-4" | "space-grotesk" | "libre-franklin"
  | "ibm-plex-sans" | "dm-sans" | "fraunces";
export type Weight = 300 | 400 | 500 | 600 | 700;

/** What pdfkit gives back for an embedded font (its types do not name it). */
export type PdfFont = {
  font: { hasGlyphForCodePoint(code: number): boolean; getGlyph(id: number, codes?: number[]): unknown };
  scale: number;
  ascender: number;
  descender: number;
  layout(text: string, features?: string[], onlyWidth?: boolean): GlyphRun;
  widthOfString(text: string, size: number, features?: string[]): number;
};
type GlyphRun = {
  glyphs: unknown[];
  positions: { xAdvance: number; yAdvance: number; xOffset: number; yOffset: number; advanceWidth: number }[];
  advanceWidth: number;
};
export type FontDoc = PDFKit.PDFDocument & { _font: PdfFont };

const require = createRequire(import.meta.url);
/** name of a file: "<npm package>/<letters>-<weight>" */
const files = new Map<string, Buffer>();

function read(name: string): Buffer {
  let data = files.get(name);
  if (data === undefined) {
    const [pack, file] = name.split("/");
    // unzipped once here: the font code in pdfkit needs seconds for it
    data = woffToSfnt(readFileSync(require.resolve(`@fontsource/${pack}/files/${pack}-${file}-normal.woff`)));
    files.set(name, data);
  }
  return data;
}

/** HarfBuzz reads plain TrueType; a .woff file is the same tables, zipped. */
export function woffToSfnt(woff: Buffer): Buffer {
  const count = woff.readUInt16BE(12);
  const tables: { head: Buffer; data: Buffer }[] = [];
  for (let i = 0; i < count; i += 1) {
    const at = 44 + i * 20;
    const packed = woff.subarray(woff.readUInt32BE(at + 4), woff.readUInt32BE(at + 4) + woff.readUInt32BE(at + 8));
    const size = woff.readUInt32BE(at + 12);
    const head = Buffer.alloc(16);
    woff.copy(head, 0, at, at + 4);
    woff.copy(head, 4, at + 16, at + 20);
    head.writeUInt32BE(size, 12);
    tables.push({ head, data: packed.length === size ? packed : inflateSync(packed) });
  }
  const power = Math.floor(Math.log2(count));
  const header = Buffer.alloc(12);
  woff.copy(header, 0, 4, 8);
  header.writeUInt16BE(count, 4);
  header.writeUInt16BE(16 * 2 ** power, 6);
  header.writeUInt16BE(power, 8);
  header.writeUInt16BE(16 * count - 16 * 2 ** power, 10);
  let offset = 12 + 16 * count;
  const body: Buffer[] = [];
  for (const { head, data } of tables) {
    head.writeUInt32BE(offset, 8);
    const padded = Buffer.alloc(Math.ceil(data.length / 4) * 4);
    data.copy(padded);
    body.push(padded);
    offset += padded.length;
  }
  return Buffer.concat([header, ...tables.map((table) => table.head), ...body]);
}

const shapers = new Map<string, hb.Font>();

function shaper(name: string): hb.Font {
  let font = shapers.get(name);
  if (font === undefined) {
    const data = read(name);
    const bytes = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
    font = new hb.Font(new hb.Face(new hb.Blob(bytes)));
    shapers.set(name, font);
  }
  return font;
}

export const isUrduFont = (name: string): boolean => name.startsWith("noto-nastaliq-urdu/");

const NUMBER_ONLY = /^[\d\u0660-\u0669\u06f0-\u06f9.,\u066b\u066c\s]+$/u;

/** Urdu letters are joined by HarfBuzz; the font code in pdfkit cannot do it. */
function joinLetters(font: PdfFont, name: string): void {
  const cache = new Map<string, GlyphRun>();
  font.layout = (text) => {
    const known = cache.get(text);
    if (known !== undefined) return known;
    const buffer = new hb.Buffer();
    buffer.addText(text);
    buffer.setDirection(NUMBER_ONLY.test(text) ? hb.Direction.LTR : hb.Direction.RTL);
    buffer.setScript("Arab");
    buffer.setLanguage("ur");
    hb.shape(shaper(name), buffer);
    const infos = buffer.getGlyphInfos();
    const places = buffer.getGlyphPositions();
    const starts = [...new Set(infos.map((info) => info.cluster))].sort((a, b) => a - b);
    const named = new Set<number>();
    const run: GlyphRun = { glyphs: [], positions: [], advanceWidth: 0 };
    infos.forEach((info, index) => {
      // the letters of a cluster belong to its first glyph (copy and search)
      let codes: number[] = [];
      if (!named.has(info.cluster)) {
        named.add(info.cluster);
        const end = starts[starts.indexOf(info.cluster) + 1] ?? text.length;
        codes = [...text.slice(info.cluster, end)].map((char) => char.codePointAt(0)!);
      }
      const glyph = font.font.getGlyph(info.codepoint, codes) as { advanceWidth: number };
      const place = places[index]!;
      run.glyphs.push(glyph);
      run.positions.push({
        xAdvance: place.xAdvance * font.scale,
        yAdvance: place.yAdvance * font.scale,
        xOffset: place.xOffset * font.scale,
        yOffset: place.yOffset * font.scale,
        advanceWidth: glyph.advanceWidth * font.scale,
      });
      run.advanceWidth += place.xAdvance * font.scale;
    });
    cache.set(text, run);
    return run;
  };
}

const ARABIC = /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufefc]/u;
export const isArabic = (char: string): boolean => ARABIC.test(char);

/** Opens the fonts of one PDF, each only when a letter needs it. */
export class FontBook {
  private readonly open = new Map<string, PdfFont>();

  constructor(private readonly doc: FontDoc) {}

  get(name: string): PdfFont {
    let font = this.open.get(name);
    if (font === undefined) {
      this.doc.registerFont(name, read(name));
      this.doc.font(name);
      font = this.doc._font;
      if (isUrduFont(name)) joinLetters(font, name);
      this.open.set(name, font);
    }
    return font;
  }

  /** The first font that has this letter; null when no font has it. */
  nameFor(char: string, family: Family, weight: Weight): string | null {
    if (isArabic(char)) return `noto-nastaliq-urdu/arabic-${weight >= 600 ? 700 : 400}`;
    const code = char.codePointAt(0)!;
    const heavy = weight >= 600 ? 700 : 400;
    const names = code < 0x80
      ? [`${family}/latin-${weight}`]
      : [
          `${family}/latin-${weight}`,
          `${family}/latin-ext-${weight}`,
          ...["latin-ext", "vietnamese", "greek", "cyrillic", "devanagari"].map((part) => `noto-sans/${part}-${heavy}`),
          "noto-sans-math/latin-400",
          "noto-sans-symbols-2/symbols-400",
        ];
    for (const name of names) if (this.get(name).font.hasGlyphForCodePoint(code)) return name;
    return null;
  }
}
