"use client";

import { Fragment, useMemo, type CSSProperties } from "react";
import { columnLabel, formatCardValue, tableView, type CardColumn } from "@/lib/tableView";
import { calledTable } from "@/lib/toolSteps";
import type { ToolCall } from "@/lib/types";
import CardHead, { CARD_BOX } from "./CardHead";
import CleanTable, { EmptyNote } from "./CleanTable";

export { columnLabel, formatCardValue };

/**
 * Numbers and tables the database tools returned, shown above the answer.
 * They are drawn from the saved tool result, never from the model's text.
 */

type StatCard = { kind: "stat"; title: string; value: unknown };
type TableCard = {
  kind: "table";
  title: string;
  columns: CardColumn[];
  rows: Record<string, unknown>[];
  more: boolean;
  /** the first call that gave these rows, and the table they are from */
  id?: string;
  table?: string;
};
export type DataCard = StatCard | TableCard;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asCard(value: unknown): DataCard | null {
  if (!isRecord(value) || typeof value.title !== "string") return null;
  if (value.kind === "stat") return { kind: "stat", title: value.title, value: value.value };
  if (value.kind !== "table" || !Array.isArray(value.columns) || !Array.isArray(value.rows)) return null;
  const columns = value.columns.filter(isRecord).flatMap((column): CardColumn[] =>
    typeof column.key === "string"
      ? [{ key: column.key, kind: (["number", "date", "boolean"].includes(String(column.kind)) ? column.kind : "text") as CardColumn["kind"] }]
      : [],
  );
  const rows = value.rows.filter(isRecord);
  return columns.length === 0 ? null : { kind: "table", title: value.title, columns, rows, more: value.more === true };
}

/** The column that tells the rows of two lists apart, when every row has its own value there. */
function rowKey(one: TableCard, two: TableCard): string | null {
  const unique = (card: TableCard, key: string) => {
    const values = card.rows.map((row) => row[key]);
    return values.every((value) => value !== null && value !== undefined && value !== "") && new Set(values.map(String)).size === values.length;
  };
  const both = (key: string) => [one, two].every((card) => card.columns.some((column) => column.key === key) && unique(card, key));
  if (both("id")) return "id";
  const first = one.columns[0].key;
  return first === two.columns[0].key && both(first) ? first : null;
}

/**
 * Adds a list to one that is there already: its next page, or more columns of
 * the same rows. False when it is a list of its own.
 */
function joined(card: TableCard & { titles: Set<string> }, found: TableCard, table: string | null, whole: boolean): boolean {
  const sameTitle = card.titles.has(found.title);
  if (!sameTitle && (table === null || card.table !== table)) return false;
  const added = found.columns.filter((column) => !card.columns.some((item) => item.key === column.key));
  const key = rowKey(card, found);
  const more = key === null ? null : new Map(found.rows.map((row) => [String(row[key]), row]));
  const known = key !== null && more !== null && more.size > 0 && card.rows.filter((row) => more.has(String(row[key]))).length === more.size;
  if (known && (sameTitle || (added.length > 0 && (whole || found.rows.length === card.rows.length)))) {
    card.rows = card.rows.map((row) => ({ ...more.get(String(row[key])), ...row }));
    // its last page says nothing about the first list
  } else if (sameTitle) {
    card.rows = [...card.rows, ...found.rows];
    card.more = found.more;
  } else {
    return false;
  }
  card.columns = [...card.columns, ...added];
  card.titles.add(found.title);
  return true;
}

/** True when the call asked for a whole list, not for a few rows of it. */
function wholeList(call: ToolCall): boolean {
  return !isRecord(call.input) || typeof call.input.limit !== "number" || call.input.limit >= 100;
}

