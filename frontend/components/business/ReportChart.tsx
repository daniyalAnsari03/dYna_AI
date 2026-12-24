"use client";

import { useState, type PointerEvent } from "react";
import Icon from "@/components/ui/icons";
import { smoothLine, tickStep } from "@/components/costs/DailyChart";
import { businessErrorMessage } from "@/lib/businessApi";
import { downloadChatReport } from "@/lib/businessMoney";
import type { Chart, ReportView } from "@/lib/businessWork";
import { useIsPhone } from "@/lib/useIsPhone";
import { BOX, ErrorLine, GHOST_BTN } from "./parts";

/**
 * One series in one colour. Days and months stand as columns or as a line with
 * the figure at the pointer; names lie as bars with the figure beside them.
 * The table with the same figures is always near it.
 */

const HEIGHT = 208;

/** The lines of the scale: round figures that hold all values and zero. */
export function scaleOf(values: readonly number[]): { low: number; high: number; ticks: number[] } {
  const [least, most] = [Math.min(0, ...values), Math.max(0, ...values)];
  const step = tickStep(most - least);
  const low = Math.floor(least / step) * step;
  const high = Math.max(Math.ceil(most / step) * step, low + step);
  return { low, high, ticks: Array.from({ length: Math.round((high - low) / step) + 1 }, (_, index) => low + index * step) };
}

const SHORT = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const said = ({ label, points }: Chart) => `${label} from ${points[0]!.label} to ${points.at(-1)!.label}`;

export default function ReportChart({ chart }: { chart: Chart }) {
  if (chart.points.length < 2) return null;
  return <div className={`${BOX} shrink-0 px-[17px] py-4 max-lg:px-4`}>{chart.form === "bars" ? <Bars chart={chart} /> : <OverTime chart={chart} />}</div>;
}

function OverTime({ chart }: { chart: Chart }) {
  const phone = useIsPhone();
  const [at, setAt] = useState<number | null>(null);
  const { points } = chart;
  const { low, high, ticks } = scaleOf(points.map((point) => point.value));
  const y = (value: number) => ((high - value) / (high - low)) * 100;
  const x = (index: number) => ((index + 0.5) / points.length) * 100;
  const every = Math.ceil(points.length / (phone ? 4 : 8));
  const line = chart.form === "line";
  const shown = at === null ? null : points[at];

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setAt(Math.min(points.length - 1, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * points.length))));
  };
  return (
    <figure role="img" aria-label={said(chart)} className="m-0">
      <figcaption className="mb-3 text-[12.5px] text-text-secondary">{chart.label}</figcaption>
      <div className="flex gap-2.5">
        <div className="relative w-9 shrink-0 text-right text-[11.5px] tabular-nums text-text-secondary" style={{ height: HEIGHT }}>
          {ticks.map((tick) => (
            <span key={tick} className="absolute right-0 -translate-y-1/2 leading-none" style={{ top: `${y(tick)}%` }}>
              {SHORT.format(tick)}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative touch-pan-y" style={{ height: HEIGHT }} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
            {ticks.map((tick) => (
              <span key={tick} className={`absolute inset-x-0 border-t ${tick === 0 ? "border-input-line" : "border-row-line"}`} style={{ top: `${y(tick)}%` }} />
            ))}
            {line ? (
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
                <path
                  d={smoothLine(points.map((point, index) => ({ x: x(index), y: y(point.value) })))}
                  fill="none"
                  stroke="var(--chart)"
                  strokeWidth="2"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            ) : (
              points.map((point, index) => (
                <span
                  key={index}
                  className={`absolute max-w-[34px] transition-opacity duration-150 ${point.value < 0 ? "rounded-b-[4px]" : "rounded-t-[4px]"} ${at === null || at === index ? "" : "opacity-45"}`}
                  style={{
                    background: "var(--chart)",
                    // two pixels stay free between two columns
                    width: `calc(${100 / points.length}% - 2px)`,
                    left: `${x(index)}%`,
                    transform: "translateX(-50%)",
                    top: `${Math.min(y(point.value), y(0))}%`,
                    height: `${Math.abs(y(point.value) - y(0))}%`,
                  }}
                />
              ))
            )}
            {line && shown && (
              <>
                <span className="absolute inset-y-0 border-l border-input-line" style={{ left: `${x(at!)}%` }} />
                <span
                  className="absolute size-[11px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
                  style={{ left: `${x(at!)}%`, top: `${y(shown.value)}%`, background: "var(--chart)", borderColor: "var(--chart-ring)" }}
                />
              </>
            )}
            {shown && (
              <span
                className="ui-pop pointer-events-none absolute z-10 whitespace-nowrap !rounded-[10px] !px-3 !py-2 text-[12.5px] leading-[1.4]"
                style={{ top: 0, left: `${x(at!)}%`, transform: `translateX(${x(at!) < 25 ? "0" : x(at!) > 75 ? "-100%" : "-50%"})` }}
              >
                <span className="block text-text-secondary">{shown.label}</span>
                <span className="block font-semibold tabular-nums">{shown.text}</span>
              </span>
            )}
          </div>
          <div className="relative mt-2 h-4 text-[11.5px] text-text-secondary">
            {points.map(
              (point, index) =>
                index % every === 0 && (
                  <span key={index} className="absolute -translate-x-1/2 whitespace-nowrap leading-none" style={{ left: `${x(index)}%` }}>
                    {point.label}
                  </span>
                ),
            )}
          </div>
        </div>
      </div>
    </figure>
  );
}

function Bars({ chart }: { chart: Chart }) {
  const values = chart.points.map((point) => point.value);
  const [low, high] = [Math.min(0, ...values), Math.max(0, ...values)];
  const part = (value: number) => (high === low ? 0 : (Math.abs(value) / (high - low)) * 100);
  const zero = part(low);
  return (
    <figure role="img" aria-label={`${chart.label}: ${chart.points.map((point) => `${point.label} ${point.text}`).join(", ")}`} className="m-0">
      <figcaption className="mb-3 text-[12.5px] text-text-secondary">{chart.label}</figcaption>
      <div className="grid grid-cols-[minmax(70px,30%)_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2.5 text-[13px]">
        {chart.points.map((point, index) => (
          <div key={index} className="contents">
            <span className="line-clamp-2 leading-[1.3] [overflow-wrap:anywhere]">{point.label}</span>
            <span className="relative h-[18px]">
              {low < 0 && <span className="absolute -inset-y-1 border-l border-input-line" style={{ left: `${zero}%` }} />}
              <span
                className={`absolute inset-y-0 min-w-[2px] ${point.value < 0 ? "rounded-l-[4px]" : "rounded-r-[4px]"}`}
                style={{ background: "var(--chart)", width: `${part(point.value)}%`, left: point.value < 0 ? `${zero - part(point.value)}%` : `${zero}%` }}
              />
            </span>
            <span className="whitespace-nowrap text-right tabular-nums">{point.text}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}

/** The Download button of a file that dYna made in a chat. */
export function ChatReportButton({ view }: { view: ReportView }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await downloadChatReport(view);
    } catch (reason) {
      setError(businessErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="flex shrink-0 flex-col items-end gap-1.5">
      <button type="button" disabled={busy} onClick={() => void save()} className={`${GHOST_BTN} !px-4`}>
        <Icon name="download" size={16} /> {busy ? "Making it…" : "Download"}
      </button>
      <ErrorLine>{error}</ErrorLine>
    </span>
  );
}
