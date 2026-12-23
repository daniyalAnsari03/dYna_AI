import { PALETTES } from "../palettes.js";
import {
  blockPieces, heightWithGaps, sideNote, textPieces, together, totalsPiece, type Highlight, type Look, type Piece,
} from "./blocks.js";
import {
  columnWidth, detailPieces, eachPage, Flow, footer, grid, H, joined, lastTable, perRow, sectionPieces, style, W,
  type Context,
} from "./page.js";
import { heightOf } from "./text.js";

/** The designs Minimal, Clean Invoice and Handbook. */

export function minimal(context: Context): void {
  const { doc, pen, text, data, colors: c } = context;
  const [near, far] = pen.rtl ? ["right", "left"] as const : ["left", "right"] as const;
  const body = style("libre-franklin", 400, 14, c.ink, 1.6);
  const strong = { ...body, weight: 600 as const };
  const muted = { ...body, color: c.muted };
  const pop = c === PALETTES.black ? c.accent : c.main;
  const width = 658;
  const inner = width - 170;
  const look: Look = {
    body, strong, muted, colors: { ...c, main: pop }, gap: 12, number: "plain", noBullets: true,
    table: {
      head: { style: strong, padX: 0, padY: 8, line: { width: 1, color: c.ink } },
      cell: { style: body, padX: 0, padY: 9, line: c.line }, strong: body,
      total: { style: strong, line: c.ink }, flush: true,
    },
  };
  const flow = new Flow(doc, () => ({ x: 68, width, top: 64, bottom: 1040 }), () => {});
  const bold = { ...body, weight: 700 as const };
  if (data.business !== "") text.block(text.lines(data.business, bold, 400), bold, 68, 64, width, near);
  if (data.date !== "") text.block(text.lines(data.date, body, 240), body, 68, 64, width, far);
  const title = text.fit(data.title, style("libre-franklin", 300, 46, c.ink, 1.12, -1.2), 560, [46, 40, 34, 29], 3);
  flow.skip(142);
  flow.add(textPieces(pen, data.title, title.style, 560, 0), pen.rtl ? width - 560 : 0);
  if (data.subtitle !== "") {
    flow.add(textPieces(pen, data.subtitle, { ...muted, size: 17 }, 560, 14), pen.rtl ? width - 560 : 0);
  }
  const highlight: Highlight = (number, said, wide, gap) => {
    const big = text.fit(number, style("libre-franklin", 300, 38, pop, 1.3, -1), wide, [38, 32, 27, 22], 1);
    const quote = number === "" ? { ...body, size: 19, weight: 300 as const, color: pop } : body;
    const lines = said === "" ? [] : text.lines(said, quote, wide);
    const top = number === "" ? 0 : heightOf(big.lines) + 4;
    return { height: top + heightOf(lines), gap, draw: (x, y) => {
      if (number !== "") text.block(big.lines, big.style, x, y, wide, near);
      text.block(lines, quote, x, y + top, wide);
    } };
  };
  /** Name on the left, content beside it, a line above both. */
  const row = (name: string, content: Piece[], gap: number) => {
    const names = text.lines(name, strong, 150);
    const tall = heightOf(names);
    const all = heightWithGaps(content);
    const [first, ...rest] = all < tall + 1
      ? [{ ...together(content, 0), height: Math.max(all, tall), keep: false }]
      : content;
    const start: Piece = {
      ...first!, gap, height: first!.height + 17,
      draw: (x, y) => {
        doc.rect(pen.rtl ? x : x - 170, y, width, 1).fill(c.ink);
        text.block(names, strong, pen.rtl ? x + inner + 20 : x - 170, y + 17, 150, near);
        first!.draw(x, y + 17);
      },
    };
    // a name of several lines needs as much room as it is high
    if (rest.length > 0 && first!.height < tall) start.keep = true;
    flow.add([start, ...rest], pen.rtl ? 0 : 170);
  };
  let gap = 78;
  if (data.numbers.length > 0) {
    const label = { ...muted, size: 13 };
    const columns = perRow(data.numbers.length);
    const number = text.fitAll(data.numbers.map((pair) => pair.value), style("libre-franklin", 300, 32, pop, 1.4, -1), columnWidth(width, columns, 24), [32, 27, 23, 19]);
    flow.add(grid(pen, data.numbers, columns, width, 24, gap, (pair, _index, column) => {
      const value = { style: number, lines: text.lines(pair.value, number, column) };
      const names = text.lines(pair.label, label, column);
      return { height: heightOf(value.lines) + heightOf(names), draw: (x, y) => {
        text.block(names, label, x, y + text.block(value.lines, value.style, x, y, column, near), column, near);
      } };
    }));
    gap = 34;
  }
  if (data.details.length > 0) {
    flow.add(detailPieces(context, { ...muted, size: 13 }, strong, width, gap));
    gap = 34;
  }
  data.sections.forEach((section, index) => {
    const content = blockPieces(pen, section.blocks, look, inner, highlight);
    if (index === lastTable(data) && data.totals.length > 0) content.push(totalsPiece(pen, data.totals, look, inner, 22));
    row(section.heading, content, index === 0 ? gap : 26);
  });
  eachPage(doc, (page, total) => footer(context, { ...body, size: 12.5 }, 1063, 68, width, data.title, `${page} of ${total}`));
}

