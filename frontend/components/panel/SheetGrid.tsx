"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { cellCss, edges, letterOf, placeCells, rowAt, textCss, type PlacedCell, type SheetData } from "@/lib/sheetPreview";

export const SHEET_FONT = "font-[Calibri,Carlito,'Segoe_UI',sans-serif]";
const BLANK_ROW = 20;
const BLANK_COLUMN = 64;
const HEAD = 26;
const SIDE = 34;

/** Cells at their place in the sheet; the box around them starts at row `from`. */
export function Cells({ cells, sheet, lefts, tops, offset, zoom }: {
  cells: readonly PlacedCell[];
  sheet: SheetData;
  lefts: readonly number[];
  tops: readonly number[];
  offset: number;
  zoom: number;
}) {
  return cells.map((cell) => {
    const left = lefts[cell.column];
    const width = lefts[cell.toColumn + 1] - left;
    const height = tops[cell.toRow + 1] - tops[cell.row];
    return (
      <div
        key={cell.key}
        className="absolute"
        style={{ insetInlineStart: left, top: tops[cell.row] - offset, width, height, ...cellCss(cell.style, zoom) }}
      >
        {cell.bar !== null && sheet.bar !== null && (
          <span className="absolute" style={{ insetBlock: "12%", insetInlineStart: 0, width: `${cell.bar * 100}%`, background: sheet.bar }} />
        )}
        {cell.text !== "" && (
          <span
            className={`absolute inset-y-0 flex leading-[1.3] ${cell.textTo > cell.toColumn ? "z-[1]" : ""} overflow-hidden`}
            style={{ insetInlineStart: 0, width: lefts[cell.textTo + 1] - left, ...textCss(cell.style, zoom) }}
          >
            <span className={cell.style.wrap ? "min-w-0 [overflow-wrap:anywhere]" : ""}>{cell.text}</span>
          </span>
        )}
      </div>
    );
  });
}

