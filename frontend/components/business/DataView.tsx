"use client";

import { said, saidLabel, saidValue, t } from "@/lib/businessWords";
import { useState, type ReactNode } from "react";
import type { Attention, Cell, ChartView, Column, Mark, Tile, View } from "@/lib/businessWork";
import { hueOf } from "@/lib/businessColours";
import { PART } from "@/lib/businessSales";
import { coloursIn } from "@/lib/businessStyles";
import { FileCard } from "./FileCard";
import { BOX, IconBox, Pill, Row } from "./parts";
import ReportChart from "./ReportChart";

/** Tables, tiles and lists. Every figure comes finished from the server. */

/** label: what the value is, so that the words of the app are said in the chosen language and names stay */
export function CellText({ value: raw, label = "" }: { value: Cell; label?: string }) {
  const value = typeof raw === "string" ? saidValue(label, raw) : { from: saidValue(label, raw.from), to: saidValue(label, raw.to) };
  if (typeof value === "string") {
    const [first, ...under] = value.split("\n");
    return under.length === 0 ? <>{value}</> : (
      <>
        {first}
        {under.map((line) => (
          <span key={line} className="block text-[12.5px] font-normal text-text-secondary">{line}</span>
        ))}
      </>
    );
  }
  return (
    <>
      <span className="text-text-secondary">{value.from}</span>
      <span aria-hidden="true"> → </span>
      <span className="sr-only">{" "}{t("becomes")}{" "}</span>
      <span className={`font-semibold ${value.to.length < 24 ? "whitespace-nowrap" : ""}`}>{value.to}</span>
    </>
  );
}

/** The colours of the goods in a row; a name without a known shade shows its first letter. all: every colour, on a phone four beside each other as before, so that no column is pushed out. */
export function Shades({ colours, all = false }: { colours: readonly string[]; all?: boolean }) {
  const few = all ? colours : colours.slice(0, 4);
  return (
    <span aria-hidden="true" className={`flex shrink-0 ${colours.length > 1 ? "-space-x-1" : ""} ${few.length > 4 ? "min-w-[44px] max-w-[44px] flex-wrap gap-y-0.5 sm:max-w-[84px]" : ""}`}>
      {few.map((colour) => {
        const hue = hueOf(colour);
        return (
          <span key={colour} title={colour} className="grid size-[14px] place-items-center rounded-full border border-outline bg-sel text-[8px] font-semibold leading-none" style={hue === undefined ? undefined : { background: hue }}>
            {hue === undefined && colour.slice(0, 1).toUpperCase()}
          </span>
        );
      })}
    </span>
  );
}

export function MarkPill({ mark, long = false }: { mark: Mark; long?: boolean }) {
  if (mark === null) return null;
  return <Pill tone="bad">{mark === "expired" ? t("Expired") : mark === "out" ? t("Out") : long ? t("Low stock") : t("Low")}</Pill>;
}

/** A text that names goods, with the boxes of their colours. */
export function Named({ name, colours = coloursIn(name), children = name }: { name: string; colours?: readonly string[]; children?: ReactNode }) {
  return colours.length === 0 ? <>{children}</> : (
    <span className="inline-flex max-w-full items-center gap-2">
      <Shades colours={colours} />
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </span>
  );
}

/** The columns that hold the names of products. */
const GOODS: ReadonlySet<string> = new Set(["Product", "Goods", "In 1 set", "Removed from stock", "Back into stock", "Details"]);
/** The columns that hold the colour itself, "Blue" or "Blue, M". */
const COLOUR: ReadonlySet<string> = new Set(["Colour", "Which"]);

const has = (set: ReadonlySet<string>, label: string) => set.has(label) || [...set].some((one) => t(one) === label);

