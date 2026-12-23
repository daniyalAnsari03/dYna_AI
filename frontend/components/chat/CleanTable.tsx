"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import { imageUrls } from "@/lib/imageUrl";
import type { Gallery } from "@/lib/sidePanel";
import {
  cellText,
  deskTrack,
  phoneColumns,
  shortId,
  type CardRow,
  type TableView,
  type Track,
  type ViewColumn,
} from "@/lib/tableView";
import ViewImageButton from "./ViewImageButton";

const GAP = 18;
const PHONE_GAP = 14;

type Images = Map<string, { gallery: Gallery; at: { index: number; count: number }[] }>;

/** The images of each image column, ready to open beside the chat. */
function galleries(id: string, group: string, columns: ViewColumn[], rows: readonly CardRow[]): Images {
  const result: Images = new Map();
  const main = columns.find((column) => column.role === "main");
  for (const column of columns) {
    if (column.role !== "image") continue;
    const images: { url: string; name: string }[] = [];
    const at = rows.map((row) => {
      const urls = imageUrls(row[column.key], column.key) ?? [];
      const index = images.length;
      const name = main === undefined ? column.label : cellText(row[main.key], main);
      images.push(...urls.map((url) => ({ url, name: name === "—" ? column.label : name })));
      return { index, count: urls.length };
    });
    result.set(column.key, { gallery: { key: `${id}:${column.key}`, group, images }, at });
  }
  return result;
}

/** Which columns had nothing to show. */
export function EmptyNote({ names, rows }: { names: readonly string[]; rows: number }) {
  if (names.length === 0) return null;
  return (
    <p className="border-t border-row-line px-[18px] py-2.5 text-[12px] text-text-secondary [overflow-wrap:anywhere] max-lg:px-[15px]">
      {rows === 1 ? "Empty" : "Empty in all rows"}: {names.join(", ")}
    </p>
  );
}

type CleanTableProps = {
  /** stays the same when the card is drawn again */
  id: string;
  /** what the rows are, for example "Categories" */
  group: string;
  view: TableView;
  rows: readonly CardRow[];
  delay: (row: number) => number | null;
};

const ROW =
  "grid items-center gap-x-[18px] px-[18px] [grid-template-columns:var(--cols)] max-lg:gap-x-[14px] max-lg:px-[15px] max-lg:[grid-template-columns:var(--m-cols)]";

function entranceOf(seconds: number | null): { className: string; style: CSSProperties } {
  return seconds === null
    ? { className: "", style: {} }
    : { className: "ui-row-in", style: { animationDelay: `${seconds.toFixed(2)}s` } };
}

/** One row reads as a list of names and values, several rows as a table. */
export default function CleanTable(props: CleanTableProps) {
  const { id, group, view, rows } = props;
  const images = useMemo(() => galleries(id, group, view.columns, rows), [group, id, rows, view.columns]);
  const value = (column: ViewColumn, position: number, whole: boolean): ReactNode => {
    const found = images.get(column.key);
    const at = found?.at[position];
    if (found !== undefined && at !== undefined && at.count > 0) {
      return <ViewImageButton gallery={found.gallery} index={at.index} count={at.count} />;
    }
    const text = cellText(rows[position][column.key], column);
    if (column.role === "id" && !whole) return <span title={text} className="whitespace-nowrap">{shortId(text)}</span>;
    if (whole || text.length <= 28) return text;
    return (
      <span title={text} className="line-clamp-3 max-lg:line-clamp-2">
        {text}
      </span>
    );
  };
  return (
    <>
      {rows.length === 1 ? <RowList {...props} value={value} /> : <RowTable {...props} value={value} />}
      <EmptyNote names={view.empty} rows={rows.length} />
    </>
  );
}

type BodyProps = CleanTableProps & {
  value: (column: ViewColumn, position: number, whole: boolean) => ReactNode;
};