/** Cards of the run, in the order the tools ran: one for each list. */
export function dataCards(calls: readonly ToolCall[]): DataCard[] {
  const cards: (StatCard | (TableCard & { titles: Set<string> }))[] = [];
  for (const call of calls) {
    const found = isRecord(call.output) ? asCard(call.output.card) : null;
    if (found === null) continue;
    if (found.kind === "stat") {
      cards.push(found);
      continue;
    }
    const table = calledTable(call);
    if (cards.some((card) => card.kind === "table" && joined(card, found, table, wholeList(call)))) continue;
    cards.push({ ...found, id: call.id, ...(table === null ? {} : { table }), titles: new Set([found.title]) });
  }
  return cards;
}

/** Number behind a cell such as 63000 or "Rs 63,000"; null when there is none. */
export function cellNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const match = value.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  return match === null ? null : Number(match[0]);
}

/** The column the small bars compare: the last amount of a short table. */
export function barColumn(card: Pick<TableCard, "columns" | "rows">): string | null {
  const column = card.columns[card.columns.length - 1];
  if (card.rows.length < 2 || card.columns.length > 4 || card.columns[0]?.kind !== "text") return null;
  if (column?.kind !== "number" || /(^|_)(id|year|month|day)$/i.test(column.key)) return null;
  const values = card.rows.map((row) => cellNumber(row[column.key]) ?? -1);
  return Math.min(...values) >= 0 && Math.max(...values) > 0 ? column.key : null;
}

const ROW_SECONDS = 0.16;
/** Later rows of a long list come together, so nobody waits for them. */
const MAX_STAGGER = 12;
/** Time from one card to the next. */
const CARD_SECONDS = 0.3;

function rowSeconds(row: number): number {
  return 0.18 + Math.min(row, MAX_STAGGER) * ROW_SECONDS;
}

/** Seconds until every row of these cards is on screen. */
export function cardSeconds(cards: readonly DataCard[]): number {
  if (cards.length === 0) return 0;
  const rows = cards.reduce(
    (sum, card) => sum + (card.kind === "table" ? card.rows.length + 1 : 0),
    0,
  );
  return rowSeconds(rows) + 0.3;
}

function rowCount(card: TableCard): string {
  const count = card.rows.length;
  return card.more ? `First ${count} rows` : `${count} ${count === 1 ? "row" : "rows"}`;
}

function StatTile({ card, wide, grow }: { card: StatCard; wide: boolean; grow: number }) {
  return (
    <div
      className={`min-w-0 bg-card px-[18px] py-4 max-lg:px-[13px] max-lg:py-3 max-lg:[flex:var(--grow)_1_0%] ${wide ? "col-span-full" : ""}`}
      style={{ "--grow": grow } as CSSProperties}
    >
      <p className="truncate text-[12px] text-text-secondary" title={card.title}>
        {card.title}
      </p>
      <p className="mt-1.5 truncate text-[24px] font-semibold tracking-[-0.4px] tabular-nums max-lg:mt-[5px] max-lg:text-[18px] max-lg:tracking-normal max-lg:[font-variant-numeric:normal]">
        {formatCardValue(card.value, "number")}
      </p>
    </div>
  );
}

/** Space after a number column when words follow it, so the two never touch. */
const NUMBER_GAP = 24;

function numberGap(card: TableCard, index: number): number {
  const next = card.columns[index + 1];
  return card.columns[index].kind === "number" && next !== undefined && next.kind !== "number" ? NUMBER_GAP : 0;
}

function columnWidth(card: TableCard, index: number): string {
  const column = card.columns[index];
  if (index === 0) return "minmax(140px,1fr)";
  if (column.kind !== "number") return "minmax(120px,1fr)";
  const longest = Math.max(
    columnLabel(column.key).length * 6.6,
    ...card.rows.map((row) => formatCardValue(row[column.key], column.kind).length * 7.8),
  );
  const base = index === card.columns.length - 1 ? 120 : 80;
  return `${Math.max(base, Math.ceil(longest) + 20) + numberGap(card, index)}px`;
}