/** The rows slide sideways where the screen is too narrow for all columns. */
export function DataTable({ columns, rows, marks, colours, label, allColours = false }: { columns: Column[]; rows: Cell[][]; marks?: Mark[]; colours?: readonly (readonly string[])[]; label: string; allColours?: boolean }) {
  // every list of products shows the small boxes of its colours, also where the server sent only names
  const goods = columns.findIndex((column) => has(GOODS, column.label) || has(COLOUR, column.label));
  const shades = (row: Cell[], at: number): readonly string[] => {
    const own = colours?.[at] ?? [];
    const name = row[goods];
    return own.length > 0 || typeof name !== "string" ? own : coloursIn(has(COLOUR, columns[goods]!.label) ? `: ${name}` : name);
  };
  // a complete detail has its labels in the first column
  const labelOf = (row: Cell[], index: number) => (index === 1 && columns[0]?.label === "Detail" ? String(row[0]) : columns[index]?.label ?? "");
  const at0 = Math.max(goods, 0);
  const marked = marks?.some((mark) => mark !== null) ?? false;
  const cell = (index: number) =>
    `px-[9px] max-sm:px-[5px] first:pl-[17px] last:pr-[17px] max-lg:first:pl-4 max-lg:last:pr-4 ${columns[index]?.number ? "text-right tabular-nums whitespace-nowrap" : "text-left"}`;
  return (
    <div className="chat-scrollbar overflow-x-auto overscroll-x-contain">
      <table aria-label={said(label)} className="w-full border-collapse text-[14px]">
        <thead>
          <tr className="h-9 border-b border-card-line bg-card-strip text-[12.5px] text-text-secondary">
            {columns.map((column, index) => (
              <th key={index} scope="col" className={`whitespace-nowrap font-medium ${cell(index)}`}>
                {saidLabel(column.label)}
              </th>
            ))}
            {marked && (
              <th scope="col" className="pr-[17px]">
                <span className="sr-only">{t("State")}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, at) => (
            <tr key={at} className={typeof row[0] === "string" && row[0].startsWith(PART) ? "h-[30px] text-[12.5px] text-text-secondary [&>td]:!py-0.5 [&>td:first-child]:!pl-8 [&>td:first-child]:!font-normal" : "h-[42px] border-t border-row-line first:border-t-0"}>
              {row.map((value, index) => (
                <td key={index} className={`py-2 ${cell(index)} ${columns[index] !== undefined && [t("Goods"), "Goods"].includes(columns[index].label) ? "min-w-[200px]" : ""} ${index === 0 ? "min-w-[110px] font-medium [overflow-wrap:break-word]" : typeof value === "string" && /^\d{1,2} \p{L}{3} \d{4}$/u.test(value) ? "whitespace-nowrap" : typeof value === "string" && / per | \(/.test(value) ? "max-sm:whitespace-normal" : ""}`}>
                  {index === at0 && shades(row, at).length > 0 ? (
                    <span className="flex items-center gap-2">
                      <Shades colours={shades(row, at)} all={allColours} />
                      <span className="min-w-0"><CellText value={value} label={labelOf(row, index)} /></span>
                    </span>
                  ) : (
                    <CellText value={value} label={labelOf(row, index)} />
                  )}
                </td>
              ))}
              {marked && (
                <td className="py-2 pr-[17px] text-right">
                  <MarkPill mark={marks?.[at] ?? null} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Tiles({ tiles }: { tiles: readonly Tile[] }) {
  return (
    <div className={`grid shrink-0 gap-[13px] max-lg:grid-cols-2 max-lg:gap-2.5 ${tiles.length > 6 ? "lg:grid-cols-4" : tiles.length > 4 ? "lg:grid-cols-3" : "lg:auto-cols-fr lg:grid-flow-col"}`}>
      {tiles.map((tile) => (
        <div
          key={tile.label}
          className="min-w-0 rounded-[14px] border border-card-line bg-card px-[17px] py-[15px] last:odd:max-lg:col-span-2 max-lg:rounded-[18px]"
        >
          <p className="truncate text-[13px] text-text-secondary max-lg:text-[13.5px]">{saidLabel(tile.label)}</p>
          <p className={`mt-1.5 text-[23px] font-semibold leading-[1.25] tabular-nums [overflow-wrap:anywhere]`}>{saidLabel(tile.value)}</p>
          {tile.note !== null && <p className="mt-1 text-[12.5px] leading-[1.35] text-text-secondary">{said(tile.note)}</p>}
        </div>
      ))}
    </div>
  );
}

export function AttentionRows({ rows }: { rows: readonly Attention[] }) {
  return (
    <div className={BOX}>
      {rows.map((row, index) => (
        <Row key={index} left={<IconBox name="box" />} title={<Named name={row.text} />} sub={said(row.value)} right={<MarkPill mark={row.mark} long />} />
      ))}
    </div>
  );
}

/** The chart, and its figures as a table when somebody wants to read them. */
function ChartWithRows({ view }: { view: ChartView }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ReportChart chart={view.chart} />
      {open && (
        <div className={BOX}>
          <DataTable columns={view.columns} rows={view.rows} label={view.title} />
        </div>
      )}
      <button type="button" aria-expanded={open} onClick={() => setOpen((now) => !now)} className="ui-focus w-fit rounded px-0.5 text-[13px] text-text-secondary hover:text-text">
        {open ? t("Hide the table") : t("Show as a table")}
      </button>
    </>
  );
}

/** A table, a chart or a small dashboard inside an answer. */
export function DataView({ view }: { view: View }) {
  if (view.type === "bill" || view.type === "report") return <FileCard view={view} />;
  const more = view.type === "table" ? view.total - view.rows.length : 0;
  return (
    <section aria-label={said(view.title)} className="ui-step-in flex min-w-0 flex-col gap-2.5">
      <h3 className="font-medium">
        {said(view.title)}
        {view.note !== null && view.note !== "" && <span className="ml-2 font-normal text-text-secondary">{said(view.note)}</span>}
      </h3>
      {view.type === "table" ? (
        <div className={BOX}>
          {view.rows.length === 0 ? (
            <p className="px-[17px] py-3.5 text-text-secondary">{t("Nothing here.")}</p>
          ) : (
            <DataTable columns={view.columns} rows={view.rows} marks={view.marks} colours={view.colours} label={view.title} />
          )}
          {more > 0 && (
            <p className="border-t border-row-line px-[17px] py-2.5 text-[12.5px] text-text-secondary">
              {view.rows.length}{" "}{t("of")}{" "}{view.total}{" "}{t("are shown")}
            </p>
          )}
        </div>
      ) : view.type === "chart" ? (
        <ChartWithRows view={view} />
      ) : (
        <>
          <Tiles tiles={view.tiles} />
          {view.chart && <ReportChart chart={view.chart} />}
          {view.attention.length > 0 && <AttentionRows rows={view.attention} />}
        </>
      )}
    </section>
  );
}