function RowList({ view, delay, value }: BodyProps) {
  return (
    <dl>
      {view.columns.map((column, index) => {
        const entrance = entranceOf(delay(Math.min(index, 1)));
        return (
          <div
            key={column.key}
            className={`grid grid-cols-[120px_minmax(0,1fr)] px-[18px] py-[11px] text-[14px] leading-[1.5] max-lg:block max-lg:px-[15px] max-lg:py-2.5 max-lg:leading-[1.45] ${index > 0 ? "border-t border-row-line" : ""} ${entrance.className}`}
            style={entrance.style}
          >
            <dt className="pr-3 text-text-secondary [overflow-wrap:anywhere] max-lg:mb-0.5 max-lg:pr-0 max-lg:text-[12px]">
              {column.label}
            </dt>
            <dd
              className={`min-w-0 whitespace-pre-line [overflow-wrap:anywhere] ${
                column.role === "main" ? "font-medium" : column.role === "id" ? "text-text-secondary max-lg:text-text" : ""
              }`}
            >
              {value(column, 0, true)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function widthOf(tracks: readonly Track[], gap: number, edge: number): number {
  return tracks.reduce((sum, track) => sum + track.min, 0) + gap * Math.max(0, tracks.length - 1) + 2 * edge;
}

/** Marks the box while more columns wait on the right, for the soft edge on phones. */
function useMoreRight() {
  const box = useRef<HTMLDivElement>(null);
  const mark = useCallback(() => {
    const element = box.current;
    if (element === null) return;
    element.dataset.more = String(element.scrollWidth - element.clientWidth - element.scrollLeft > 2);
  }, []);
  useEffect(() => {
    const element = box.current;
    if (element === null) return;
    mark();
    const observer = new ResizeObserver(mark);
    observer.observe(element);
    if (element.firstElementChild !== null) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, [mark]);
  return { box, mark };
}

/** On phones the whole table slides as one piece; the page behind it stays. */
const SLIDER =
  "chat-scrollbar overflow-x-auto max-lg:overflow-y-hidden max-lg:overscroll-x-contain max-lg:![scrollbar-width:none] max-lg:[&::-webkit-scrollbar]:!hidden " +
  "max-lg:data-[more=true]:[mask-image:linear-gradient(to_right,#000_calc(100%-22px),transparent)]";

function RowTable({ view, rows, delay, value }: BodyProps) {
  const { columns } = view;
  const { box, mark } = useMoreRight();
  const desk = columns.map((column) => deskTrack(column, rows));
  const phone = phoneColumns(columns, rows);
  const inPlace = [...phone].sort((a, b) => a.at - b.at);
  const vars = {
    "--cols": desk.map((track) => track.css).join(" "),
    "--m-cols": inPlace.map((track) => track.css).join(" "),
  };
  const right = (column: ViewColumn) => column.kind === "number" && column.role === "plain";
  const place = (index: number) => ({ "--at": phone[index].at }) as CSSProperties;
  const head = entranceOf(delay(0));
  return (
    <div ref={box} onScroll={mark} className={SLIDER}>
      <table
        className="block w-full min-w-[var(--min)] text-left max-lg:min-w-[var(--m-min)]"
        style={{ "--min": `${widthOf(desk, GAP, 18)}px`, "--m-min": `${widthOf(phone, PHONE_GAP, 15)}px` } as CSSProperties}
      >
        <thead className="block">
          <tr
            className={`${ROW} h-[35px] border-b border-card-line bg-card-strip text-[12px] text-text-secondary ${head.className}`}
            style={{ ...vars, ...head.style } as CSSProperties}
          >
            {columns.map((column, index) => (
              <th
                key={column.key}
                scope="col"
                className={`min-w-0 truncate font-normal max-lg:[order:var(--at)] ${right(column) ? "text-right" : ""}`}
                style={place(index)}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="block">
          {rows.map((_, position) => {
            const entrance = entranceOf(delay(position + 1));
            return (
              <tr
                key={position}
                className={`${ROW} min-h-[46px] text-[14px] max-lg:text-[13px] ${position > 0 ? "border-t border-row-line" : ""} ${entrance.className}`}
                style={{ ...vars, ...entrance.style } as CSSProperties}
              >
                {columns.map((column, index) => (
                  <Fragment key={column.key}>
                    <td className={cellClass(column, index, phone[index].long, right(column))} style={place(index)}>
                      {value(column, position, false)}
                    </td>
                  </Fragment>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function cellClass(column: ViewColumn, index: number, long: boolean, right: boolean): string {
  const text =
    index === 0
      ? "font-medium max-lg:text-[14px] max-lg:leading-[1.3]"
      : `text-text-secondary ${column.role === "id" ? "text-[13px]" : ""} ${long ? "max-lg:leading-[1.35]" : column.role === "image" ? "" : "max-lg:truncate"}`;
  const wrap = column.role === "main" || (column.kind === "text" && column.role !== "image") ? "" : "whitespace-nowrap";
  return `min-w-0 py-2 [overflow-wrap:anywhere] max-lg:[order:var(--at)] ${text} ${right ? "text-right" : ""} ${wrap}`;
}