/** Phones: narrower columns, and the bar goes under the row. */
function phoneWidth(card: TableCard, index: number): string {
  const column = card.columns[index];
  if (index === 0) return "minmax(0,1fr)";
  if (column.kind !== "number") return "minmax(90px,1fr)";
  const longest = Math.max(
    columnLabel(column.key).length * 6.6,
    ...card.rows.map((row) => formatCardValue(row[column.key], column.kind).length * 8),
  );
  const last = index === card.columns.length - 1;
  return `${Math.max(last ? 95 : 60, Math.ceil(longest) + 8) + numberGap(card, index)}px`;
}

const ROW =
  "grid items-center px-[18px] [grid-template-columns:var(--cols)] max-lg:px-[15px] max-lg:[grid-template-columns:var(--m-cols)]";

type TablePanelProps = {
  card: TableCard;
  /** entrance time of a row, or null when nothing moves */
  delay: (row: number) => number | null;
};

function BarTable({
  card,
  bar,
  delay,
}: TablePanelProps & { bar: string }) {
  const highest = Math.max(...card.rows.map((row) => cellNumber(row[bar]) ?? 0));
  const lastIndex = card.columns.length - 1;
  const [first, ...rest] = card.columns.map((_, index) => columnWidth(card, index));
  const gridTemplateColumns = [first, "var(--bar-col)", ...rest].join(" ");
  const phoneColumns = card.columns.map((_, index) => phoneWidth(card, index)).join(" ");
  const gaps = card.columns.reduce((sum, _, index) => sum + numberGap(card, index), 0);
  const minWidth = card.columns.length > 3 ? card.columns.length * 118 + gaps : undefined;
  const entrance = (row: number) => {
    const seconds = delay(row);
    return {
      className: seconds === null ? "" : "ui-row-in",
      style: {
        "--cols": gridTemplateColumns,
        "--m-cols": phoneColumns,
        ...(seconds === null ? {} : { animationDelay: `${seconds.toFixed(2)}s` }),
      } as CSSProperties,
    };
  };
  const head = entrance(0);
  return (
      <div className="chat-scrollbar overflow-x-auto">
        <table
          className="block w-full text-left [--bar-col:200px]"
          style={minWidth === undefined ? undefined : { minWidth }}
        >
          <thead className="block">
            <tr
              className={`${ROW} border-b border-card-line bg-card-strip py-[9px] text-[12px] text-text-secondary ${head.className}`}
              style={head.style}
            >
              {card.columns.map((column, index) => (
                <Fragment key={column.key}>
                  <th
                    scope="col"
                    className={`min-w-0 truncate font-normal ${column.kind === "number" ? `text-right ${numberGap(card, index) ? "pr-6" : ""}` : "pr-3"}`}
                  >
                    {columnLabel(column.key)}
                  </th>
                  {index === 0 && (
                    <th scope="col" className="overflow-hidden whitespace-nowrap font-normal max-lg:hidden">
                      Compared to highest
                    </th>
                  )}
                </Fragment>
              ))}
            </tr>
          </thead>
          <tbody className="block">
            {card.rows.map((row, position) => {
              const line = entrance(position + 1);
              const share = ((cellNumber(row[bar]) ?? 0) / highest) * 100;
              return (
                <tr
                  key={position}
                  className={`${ROW} relative min-h-[42px] text-[13.5px] tabular-nums max-lg:pt-2.5 max-lg:text-[14px] max-lg:[font-variant-numeric:normal] max-lg:min-h-0 max-lg:pb-6 ${position > 0 ? "border-t border-row-line" : ""} ${line.className}`}
                  style={line.style}
                >
                  {card.columns.map((column, index) => (
                    <Fragment key={column.key}>
                      <td
                        className={`min-w-0 [overflow-wrap:anywhere] ${
                          column.kind === "number" ? `whitespace-nowrap text-right ${numberGap(card, index) ? "pr-6" : ""}` : "py-2 pr-3 max-lg:py-0"
                        } ${index === 0 || (index === lastIndex && column.kind === "number") ? "font-medium" : "text-text-secondary"}`}
                      >
                        {formatCardValue(row[column.key], column.kind)}
                      </td>
                      {index === 0 && (
                        <td
                          aria-hidden="true"
                          className="pr-[50px] max-lg:absolute max-lg:inset-x-[15px] max-lg:bottom-[11px] max-lg:p-0"
                        >
                          <span className="block h-[5px] rounded-[3px] bg-track max-lg:h-1">
                            <span
                              className="block h-full rounded-[3px] bg-bar"
                              style={{ width: `${share}%` }}
                            />
                          </span>
                        </td>
                      )}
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

/** Amounts of a short list are compared with bars; every other table is a clean table. */
function TablePanel({ card, delay }: TablePanelProps) {
  const view = useMemo(() => tableView(card.columns, card.rows), [card.columns, card.rows]);
  const shown = card.columns.filter((column) => view.columns.some((item) => item.key === column.key));
  const plain = view.columns[0]?.key === shown[0]?.key && view.columns.every((item) => item.role === "main" || item.role === "plain");
  const bar = plain ? barColumn({ columns: shown, rows: card.rows }) : null;
  return (
    <>
      {bar === null ? (
        <CleanTable
          id={card.id ?? card.title}
          group={card.table === undefined ? card.title : columnLabel(card.table)}
          view={view}
          rows={card.rows}
          delay={delay}
        />
      ) : (
        <>
          <BarTable
            card={shown.length === card.columns.length ? card : { ...card, columns: shown }}
            bar={bar}
            delay={delay}
          />
          <EmptyNote names={view.empty} rows={card.rows.length} />
        </>
      )}
    </>
  );
}

export default function DataCards({
  toolCalls,
  source = null,
  animate = false,
}: {
  toolCalls: ToolCall[];
  /** Name of the connected database. */
  source?: string | null;
  /** Live run: the card appears first, then its rows one by one. */
  animate?: boolean;
}) {
  const cards = useMemo(() => dataCards(toolCalls), [toolCalls]);
  if (cards.length === 0) return null;
  const stats = cards.filter((card): card is StatCard => card.kind === "stat");
  const tables = cards.filter((card): card is TableCard => card.kind === "table");
  const from = source ?? "Your database";
  const columns = Math.min(stats.length, 3);
  // on phones the longest number gets more room
  const widest = [...stats].sort(
    (a, b) => formatCardValue(b.value, "number").length - formatCardValue(a.value, "number").length,
  )[0];
  const box = `${CARD_BOX} max-lg:[:root[data-theme=light]_&]:border ${animate ? "ui-step-in" : ""}`;
  // one card after the other, all of them within the time of one long list
  const start = (index: number) => Math.min(index * CARD_SECONDS, rowSeconds(MAX_STAGGER));
  const later = (index: number): CSSProperties | undefined =>
    animate && index > 0 ? { animationDelay: `${start(index).toFixed(2)}s` } : undefined;
  return (
    <>
      {stats.length > 0 && (
        <section aria-label="Data from your database" className={box}>
          <CardHead icon="database" title="Store overview" subtitle={from} />
          <div
            className={`grid gap-px bg-card-line ${stats.length <= 3 ? "max-lg:flex" : ""}`}
            style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >
            {stats.map((card, index) => (
              <StatTile
                key={`${card.title}-${index}`}
                card={card}
                grow={card === widest ? 1.5 : 1}
                // the last tile fills an unfinished row
                wide={index === stats.length - 1 && stats.length % columns === 1}
              />
            ))}
          </div>
        </section>
      )}
      {tables.map((card, position) => {
        const index = position + (stats.length > 0 ? 1 : 0);
        return (
          <section key={card.id ?? `${card.title}-${position}`} aria-label={card.title} className={box} style={later(index)}>
            <CardHead icon="database" title={card.title} subtitle={`${from} · ${rowCount(card)}`} />
            <TablePanel
              card={card}
              delay={(row) => (animate ? Math.min(start(index) + rowSeconds(row), rowSeconds(MAX_STAGGER)) : null)}
            />
          </section>
        );
      })}
    </>
  );
}