const LINES_ONLY = /^(?:items?|invoice items|line items|order items|products|details|\u0627\u0634\u06cc\u0627\u0621|\u062a\u0641\u0635\u06cc\u0644)$/iu;

export function cleanInvoice(context: Context): void {
  const { doc, pen, text, data, colors: c } = context;
  const [near, far] = pen.rtl ? ["right", "left"] as const : ["left", "right"] as const;
  const body = style("ibm-plex-sans", 400, 14.5, c.ink, 1.6);
  const strong = { ...body, weight: 600 as const };
  const muted = { ...body, color: c.muted };
  const label = { ...strong, size: 13, color: c.main };
  const width = 674;
  const look: Look = {
    body, strong, muted, colors: c, gap: 14, number: "circle",
    table: {
      head: { style: label, padX: 0, padY: 10, line: { width: 2, color: c.main } },
      cell: { style: body, padX: 0, padY: 13, line: c.line }, strong,
      total: { bg: c.soft, style: strong, line: c.main },
    },
  };
  const title = text.fit(data.title, style("ibm-plex-sans", 300, 50, c.main, 1.1, -1.5), 390, [50, 42, 34, 28], 2);
  // a date that is not among the details stands under the title
  const dated = data.date !== "" && !data.details.some((pair) => pair.value.includes(data.date));
  const said = joined(data.subtitle, dated ? data.date : "");
  const sub = { ...body, size: 16 };
  const subLines = said === "" ? [] : text.lines(said, sub, 390);
  const name = { ...strong, size: 19 };
  const names = data.business === "" ? [] : text.lines(data.business, name, 260);
  const info = data.businessInfo === "" ? [] : text.lines(data.businessInfo, body, 260);
  const left = heightOf(title.lines) + (subLines.length > 0 ? 12 + heightOf(subLines) : 0);
  const band = Math.max(150, 96 + Math.max(left, heightOf(names) + heightOf(info)));
  const flow = new Flow(doc, (page) => ({ x: 60, width, top: page === 1 ? band + 38 : 64, bottom: 1036 }), (page) => {
    doc.rect(0, 0, W, page === 1 ? band : 14).fill(c.soft);
    if (page > 1) return;
    const used = text.block(title.lines, title.style, pen.rtl ? W - 450 : 60, 54, 390, near);
    text.block(subLines, sub, pen.rtl ? W - 450 : 60, 66 + used, 390, near);
    const right = pen.rtl ? 60 : W - 320;
    text.block(info, body, right, 56 + text.block(names, name, right, 56, 260, far), 260, far);
  });
  flow.add(detailPieces(context, label, body, width, 0));
  const columns = perRow(data.numbers.length);
  const number = text.fitAll(["", ...data.numbers.map((pair) => pair.value)], style("ibm-plex-sans", 600, 24, c.ink, 1.4), columnWidth(width, columns, 14) - 32, [24, 20, 17, 15]);
  flow.add(grid(pen, data.numbers, columns, width, 14, data.details.length > 0 ? 30 : 0, (pair, _index, column) => {
    const lines = text.lines(pair.label, label, column - 32);
    const value = { style: number, lines: text.lines(pair.value, number, column - 32) };
    return { height: heightOf(lines) + heightOf(value.lines) + 30, draw: (x, y, height) => {
      doc.rect(x, y, column, height).fill(c.soft);
      text.block(value.lines, value.style, x + 16, y + 15 + text.block(lines, label, x + 16, y + 15, column - 32, near), column - 32, near);
    } };
  }));
  const heading = style("ibm-plex-sans", 600, 17, c.main, 1.5);
  const highlight: Highlight = (number, words, wide, gap) => sideNote(pen, number, words, look, wide, gap, c.main);
  const hasTable = data.sections.some((section) => section.blocks.some((block) => block.kind === "table"));
  let first = data.details.length === 0 && data.numbers.length === 0;
  data.sections.forEach((section, index) => {
    const gap = first ? 0 : 42;
    first = false;
    if (section.blocks[0]?.kind === "table" && LINES_ONLY.test(section.heading)) {
      // the table of an invoice needs no "Items" above it
      const [, ...pieces] = sectionPieces(context, section, look, heading, width, 0, 0, highlight);
      if (pieces[0] !== undefined) pieces[0] = { ...pieces[0], gap };
      flow.add(pieces);
      return;
    }
    const note = hasTable && index > lastTable(data) && section.blocks.every((block) => block.kind === "text" || block.kind === "list");
    if (!note) {
      flow.add(sectionPieces(context, section, look, heading, width, gap, 6, highlight));
      return;
    }
    const pieces = sectionPieces(context, section, look, strong, width - 22, index === lastTable(data) + 1 ? 54 : 26, 0, highlight);
    flow.add(pieces.map((piece): Piece => ({ ...piece, draw: (x, y) => {
      doc.rect(pen.rtl ? x + width - 4 : x, y, 4, piece.height + 0.3).fill(c.main);
      piece.draw(pen.rtl ? x : x + 22, y);
    } })));
  });
  eachPage(doc, (page, total) => {
    doc.rect(0, H - 52, W, 52).fill(c.soft);
    footer(context, { ...body, size: 13 }, H - 37, 60, width, data.business || data.title, `Page ${page} of ${total}`);
  });
}

