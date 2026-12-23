import { sideNote, textPieces, together, type Highlight, type Look, type Piece } from "./blocks.js";
import {
  beside, columnWidth, detailPieces, eachPage, Flow, footer, grid, groups, H, joined, perRow, sectionPieces, style, W,
  type Context,
} from "./page.js";
import { heightOf } from "./text.js";

/** The designs Navy Report, Editorial and Bold Cover. */

export function navyReport(context: Context): void {
  const { doc, pen, text, data, colors: c } = context;
  const near = pen.rtl ? "right" : "left";
  const body = style("manrope", 400, 14.5, c.ink, 1.6);
  const strong = { ...body, weight: 600 as const };
  const muted = { ...body, color: c.muted };
  const look: Look = {
    body, strong, muted, colors: c, gap: 14, number: "circle",
    table: {
      head: { bg: c.main, style: { ...strong, size: 13, color: "#ffffff" }, padX: 14, padY: 10 },
      cell: { style: body, padX: 14, padY: 10, line: c.line }, strong, stripe: c.stripe,
      total: { bg: c.accentSoft, style: { ...strong, weight: 700, color: c.accentInk }, line: c.accent },
    },
  };
  const x = pen.rtl ? 62 : 84;
  const flow = new Flow(doc, (page) => ({ x, width: 648, top: page === 1 ? 62 : 56, bottom: 1046 }), (page) => {
    doc.rect(pen.rtl ? W - 26 : 0, 0, 26, H).fill(c.main);
    doc.rect(pen.rtl ? W - 32 : 26, 0, 6, page === 1 ? 236 : 90).fill(c.accent);
  });
  const title = text.fit(data.title, style("manrope", 700, 40, c.main, 1.15, -0.8), 648, [40, 34, 29, 25], 3);
  flow.add(textPieces(pen, data.title, title.style, 648, 0));
  const under = joined(data.subtitle, data.date);
  if (under !== "") flow.add(textPieces(pen, under, style("manrope", 400, 17, c.muted, 1.5), 648, 8));
  flow.add(detailPieces(context, { ...muted, size: 13 }, strong, 648, 26));
  const values = data.numbers.map((pair) => pair.value);
  const columns = perRow(values.length);
  const sized = text.fitAll(values, style("manrope", 700, 27, c.main, 1.5, -0.5), columnWidth(648, columns, 14) - 36, [27, 23, 20, 17, 15]);
  flow.add(grid(pen, data.numbers, columns, 648, 14, 34, (pair, index, width) => {
    const looks = [[c.main, "#ffffff", c.onMain], [c.soft, c.main, c.muted], [c.accentSoft, c.accentInk, c.accentInk]] as const;
    const [back, strongInk, quiet] = looks[index % 3]!;
    const small = style("manrope", 400, 13, quiet, 1.6);
    const names = text.lines(pair.label, small, width - 36);
    const number = { ...sized, color: strongInk };
    const value = { style: number, lines: text.lines(pair.value, number, width - 36) };
    return {
      height: 37 + heightOf(names) + heightOf(value.lines),
      draw: (left, y, height) => {
        doc.roundedRect(left, y, width, height, 8).fill(back);
        const used = text.block(names, small, left + 18, y + 17, width - 36, near);
        text.block(value.lines, value.style, left + 18, y + 20 + used, width - 36, near);
      },
    };
  }));
  const heading = style("manrope", 700, 19, c.main, 1.5);
  const highlight: Highlight = (number, said, width, gap) => sideNote(pen, number, said, look, width, gap, c.accent);
  for (const section of data.sections) flow.add(sectionPieces(context, section, look, heading, 648, 30, 10, highlight));
  eachPage(doc, (page, total) => {
    doc.rect(x, 1066, 648, 1).fill(c.line);
    footer(context, style("manrope", 400, 12, c.muted, 1.6), 1078, x, 648, data.business || data.title, `Page ${page} of ${total}`);
  });
}

