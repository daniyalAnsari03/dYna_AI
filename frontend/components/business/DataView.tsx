"use client";

import { useState } from "react";
import { downloadOrder } from "@/lib/businessOrders";
import type { Attention, BillView, Cell, ChartView, Column, Mark, Tile, View } from "@/lib/businessWork";
import { PART } from "@/lib/businessSales";
import { BOX, GHOST_BTN, IconBox, Pill, Row } from "./parts";
import ReportChart, { ChatReportButton } from "./ReportChart";
import { BillButton, PdfButton } from "./SaleDetails";

/** Tables, tiles and lists. Every figure comes finished from the server. */

export function CellText({ value }: { value: Cell }) {
  if (typeof value === "string") return <>{value}</>;
  return (
    <>
      <span className="text-text-secondary">{value.from}</span>
      <span aria-hidden="true"> → </span>
      <span className="sr-only"> becomes </span>
      <span className={`font-semibold ${value.to.length < 24 ? "whitespace-nowrap" : ""}`}>{value.to}</span>
    </>
  );
}

export function MarkPill({ mark, long = false }: { mark: Mark; long?: boolean }) {
  if (mark === null) return null;
  return <Pill tone="bad">{mark === "expired" ? "Expired" : mark === "out" ? "Out" : long ? "Low stock" : "Low"}</Pill>;
}

/** The rows slide sideways where the screen is too narrow for all columns. */
export function DataTable({ columns, rows, marks, label }: { columns: Column[]; rows: Cell[][]; marks?: Mark[]; label: string }) {
  const marked = marks?.some((mark) => mark !== null) ?? false;
  const cell = (index: number) =>
    `px-[9px] first:pl-[17px] last:pr-[17px] max-lg:first:pl-4 max-lg:last:pr-4 ${columns[index]?.number ? "text-right tabular-nums whitespace-nowrap" : "text-left"}`;
  return (
    <div className="chat-scrollbar overflow-x-auto overscroll-x-contain">
      <table aria-label={label} className="w-full border-collapse text-[14px]">
        <thead>
          <tr className="h-9 border-b border-card-line bg-card-strip text-[12.5px] text-text-secondary">
            {columns.map((column, index) => (
              <th key={index} scope="col" className={`whitespace-nowrap font-medium ${cell(index)}`}>
                {column.label}
              </th>
            ))}
            {marked && (
              <th scope="col" className="pr-[17px]">
                <span className="sr-only">State</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, at) => (
            <tr key={at} className={typeof row[0] === "string" && row[0].startsWith(PART) ? "h-[30px] text-[12.5px] text-text-secondary [&>td]:!py-0.5 [&>td:first-child]:!pl-8 [&>td:first-child]:!font-normal" : "h-[42px] border-t border-row-line first:border-t-0"}>
              {row.map((value, index) => (
                <td key={index} className={`py-2 ${cell(index)} ${index === 0 ? "min-w-[110px] font-medium [overflow-wrap:anywhere]" : ""}`}>
                  <CellText value={value} />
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
          <p className="truncate text-[13px] text-text-secondary max-lg:text-[13.5px]">{tile.label}</p>
          <p className={`mt-1.5 text-[23px] font-semibold leading-[1.25] tabular-nums [overflow-wrap:anywhere]`}>{tile.value}</p>
          {tile.note !== null && <p className="mt-1 text-[12.5px] leading-[1.35] text-text-secondary">{tile.note}</p>}
        </div>
      ))}
    </div>
  );
}

export function AttentionRows({ rows }: { rows: readonly Attention[] }) {
  return (
    <div className={BOX}>
      {rows.map((row, index) => (
        <Row key={index} left={<IconBox name="box" />} title={row.text} sub={row.value} right={<MarkPill mark={row.mark} long />} />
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
        {open ? "Hide the table" : "Show as a table"}
      </button>
    </>
  );
}

function BillDownload({ view: { no, title, paper } }: { view: BillView }) {
  const look = `${GHOST_BTN} shrink-0 !px-4`;
  if (paper !== undefined) return <PdfButton label="Download PDF" run={() => downloadOrder(paper, no)} className={look} />;
  return <BillButton sale={{ no, kind: title.startsWith("Return") ? "return" : "sale" }} className={look} />;
}

/** A table, a chart or a small dashboard inside an answer. */
export function DataView({ view }: { view: View }) {
  if (view.type === "bill") {
    return (
      <section aria-label={view.title} className={`ui-step-in ${BOX}`}>
        <Row left={<IconBox name="file" />} title={view.title} sub={view.note ?? ""} right={<BillDownload view={view} />} />
      </section>
    );
  }
  if (view.type === "report") {
    return (
      <section aria-label={view.title} className={`ui-step-in ${BOX}`}>
        <Row left={<IconBox name="file" />} title={view.title} sub={[view.format === "excel" ? "Excel" : "PDF", view.note].filter(Boolean).join(", ")} right={<ChatReportButton view={view} />} />
      </section>
    );
  }
  const more = view.type === "table" ? view.total - view.rows.length : 0;
  return (
    <section aria-label={view.title} className="ui-step-in flex min-w-0 flex-col gap-2.5">
      <h3 className="font-medium">
        {view.title}
        {view.note !== null && view.note !== "" && <span className="ml-2 font-normal text-text-secondary">{view.note}</span>}
      </h3>
      {view.type === "table" ? (
        <div className={BOX}>
          {view.rows.length === 0 ? (
            <p className="px-[17px] py-3.5 text-text-secondary">Nothing here.</p>
          ) : (
            <DataTable columns={view.columns} rows={view.rows} marks={view.marks} label={view.title} />
          )}
          {more > 0 && (
            <p className="border-t border-row-line px-[17px] py-2.5 text-[12.5px] text-text-secondary">
              {view.rows.length} of {view.total} are shown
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