export function handbook(context: Context): void {
  const { doc, pen, text, data, colors: c } = context;
  const near = pen.rtl ? "right" : "left";
  const body = style("dm-sans", 400, 14.5, c.ink, 1.6);
  const strong = { ...body, weight: 700 as const };
  const muted = { ...body, color: c.muted };
  const width = 446;
  const look: Look = {
    body, strong, muted, colors: c, gap: 12, number: "circle",
    table: {
      head: { style: { ...strong, size: 13.5, color: c.main }, padX: 0, padY: 8, line: { width: 2, color: c.main } },
      cell: { style: body, padX: 0, padY: 9, line: c.line }, strong: body,
      total: { style: strong, line: c.main }, lastStrong: true,
    },
  };
  const x = pen.rtl ? 52 : 296;
  const flow = new Flow(doc, () => ({ x, width, top: 62, bottom: 1040 }), () => {
    doc.rect(pen.rtl ? W - 252 : 0, 0, 252, H).fill(c.main);
  });
  const heading = style("fraunces", 600, 21, c.main, 1.45);
  const highlight: Highlight = (number, said, wide, gap) => sideNote(pen, number, said, look, wide, gap, c.accent);
  const first = new Map<number, number>();
  const mark = (section: number) => {
    if (!first.has(flow.page)) first.set(flow.page, section);
  };
  const boxed = (pieces: Piece[], gap: number): Piece => {
    const all = together(pieces, gap);
    return { gap, height: all.height + 44, draw: (left, y) => {
      doc.roundedRect(left, y, width, all.height + 44, 14).fill(c.soft);
      all.draw(left + 24, y + 22);
    } };
  };
  if (data.numbers.length > 0) {
    const label = { ...muted, size: 13 };
    const columns = data.numbers.length === 1 ? 1 : data.numbers.length === 3 ? 3 : 2;
    const number = text.fitAll(data.numbers.map((pair) => pair.value), style("fraunces", 600, 28, c.main, 1.3), columnWidth(width - 48, columns, 18), [28, 23, 19, 16]);
    flow.add([boxed(grid(pen, data.numbers, columns, width - 48, 18, 0, (pair, _index, column) => {
      const value = { style: number, lines: text.lines(pair.value, number, column) };
      const lines = text.lines(pair.label, label, column);
      return { height: heightOf(value.lines) + heightOf(lines), draw: (left, y) => {
        text.block(lines, label, left, y + text.block(value.lines, value.style, left, y, column, near), column, near);
      } };
    }), 0)]);
  }
  flow.add(detailPieces(context, { ...muted, size: 13 }, strong, width, data.numbers.length > 0 ? 24 : 0));
  data.sections.forEach((section, index) => {
    const only = section.blocks.length === 1 ? section.blocks[0] : undefined;
    const gap = index === 0 && data.numbers.length === 0 && data.details.length === 0 ? 0 : 24;
    if (only?.kind === "list" && only.numbered) {
      const box = boxed(sectionPieces(context, section, look, heading, width - 48, 0, 8, highlight), gap);
      if (box.height < 560) {
        flow.add([box], 0, () => mark(index));
        return;
      }
    }
    if (index > 0 && index === data.sections.length - 1 && only?.kind === "text" && data.totals.length === 0) {
      const all = together(sectionPieces(context, section, look, heading, width - 25, 0, 4, highlight), gap);
      if (all.height < 260) {
        flow.add([{ ...all, draw: (left, y) => {
          doc.rect(pen.rtl ? left + width - 5 : left, y, 5, all.height).fill(c.accent);
          all.draw(pen.rtl ? left : left + 25, y);
        } }], 0, () => mark(index));
        return;
      }
    }
    flow.add(sectionPieces(context, section, look, heading, width, gap, 4, highlight), 0, () => mark(index));
  });
  const title = text.fit(data.title, style("fraunces", 600, 44, "#ffffff", 1.08, -0.8), 184, [44, 37, 31, 26, 22, 19], 5);
  const smallTitle = text.fit(data.title, { ...title.style, leading: 1.2 }, 184, [Math.min(24, title.style.size), 19], 4);
  const under = [data.subtitle, data.date].filter((part) => part !== "").join("\n");
  const small = style("dm-sans", 400, 15, c.onMain, 1.45);
  let current = 0;
  eachPage(doc, (page, total) => {
    const left = pen.rtl ? W - 218 : 34;
    const shown = page === 1 ? title : smallTitle;
    let y = 58 + text.block(shown.lines, shown.style, left, 58, 184, near);
    if (under !== "" && page === 1) y += 18 + text.block(text.lines(under, small, 184), small, left, y + 18, 184, near);
    y += page === 1 ? 64 : 34;
    // the sections, with the first one of this page marked; a long list
    // starts where the reader is
    current = first.get(page) ?? current;
    const rows = data.sections.map((section, index) => {
      const used = index === current ? { ...small, weight: 700 as const, color: "#ffffff" } : small;
      const lines = text.lines(section.heading, used, 184);
      return { used, lines, height: heightOf(lines) + 19 };
    });
    const room = 1046 - y;
    const last = Math.min(current + 2, rows.length - 1);
    let from = 0;
    while (from < current && rows.slice(from, last + 1).reduce((sum, item) => sum + item.height, 0) > room) from += 1;
    for (const item of rows.slice(from)) {
      if (y + item.height > 1046) break;
      doc.rect(left, y, 184, 1).fill(c.main2);
      text.block(item.lines, item.used, left, y + 10, 184, near);
      y += item.height;
    }
    footer(context, { ...body, size: 13, color: c.muted }, 1064, x, width, data.business || data.title, `${page} / ${total}`);
  });
}