export function editorial(context: Context): void {
  const { doc, pen, text, data, colors: c } = context;
  const near = pen.rtl ? "right" : "left";
  const body = style("source-serif-4", 400, 15.5, c.ink, 1.6);
  const strong = { ...body, weight: 600 as const };
  const muted = { ...body, color: c.muted };
  const width = 666;
  const look: Look = {
    body, strong, muted, colors: c, gap: 14, number: "plain",
    table: {
      head: { style: strong, padX: 0, padY: 9, line: { width: 2, color: c.ink } },
      cell: { style: body, padX: 0, padY: 9, line: c.line }, strong: body,
      total: { style: strong, line: c.ink },
    },
  };
  const flow = new Flow(doc, (page) => ({ x: 64, width, top: page === 1 ? 58 : 64, bottom: 1044 }), () => {
    doc.rect(0, 0, W, H).fill(c.paper);
  });
  const small = { ...body, size: 14 };
  if (data.business !== "" || data.date !== "") {
    const right = text.lines(data.date, small, 260)[0]!;
    const left = text.lines(data.business, small, width - right.width - 30);
    text.block(left, small, 64, 58, width, near);
    text.draw(right, small, 64, 58, width, pen.rtl ? "left" : "right");
    const height = Math.max(heightOf(left), right.height);
    doc.rect(64, 70 + height, width, 1).fill(c.ink);
    flow.skip(height + 57);
  } else {
    doc.rect(64, 72, width, 1).fill(c.ink);
    flow.skip(56);
  }
  const title = text.fit(data.title, style("source-serif-4", 500, 62, c.ink, 1.04, -1.8), width, [62, 52, 44, 37, 31], 2);
  flow.add(textPieces(pen, data.title, title.style, width, 0));
  if (data.subtitle !== "") {
    flow.add(textPieces(pen, data.subtitle, style("source-serif-4", 400, 21, c.muted, 1.45), 560, 22), pen.rtl ? width - 560 : 0);
  }
  flow.add(detailPieces(context, { ...muted, size: 14 }, strong, width, 30));
  if (data.numbers.length > 0) {
    const label = { ...muted, size: 14 };
    const columns = perRow(data.numbers.length);
    const number = text.fitAll(data.numbers.map((pair) => pair.value), style("source-serif-4", 500, 38, c.main, 1.25, -1), columnWidth(width, columns, 24), [38, 32, 27, 22, 18]);
    const box = together(grid(pen, data.numbers, perRow(data.numbers.length), width, 24, 0, (pair, _index, column) => {
      const value = { style: number, lines: text.lines(pair.value, number, column) };
      const names = text.lines(pair.label, label, column);
      return {
        height: heightOf(value.lines) + heightOf(names),
        draw: (x, y) => { text.block(names, label, x, y + text.block(value.lines, value.style, x, y, column, near), column, near); },
      };
    }), 0);
    flow.add([{ gap: 34, height: box.height + 34, draw: (x, y) => {
      doc.rect(x, y, width, 1).fill(c.ink);
      box.draw(x, y + 16);
      doc.rect(x, y + box.height + 33, width, 1).fill(c.ink);
    } }]);
  }
  const heading = style("source-serif-4", 600, 21, c.ink, 1.45);
  const highlight: Highlight = (number, said, wide, gap) => {
    const numberWide = number === "" ? 0 : said === "" ? wide - 68 : Math.min(230, wide * 0.4);
    const value = text.fit(number, style("source-serif-4", 500, 84, c.onMain, 1.05, -4), Math.max(numberWide, 1), [84, 66, 52, 42, 34, 26], 1);
    const quote = style("source-serif-4", 400, 20, c.onMain, 1.4);
    const rest = wide - 68 - (numberWide > 0 ? numberWide + 30 : 0);
    const lines = said === "" ? [] : text.lines(said, quote, rest);
    const height = Math.max(number === "" ? 0 : heightOf(value.lines), heightOf(lines)) + 56;
    return {
      height, gap: gap === 0 ? 0 : gap + 12,
      draw: (x, y) => {
        doc.rect(x, y, wide, height).fill(c.main);
        if (number !== "") {
          text.block(value.lines, value.style, pen.rtl ? x + wide - 34 - numberWide : x + 34, y + (height - heightOf(value.lines)) / 2, numberWide, near);
        }
        text.block(lines, quote, pen.rtl ? x + 34 : x + wide - 34 - rest, y + (height - heightOf(lines)) / 2, rest);
      },
    };
  };
  groups(context, look, 314, 190).forEach((group, index) => {
    const gap = index === 0 ? 40 : 34;
    if (group.length === 1) {
      flow.add(sectionPieces(context, group[0]!, look, heading, width, gap, 8, highlight));
      return;
    }
    const columns = group.map((section) => together(sectionPieces(context, section, look, heading, 314, 0, 8, highlight), 0));
    flow.add([beside(pen, columns, width, 38, gap)]);
  });
  eachPage(doc, (page) => footer(context, { ...small, color: c.muted }, 1062, 64, width, data.title, String(page)));
}

