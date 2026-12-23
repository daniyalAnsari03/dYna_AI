import type { UsageDailyRow } from "@/lib/types";
import { count, money } from "@/lib/panelFormat";

const LEFT = 44;
const RIGHT = 980;
const TOP = 14;
const BOTTOM = 262;
const FIRST = 94;
const LAST = 930;
const TICKS = 4;

/** Smallest round step that fits the highest day into the lines. */
export function tickStep(highest: number, ticks = TICKS): number {
  const rough = Math.max(highest, 1) / ticks;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].find((value) => value * power >= rough) ?? 10;
  return Math.max(1, step * power);
}

export function tickLabel(value: number): string {
  if (value >= 1_000_000) return `${value / 1_000_000}M`;
  if (value >= 1_000) return `${value / 1_000}k`;
  return String(value);
}

export function smoothLine(points: readonly { x: number; y: number }[]): string {
  return points
    .map((point, index) => {
      if (index === 0) return `M${point.x},${point.y}`;
      const before = points[index - 1];
      const middle = (before.x + point.x) / 2;
      return `C${middle},${before.y} ${middle},${point.y} ${point.x},${point.y}`;
    })
    .join(" ");
}

function dayLabel(day: string): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  const weekday = date.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  return `${weekday} ${date.getUTCDate()}`;
}

/** Tokens per day as one soft line; the highest day carries its number. */
export default function DailyChart({ daily }: { daily: readonly UsageDailyRow[] }) {
  if (daily.length === 0) return null;
  const highest = Math.max(...daily.map((row) => row.total_tokens));
  const step = tickStep(highest);
  const y = (value: number) => BOTTOM - (value / (step * TICKS)) * (BOTTOM - TOP);
  const points = daily.map((row, index) => ({
    row,
    x: daily.length === 1 ? (FIRST + LAST) / 2 : FIRST + (index * (LAST - FIRST)) / (daily.length - 1),
    y: y(row.total_tokens),
  }));
  const line = smoothLine(points);
  const end = points[points.length - 1];
  const peak = highest > 0 ? points.find((point) => point.row.total_tokens === highest) : undefined;
  // about ten names fit under the line
  const every = Math.ceil(points.length / 10);
  const dots = points.length <= 10;
  const slot = points.length === 1 ? LAST - FIRST : (LAST - FIRST) / (points.length - 1);

  return (
    <svg
      viewBox="0 0 980 300"
      role="img"
      aria-label={`Tokens per day from ${daily[0].day} to ${end.row.day}`}
      className="block h-auto w-full fill-text-secondary text-[12px]"
    >
      <defs>
        <linearGradient id="daily-usage" x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="var(--btn)" stopOpacity="0.16" />
          <stop offset="1" stopColor="var(--btn)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {Array.from({ length: TICKS + 1 }, (_, index) => (
        <g key={index}>
          <line x1={LEFT} x2={RIGHT} y1={y(index * step)} y2={y(index * step)} stroke="var(--input-line)" />
          <text x="34" y={y(index * step) + 4} textAnchor="end">
            {tickLabel(index * step)}
          </text>
        </g>
      ))}
      {points.map(
        (point, index) =>
          index % every === 0 && (
            <text key={point.row.day} x={point.x} y="288" textAnchor="middle">
              {dayLabel(point.row.day)}
            </text>
          ),
      )}
      {points.length > 1 && (
        <>
          <path d={`${line} L${end.x},${BOTTOM} L${points[0].x},${BOTTOM}Z`} fill="url(#daily-usage)" />
          <path d={line} fill="none" stroke="var(--btn)" strokeWidth="2" />
        </>
      )}
      {points.map(
        (point) =>
          (dots || point === peak) && (
            <circle
              key={point.row.day}
              cx={point.x}
              cy={point.y}
              r="4.5"
              fill="var(--btn)"
              stroke="var(--chart-ring)"
              strokeWidth="2"
            />
          ),
      )}
      {peak && (
        <text x={peak.x} y={peak.y - 13} textAnchor="middle" className="fill-[var(--chart-peak)] font-medium">
          {count(highest)}
        </text>
      )}
      {points.map((point) => (
        <rect
          key={point.row.day}
          x={point.x - slot / 2}
          y={TOP}
          width={slot}
          height={BOTTOM - TOP}
          fill="transparent"
        >
          <title>
            {`${point.row.day}: ${count(point.row.total_tokens)} tokens, ${
              point.row.estimated_cost === null ? "Price not set" : money(point.row.estimated_cost)
            } estimated`}
          </title>
        </rect>
      ))}
    </svg>
  );
}
