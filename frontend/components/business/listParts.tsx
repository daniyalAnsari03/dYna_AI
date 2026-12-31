"use client";

import { t } from "@/lib/businessWords";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Icon, { type IconName } from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import { businessErrorMessage } from "@/lib/businessApi";
import { useStockVersion } from "@/lib/businessChats";
import type { Page } from "@/lib/businessSales";
import { useIsPhone } from "@/lib/useIsPhone";
import { BOX, GHOST_BTN, IconBox, MAIN_BTN, Row, TITLE } from "./parts";

/** What every list page has: pages of rows, a title with one button, filters, a table whose rows open. */

/** A list by pages; it loads again after every saved card and when the window comes to the front. */
export function usePages<T, P extends Page<T>>(key: string, load: (offset: number) => Promise<P>, idOf: (row: T) => string | number) {
  const version = useStockVersion();
  const [state, setState] = useState<{ key: string; list: P } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const turn = useRef(0);
  const opened = useRef(false);
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });

  useEffect(() => {
    const read = async () => {
      turn.current += 1;
      const mine = turn.current;
      try {
        const list = await latest.current(0);
        if (mine !== turn.current) return;
        setState({ key, list });
        setError(null);
      } catch (reason) {
        if (mine === turn.current) setError(businessErrorMessage(reason));
      }
    };
    opened.current = false;
    void read();
    // a list that was opened further stays as long as it is
    const again = () => {
      if (!opened.current) void read();
    };
    window.addEventListener("focus", again);
    return () => {
      window.removeEventListener("focus", again);
      turn.current += 1;
    };
  }, [key, version]);

  const more = async () => {
    if (state === null) return;
    const mine = turn.current;
    try {
      const next = await load(state.list.rows.length);
      if (mine !== turn.current) return;
      opened.current = true;
      const have = new Set(state.list.rows.map(idOf));
      setState({ key: state.key, list: { ...next, rows: [...state.list.rows, ...next.rows.filter((row) => !have.has(idOf(row)))] } });
    } catch (reason) {
      if (mine === turn.current) setError(businessErrorMessage(reason));
    }
  };
  // while a new list loads, the one before stays on the screen
  return { list: state?.list ?? null, shown: state?.key ?? null, error, more };
}

export const TOGGLE = `${GHOST_BTN} max-lg:!h-[38px] max-lg:!rounded-[19px] max-lg:!px-4 max-lg:!text-[14.5px]`;

export function Head({ title, button, onClick }: { title: string; button: string | null; onClick: () => void }) {
  const phone = useIsPhone();
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2.5 max-lg:sr-only">
      <h1 className={`${TITLE} mr-auto`}>{title}</h1>
      {!phone && button !== null && (
        <button type="button" onClick={onClick} className={`${MAIN_BTN} !px-4`}>
          <Icon name="plus" size={16} strokeWidth={2} /> {button}
        </button>
      )}
    </div>
  );
}

export function Filter<K extends string>({ label, value, options, onPick }: { label: string; value: K; options: readonly { key: K; label: string }[]; onPick: (key: K) => void }) {
  const text = options.find((item) => item.key === value)!.label;
  return (
    <PopMenu
      label={`${label}: ${text}`}
      width={200}
      triggerClassName={`ui-focus ${TOGGLE}`}
      items={options.map((item) => ({ label: item.label, checked: item.key === value, onSelect: () => onPick(item.key) }))}
    >
      <span className="truncate">{text}</span>
      <Icon name="chevronDown" size={14} />
    </PopMenu>
  );
}

export function Empty({ icon, text, button, onClick }: { icon: IconName; text: string; button: string | null; onClick: () => void }) {
  return (
    <div className="m-auto flex max-w-[380px] flex-col items-center gap-3.5 pb-16 text-center">
      <IconBox name={icon} />
      <p className="leading-[1.5] text-text-secondary">{text}</p>
      {button !== null && (
        <button type="button" onClick={onClick} className={MAIN_BTN}>
          {button}
        </button>
      )}
    </div>
  );
}

export const Lines = () => (
  <DelayedSkeleton>
    <div className="flex flex-col gap-2.5">
      <Skeleton className="h-9 w-full !rounded-[14px]" />
      <Skeleton className="h-[220px] w-full !rounded-[14px]" />
    </div>
  </DelayedSkeleton>
);

export const Bar = ({ children }: { children: ReactNode }) => <div className="flex shrink-0 flex-wrap items-center gap-2.5 empty:hidden">{children}</div>;

type Col = { label: string; number?: boolean };
/** Rows that open a dialog; the first cell is the button for the keyboard. */
export function PressTable({ columns, rows }: { columns: readonly Col[]; rows: { key: string | number; open: () => void; cells: ReactNode[] }[] }) {
  const cell = (index: number) => `px-2.5 py-2 first:pl-[17px] last:pr-[17px] ${columns[index]!.number ? "text-right tabular-nums whitespace-nowrap" : "text-left [overflow-wrap:anywhere]"}`;
  return (
    <div className={`${BOX} shrink-0`}>
      <div className="chat-scrollbar overflow-x-auto">
        <table className="w-full border-collapse text-[14px]">
          <thead>
            <tr className="h-9 border-b border-card-line bg-card-strip text-[12.5px] text-text-secondary">
              {columns.map((column, index) => (
                <th key={column.label} scope="col" className={`font-medium ${cell(index)} ![overflow-wrap:normal]`}>
                  {column.label === "State" ? <span className="sr-only">{t("State")}</span> : column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.key}
                onClick={row.open}
                className="h-[43px] cursor-pointer border-t border-row-line transition-colors duration-150 first:border-t-0 focus-within:bg-card-strip hover:bg-card-strip"
              >
                {row.cells.map((value, index) => (
                  <td key={index} className={cell(index)}>
                    {index === 0 ? (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          row.open();
                        }}
                        className="text-left font-medium outline-none"
                      >
                        {value}
                      </button>
                    ) : (
                      value
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export const More = ({ onClick }: { onClick: () => void }) => (
  <button type="button" onClick={onClick} className={`${GHOST_BTN} shrink-0 self-center`}>
    {t("Show more")}
  </button>
);

export const PERIODS = [
  { key: "0", get label() { return t("Today"); } },
  { key: "6", get label() { return t("Last 7 days"); } },
  { key: "29", get label() { return t("Last 30 days"); } },
  { key: "364", get label() { return t("Last 12 months"); } },
] as const;

/** A short list without pages: rows on a phone, a table on a computer. */
export function Short<T>({ rows, icon, columns, cells, title, sub, right, idOf, open }: {
  rows: readonly T[];
  icon: IconName;
  columns: { label: string; number?: boolean }[];
  cells: (row: T) => ReactNode[];
  title: (row: T) => string;
  sub: (row: T) => string;
  right: (row: T) => string;
  idOf: (row: T) => string;
  open: (row: T) => void;
}) {
  const phone = useIsPhone();
  if (!phone) return <PressTable columns={columns} rows={rows.map((row) => ({ key: idOf(row), open: () => open(row), cells: cells(row) }))} />;
  return (
    <div className={`${BOX} shrink-0`}>
      {rows.map((row) => (
        <Row key={idOf(row)} left={<IconBox name={icon} />} title={title(row)} sub={sub(row)} right={<span className="shrink-0 text-right text-[13.5px] tabular-nums">{right(row)}</span>} onClick={() => open(row)} />
      ))}
    </div>
  );
}
