"use client";

import { motion, useReducedMotion } from "framer-motion";
import { Check, ChevronDown, X } from "lucide-react";
import { useMemo, useState } from "react";
import {
  agentViews,
  dependencyHint,
  subtaskViews,
  subtasksForAgent,
  teamSummary,
} from "@/lib/teamState";
import type {
  SubtaskStatus,
  SubtaskView,
  TeamAgentViewStatus,
  TeamState,
} from "@/lib/types";
import { EASE } from "./constants";

export type GlyphStatus = TeamAgentViewStatus | SubtaskStatus;

export function StatusGlyph({ status }: { status: GlyphStatus }) {
  if (status === "done") {
    return (
      <span className="flex size-4 shrink-0 items-center justify-center">
        <Check size={16} strokeWidth={2} className="text-green" aria-hidden="true" />
      </span>
    );
  }
  if (status === "failed" || status === "skipped") {
    return (
      <span className="flex size-4 shrink-0 items-center justify-center">
        <X size={16} strokeWidth={2} className="text-amber-text" aria-hidden="true" />
      </span>
    );
  }
  if (status === "working") {
    return (
      <span className="flex size-4 shrink-0 items-center justify-center">
        <span
          className="size-2 animate-pulse rounded-full bg-chip-text"
          aria-label="In progress"
        />
      </span>
    );
  }
  return (
    <span className="flex size-4 shrink-0 items-center justify-center">
      <span className="size-1.5 rounded-full bg-text-faint" aria-hidden="true" />
    </span>
  );
}

function SubtaskRow({
  row,
  subtasks,
}: {
  row: SubtaskView;
  subtasks: SubtaskView[];
}) {
  const hint = dependencyHint(row, subtasks);
  return (
    <div className="min-w-0 py-0.5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        <StatusGlyph status={row.status} />
        <span className="min-w-0 text-[12px] text-text-secondary">{row.title}</span>
        <span className="shrink-0 text-[11px] text-text-muted">{row.status}</span>
        {hint !== "" && (
          <span className="text-[11px] text-text-faint">{hint}</span>
        )}
      </div>
      {row.error !== null && row.error !== "" && (
        <p className="pl-[26px] text-[12px] leading-5 text-amber-text">
          {row.error}
        </p>
      )}
    </div>
  );
}

export default function TeamBlock({
  team,
  subtasks,
  finished,
  embedded = false,
}: {
  team: TeamState["team"];
  subtasks: TeamState["subtasks"];
  finished: boolean;
  embedded?: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const [openState, setOpenState] = useState({ finished, open: !finished });
  const open = openState.finished === finished ? openState.open : !finished;
  const state = useMemo<TeamState>(() => ({ team, subtasks }), [team, subtasks]);
  const agents = useMemo(() => agentViews(state), [state]);
  const rows = useMemo(() => subtaskViews(state), [state]);
  const summary = useMemo(() => teamSummary(state), [state]);

  if (agents.length === 0 && rows.length === 0) return null;

  const assigned = new Set<string>();
  const groups = agents.map((agent) => {
    const own = subtasksForAgent(rows, agent);
    for (const row of own) assigned.add(row.id);
    return { agent, rows: own };
  });
  const unassigned = rows.filter((row) => !assigned.has(row.id));

  const bodyContent = (
    <div className="flex flex-col gap-2 pt-2.5">
      {groups.map(({ agent, rows: own }) => (
        <div key={agent.instanceId || agent.key} className="min-w-0 rounded-md">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <StatusGlyph status={agent.status} />
            <span className="shrink-0 text-[13px] font-medium text-text">
              {agent.name}
            </span>
            <span className="shrink-0 text-[12px] text-text-muted">
              {agent.status}
            </span>
          </div>
          {agent.error !== null && agent.error !== "" && (
            <p className="pl-[26px] text-[12px] leading-5 text-amber-text">
              {agent.error}
            </p>
          )}
          {agent.output !== null && agent.output !== "" && (
            <p
              className="truncate pl-[26px] text-[12px] text-text-muted"
              title={agent.output}
            >
              {agent.output}
            </p>
          )}
          {own.length > 0 && (
            <div className="flex flex-col pl-[26px] pt-1">
              {own.map((row) => (
                <SubtaskRow key={row.id} row={row} subtasks={rows} />
              ))}
            </div>
          )}
        </div>
      ))}

      {unassigned.length > 0 && (
        <div className="min-w-0 rounded-md">
          <p className="text-[13px] font-medium text-text">Subtasks</p>
          <div className="flex flex-col pt-1">
            {unassigned.map((row) => (
              <SubtaskRow key={row.id} row={row} subtasks={rows} />
            ))}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <motion.div
      initial={false}
      className={embedded ? undefined : "rounded-xl bg-card px-4 py-[14px]"}
    >
      {embedded ? (
        <div className="flex min-w-0 flex-col gap-0.5 text-[13px]">
          <span className="font-medium text-text">Team</span>
          <span className="truncate text-[12px] text-text-muted">
            {finished ? summary : `${agents.length} agents · ${rows.length} subtasks`}
          </span>
        </div>
      ) : (
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? "Hide team" : "Show team"}
          onClick={() => setOpenState({ finished, open: !open })}
          className="flex min-h-11 w-full items-center gap-2.5 text-left text-[13px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue sm:min-h-0"
        >
          <span className="min-w-0 flex-1 truncate font-medium text-text">
            {finished ? summary : "Team"}
          </span>
          {!finished && (
            <span className="shrink-0 text-[12px] text-text-muted">
              {`${agents.length} agents · ${rows.length} subtasks`}
            </span>
          )}
          <motion.span
            animate={{ rotate: open ? 180 : 0 }}
            transition={{ duration: reducedMotion ? 0.01 : 0.3, ease: EASE }}
            className="inline-flex shrink-0 text-text-muted"
          >
            <ChevronDown size={16} aria-hidden="true" />
          </motion.span>
        </button>
      )}

      {embedded ? (
        bodyContent
      ) : (
        <motion.div
          initial={false}
          animate={open ? { height: "auto", opacity: 1 } : { height: 0, opacity: 0 }}
          transition={{ duration: reducedMotion ? 0.01 : 0.25, ease: EASE }}
          className="overflow-hidden"
        >
          {bodyContent}
        </motion.div>
      )}
    </motion.div>
  );
}