/** A sheet like Excel shows it. Only the rows in view are drawn. */
export default function SheetGrid({ sheet, phone }: { sheet: SheetData; phone: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ width: 0, height: 0, top: 0 });

  useLayoutEffect(() => {
    const node = box.current;
    if (node === null) return;
    const read = () => setView((old) => {
      const next = { width: node.clientWidth, height: node.clientHeight, top: node.scrollTop };
      return old.width === next.width && old.height === next.height && Math.abs(old.top - next.top) < 40 ? old : next;
    });
    read();
    const observer = new ResizeObserver(read);
    observer.observe(node);
    node.addEventListener("scroll", read, { passive: true });
    return () => {
      observer.disconnect();
      node.removeEventListener("scroll", read);
    };
  }, []);

  const own = sheet.columns.reduce((sum, width) => sum + width, 0);
  const zoom = phone ? 0.84 : Math.min(1, Math.max(0.72, view.width > 0 ? (view.width - SIDE) / own : 1));
  const { lefts, tops, columns, rows } = useMemo(() => {
    const wide = sheet.columns.map((width) => width * zoom);
    const high = sheet.rows.map((row) => row.height * zoom);
    let sum = wide.reduce((all, width) => all + width, 0);
    while (sum + SIDE < view.width - 1 && wide.length < 200) {
      const width = BLANK_COLUMN * zoom;
      wide.push(width);
      sum += width;
    }
    sum = high.reduce((all, height) => all + height, 0);
    while (sum + HEAD < view.height + 1 && high.length < 5000 + sheet.rows.length) {
      high.push(BLANK_ROW * zoom);
      sum += BLANK_ROW * zoom;
    }
    return { lefts: edges(wide), tops: edges(high), columns: wide.length, rows: high.length };
  }, [sheet, zoom, view.width, view.height]);

  // the rows above the data stay in view when they leave enough room for it
  const frozen = tops[sheet.frozen.rows] !== undefined && tops[sheet.frozen.rows] < view.height * 0.45 ? sheet.frozen.rows : 0;
  const from = Math.max(frozen, rowAt(tops, view.top) - 6);
  const to = Math.min(rows - 1, rowAt(tops, view.top + view.height) + 6);
  const fixed = useMemo(() => placeCells(sheet, 0, frozen - 1), [sheet, frozen]);
  const cells = useMemo(() => placeCells(sheet, from, to), [sheet, from, to]);
  const wide = lefts[columns];
  const line = sheet.grid ? "linear-gradient(#d9d9d9,#d9d9d9)" : undefined;

  const numbers = (first: number, last: number, offset: number) => (
    <div className="sticky start-0 z-[3] h-full bg-[#f1f1f1]" style={{ width: SIDE }}>
      {Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => first + index).map((row) => {
        const height = tops[row + 1] - tops[row];
        return (
          <span
            key={row}
            className="absolute inset-x-0 grid place-items-center overflow-hidden border-b border-e border-[#d5d5d5] text-[11px] text-[#666]"
            style={{ top: tops[row] - offset, height }}
          >
            {height >= 11 ? row + 1 : ""}
          </span>
        );
      })}
    </div>
  );
  const grid = (first: number, last: number, offset: number) =>
    line !== undefined && (
      <div aria-hidden="true">
        {Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => (
          <i key={index} className="absolute inset-x-0 h-px bg-[#dcdcdc]" style={{ top: tops[first + index + 1] - offset - 1 }} />
        ))}
        {lefts.slice(1).map((left, index) => (
          <i key={index} className="absolute inset-y-0 w-px bg-[#dcdcdc]" style={{ insetInlineStart: left - 1 }} />
        ))}
      </div>
    );

  return (
    <div
      ref={box}
      dir={sheet.rtl ? "rtl" : "ltr"}
      tabIndex={0}
      style={{ background: sheet.page ?? "#fff" }}
      className={`chat-scrollbar relative min-h-0 flex-1 overflow-auto text-[#222] outline-none [color-scheme:light] ${SHEET_FONT}`}
    >
      <div className="relative" style={{ width: SIDE + wide, height: HEAD + tops[rows] }}>
        <div className="sticky top-0 z-[6] flex border-b border-[#cfcfcf] bg-[#f1f1f1] text-[12px] text-[#666]" style={{ height: HEAD }}>
          <span className="sticky start-0 z-[1] shrink-0 border-e border-[#cfcfcf] bg-[#f1f1f1]" style={{ width: SIDE }} />
          {Array.from({ length: columns }, (_, column) => (
            <span
              key={column}
              className="grid shrink-0 place-items-center overflow-hidden border-e border-[#cfcfcf]"
              style={{ width: lefts[column + 1] - lefts[column] }}
            >
              {letterOf(column)}
            </span>
          ))}
        </div>
        {frozen > 0 && (
          <div className="sticky z-[5]" style={{ top: HEAD, height: tops[frozen], background: sheet.page ?? "#fff" }}>
            {numbers(0, frozen - 1, 0)}
            <div className="absolute inset-y-0 overflow-hidden" style={{ insetInlineStart: SIDE, width: wide }}>
              {grid(0, frozen - 1, 0)}
              <Cells cells={fixed} sheet={sheet} lefts={lefts} tops={tops} offset={0} zoom={zoom} />
            </div>
          </div>
        )}
        <div className="absolute inset-x-0" style={{ top: HEAD + tops[from], height: tops[to + 1] - tops[from] }}>
          {numbers(from, to, tops[from])}
          <div className="absolute inset-y-0 overflow-hidden" style={{ insetInlineStart: SIDE, width: wide }}>
            {grid(from, to, tops[from])}
            <Cells cells={cells} sheet={sheet} lefts={lefts} tops={tops} offset={tops[from]} zoom={zoom} />
          </div>
        </div>
      </div>
    </div>
  );
}
