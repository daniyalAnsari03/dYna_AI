"use client";

import type { ReactNode } from "react";
import { count, money } from "@/lib/panelFormat";
import type { UsageAgentRow, UsageDailyRow, UsageSummary } from "@/lib/types";
import { smoothLine, tickLabel, tickStep } from "./DailyChart";

const HEIGHT = 130;
const BASE = 150;
const FIRST = 30;
const LAST = 297;

function PhoneChart({ daily }: { daily: readonly UsageDailyRow[] }) {
  if (daily.length === 0) return null;
  const step = tickStep(Math.max(...daily.map((row) => row.total_tokens)), 2);
  const y = (value: number) => BASE - (value / (step * 2)) * HEIGHT;
  const points = daily.map((row, index) => ({
    row,
    x: daily.length === 1 ? (FIRST + LAST) / 2 : FIRST + (index * (LAST - FIRST)) / (daily.length - 1),
    y: y(row.total_tokens),
  }));
  const week = daily.length <= 7;
  const every = Math.ceil(daily.length / 7);
  const label = (day: string) => {
    const date = new Date(`${day}T00:00:00.000Z`);
    return week
      ? date.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })
      : String(date.getUTCDate());
  };
  return (
    <svg
      viewBox="0 0 322 180"
      role="img"
      aria-label={`Tokens per day from ${daily[0].day} to ${daily[daily.length - 1].day}`}
      className="block h-auto w-[calc(100%-14px)] overflow-visible fill-text-secondary text-[11px]"
    >
      {[0, 1, 2].map((line) => (
        <g key={line}>
          <line x1="22" x2="322" y1={y(line * step)} y2={y(line * step)} stroke="var(--input-line)" />
          <text x="0" y={y(line * step) + 4}>
            {tickLabel(line * step)}
          </text>
        </g>
      ))}
      {points.length > 1 && (
        <path d={smoothLine(points)} fill="none" stroke="var(--btn)" strokeWidth="2" />
      )}
      {points.map((point, index) => (
        <g key={point.row.day}>
          {points.length <= 10 && (
            <circle cx={point.x} cy={point.y} r="4" fill="var(--btn)" stroke="var(--m-card)" strokeWidth="2" />
          )}
          {index % every === 0 && (
            <text x={point.x} y="172" textAnchor="middle">
              {label(point.row.day)}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

function Cell({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0 bg-m-card px-4 py-3">
      <p className="text-[13px] text-text-secondary">{label}</p>
      <div className="mt-1 text-[20px] font-semibold [overflow-wrap:anywhere]">{value}</div>
    </div>
  );
}

const GRID = "mb-3.5 grid grid-cols-2 gap-0.5 overflow-hidden rounded-[22px]";

export function PhoneStats({
  tokens,
  cost,
  modelCalls,
  toolCalls,
}: Record<"tokens" | "cost" | "modelCalls" | "toolCalls", ReactNode>) {
  return (
    <div className={GRID}>
      <Cell label="Total tokens" value={tokens} />
      <Cell label="Estimated cost" value={cost} />
      <Cell label="Model calls" value={modelCalls} />
      <Cell label="Tool calls" value={toolCalls} />
    </div>
  );
}

export function PhoneChartCard({ children }: { children: ReactNode }) {
  return (
    <div className="mb-3.5 rounded-[22px] bg-m-card px-4 pb-1.5 pt-3.5">
      <p className="mb-2.5 text-[15px]">Daily usage</p>
      {children}
    </div>
  );
}

function AgentBar({ name, value, share }: { name: string; value: string; share: number }) {
  return (
    <>
      <p className="flex justify-between gap-3">
        <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
        <span className="shrink-0 text-[15px] text-text-secondary">{value}</span>
      </p>
      <span className="mt-[11px] block h-[7px] overflow-hidden rounded bg-m-track">
        <span
          className="block h-full rounded bg-m-btn"
          style={{ width: `${Math.max(0, Math.min(100, share * 100))}%` }}
        />
      </span>
    </>
  );
}

function costText(value: number | null): string {
  return value === null ? "Price not set" : money(value);
}

/** Costs per agent; the bars show tokens while a model has no price. */
function Agents({ agents, summary }: { agents: readonly UsageAgentRow[]; summary: UsageSummary }) {
  const priced =
    summary.estimated_cost !== null && agents.every((row) => row.estimated_cost !== null);
  const sizeOf = (row: UsageAgentRow) => (priced ? (row.estimated_cost ?? 0) : row.total_tokens);
  const total = Math.max(
    priced ? (summary.estimated_cost ?? 0) : summary.total_tokens,
    agents.reduce((sum, row) => sum + sizeOf(row), 0),
  );
  const rows = [...agents].sort((a, b) => sizeOf(b) - sizeOf(a));
  return (
    <section aria-labelledby="phone-by-agent">
      <h3 id="phone-by-agent" className="mb-[9px] px-3 text-[15px] text-text-secondary">
        By agent
      </h3>
      <div className="mb-0.5 rounded-[22px_22px_2px_2px] bg-m-card p-4">
        <AgentBar name="All agents" value={costText(summary.estimated_cost)} share={total > 0 ? 1 : 0} />
      </div>
      <ul className="relative mb-4 rounded-[2px_2px_22px_22px] bg-m-card pb-4 pl-[42px] pr-4 pt-3.5">
        <span
          aria-hidden="true"
          className="absolute bottom-11 left-[18px] top-0 border-l border-[var(--m-pop-divider)]"
        />
        {rows.map((row) => (
          <li key={row.agent_name} className="[&+&]:mt-[15px]">
            <AgentBar
              name={row.agent_name}
              value={costText(row.estimated_cost)}
              share={total > 0 ? sizeOf(row) / total : 0}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The Cost Manager page of a phone; the other parts are pages behind it. */
export default function PhoneCosts({
  summary,
  daily,
  agents,
}: {
  summary: UsageSummary;
  daily: readonly UsageDailyRow[];
  agents: readonly UsageAgentRow[];
}) {
  return (
    <>
      <PhoneStats
        tokens={count(summary.total_tokens)}
        cost={costText(summary.estimated_cost)}
        modelCalls={count(summary.model_calls)}
        toolCalls={count(summary.tool_calls)}
      />
      <PhoneChartCard>
        <PhoneChart daily={daily} />
      </PhoneChartCard>
      {agents.length > 0 && <Agents agents={agents} summary={summary} />}
    </>
  );
}