export function boldCover(context: Context): void {
  const { doc, pen, text, data, colors: c } = context;
  const near = pen.rtl ? "right" : "left";
  const body = style("space-grotesk", 400, 14.5, c.ink, 1.6);
  const strong = { ...body, weight: 600 as const };
  const muted = { ...body, color: c.muted };
  const width = 682;
  const look: Look = {
    body, strong, muted, colors: c, gap: 14, number: "circle",
    table: {
      head: { bg: c.soft, style: { ...strong, size: 13.5, color: c.main }, padX: 14, padY: 10, line: { width: 2, color: c.main } },
      cell: { style: body, padX: 14, padY: 10, line: c.line }, strong,
      total: { bg: c.accentSoft, style: { ...strong, weight: 700, color: c.accentInk }, line: c.main },
    },
  };
  const under = joined(data.subtitle, data.date);
  const sub = style("space-grotesk", 400, 19, c.onMain, 1.5);
  const subLines = under === "" ? [] : text.lines(under, sub, 620);
  const base = style("space-grotesk", 600, 78, "#ffffff", 0.98, -3);
  let title = text.fit(data.title, base, 460, [78, 66], 2);
  // more lines reach the shapes at the top, so they stay beside them
  if (title.lines.length > 2 || title.lines.some((line) => line.width > 480)) {
    title = text.fit(data.title, { ...base, leading: 1.04 }, 480, [56, 46, 38, 31], 5);
  }
  const titleHeight = heightOf(title.lines);
  const below = heightOf(subLines);
  const cover = Math.max(500, 130 + titleHeight + 37 + below + 40);
  const titleTop = Math.max(130, cover - 96 - titleHeight - 37 - Math.max(0, below - 29));

  const label = body;
  const columns = perRow(data.numbers.length);
  const number = text.fitAll(["", ...data.numbers.map((pair) => pair.value)], style("space-grotesk", 600, 34, c.ink, 1.45, -1), columnWidth(width - 56, columns, 20), [34, 28, 24, 20, 17]);
  const numberRows = data.numbers.length === 0 ? null : together(grid(pen, data.numbers, perRow(data.numbers.length), width - 56, 20, 0, (pair, _index, column) => {
    const value = { style: number, lines: text.lines(pair.value, number, column) };
    const names = text.lines(pair.label, label, column);
    return {
      height: heightOf(value.lines) + heightOf(names),
      draw: (x, y) => { text.block(names, label, x, y + text.block(value.lines, value.style, x, y, column, near), column, near); },
    };
  }), 0);
  // key numbers stand at the bottom of the first page
  const numbersTop = 1004 - (numberRows === null ? 0 : numberRows.height + 48);
  const flow = new Flow(doc, (page) => ({
    x: 56, width, top: page === 1 ? cover + 48 : 66, bottom: page === 1 && numberRows !== null ? numbersTop - 28 : 1044,
  }), (page) => {
    if (page > 1) {
      doc.rect(0, 0, W, 14).fill(c.main);
      doc.rect(pen.rtl ? 0 : W - 120, 0, 120, 14).fill(c.accent);
      return;
    }
    doc.save().rect(0, 0, W, cover).clip();
    doc.rect(0, 0, W, cover).fill(c.main);
    const flip = (x: number) => (pen.rtl ? W - x : x);
    doc.circle(flip(W - 75), 75, 165).fill(c.accent);
    doc.circle(flip(W - 169), 215, 65).fill(c.main2);
    doc.restore();
    const name = { ...sub, size: 16 };
    if (data.business !== "") text.block(text.lines(data.business, name, 440), name, pen.rtl ? W - 496 : 56, 56, 440, near);
    text.block(title.lines, title.style, pen.rtl ? W - 672 : 52, titleTop, 620, near);
    text.block(subLines, sub, pen.rtl ? W - 676 : 56, titleTop + titleHeight + 37, 620, near);
    if (numberRows !== null) {
      doc.roundedRect(56, numbersTop, width, numberRows.height + 48, 14).fill(c.accentSoft);
      numberRows.draw(84, numbersTop + 24);
    }
  });
  const heading = style("space-grotesk", 600, 21, c.ink, 1.45);
  const highlight: Highlight = (number, said, wide, gap) => {
    const big = text.fit(number, style("space-grotesk", 600, 44, "#ffffff", 1.2, -1.5), wide - 56, [44, 36, 28, 22], 1);
    const quote = style("space-grotesk", 500, 18, c.onMain, 1.5);
    const lines = said === "" ? [] : text.lines(said, quote, wide - 56);
    const height = (number === "" ? 0 : heightOf(big.lines)) + heightOf(lines) + 48;
    return { height, gap, draw: (x, y) => {
      doc.roundedRect(x, y, wide, height, 14).fill(c.main);
      const used = number === "" ? 0 : text.block(big.lines, big.style, x + 28, y + 24, wide - 56, near);
      text.block(lines, quote, x + 28, y + 24 + used, wide - 56);
    } };
  };
  const barred = (pieces: Piece[], wide: number, gap: number): Piece[] => {
    const [first, ...rest] = pieces;
    if (first === undefined) return [];
    return [{ ...first, gap, height: first.height + 18, draw: (x, y) => {
      doc.rect(x, y, wide, 4).fill(c.main);
      first.draw(x, y + 18);
    } }, ...rest];
  };
  flow.add(detailPieces(context, muted, strong, width, 0));
  groups(context, look, 319, 190).forEach((group, index) => {
    const gap = index === 0 && data.details.length === 0 ? 0 : 36;
    if (group.length === 1) {
      flow.add(barred(sectionPieces(context, group[0]!, look, heading, width, 0, 6, highlight), width, gap));
      return;
    }
    const columns = group.map((section) => together(barred(sectionPieces(context, section, look, heading, 319, 0, 6, highlight), 319, 0), 0));
    flow.add([beside(pen, columns, width, 44, gap)]);
  });
  eachPage(doc, (page, total) => footer(context, { ...body, size: 13 }, 1064, 56, width, data.title, `${page} / ${total}`));
}
