"use client";

import { motion, useReducedMotion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { reviewSummary } from "@/lib/reviewState";
import type { ReviewCheck, ReviewCheckStatus, ReviewState } from "@/lib/types";
import { EASE } from "./constants";
import { StatusGlyph } from "./TeamBlock";

const CHECK_GLYPH: Record<ReviewCheckStatus, "done" | "failed" | "skipped"> = {
  passed: "done",
  failed: "failed",
  skipped: "skipped",
};

function CheckRow({ check }: { check: ReviewCheck }) {
  const muted = check.status === "skipped";
  return (
    <div className="min-w-0 py-0.5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        <StatusGlyph status={CHECK_GLYPH[check.status]} />
        <span
          className={`min-w-0 break-words text-[12px] ${muted ? "text-text-muted" : "text-text-secondary"}`}
        >
          {check.label}
        </span>
        <span className="shrink-0 text-[11px] text-text-muted">{check.status}</span>
      </div>
      {check.detail !== "" && (
        <p className="break-words pl-[26px] text-[12px] leading-5 text-text-muted">
          {check.detail}
        </p>
      )}
    </div>
  );
}

export default function QualityReviewBlock({
  state,
  embedded = false,
}: {
  state: ReviewState;
  embedded?: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const [openState, setOpenState] = useState({ finished: false, open: false });
  const running = state.runningAttempt !== null;
  const finished = !running && state.attempts.length > 0;
  const open = openState.finished === finished ? openState.open : false;
  const summary = useMemo(() => reviewSummary(state), [state]);

  if (!running && state.attempts.length === 0) return null;

  if (running) {
    return (
      <motion.div
        initial={false}
        className={embedded ? undefined : "rounded-xl bg-card px-4 py-[14px]"}
      >
        <div className="flex min-h-11 items-center gap-2.5 text-[13px] text-text-muted sm:min-h-0">
          <StatusGlyph status="working" />
          <span>Quality review running...</span>
        </div>
      </motion.div>
    );
  }

  const bodyContent = (
    <div className="flex flex-col gap-2 pt-2.5">
      {state.attempts.map((attempt) => (
        <div key={attempt.attempt} className="min-w-0 rounded-md">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="shrink-0 text-[13px] font-medium text-text">
              {`Attempt ${attempt.attempt}`}
            </span>
            {attempt.revision_requested && (
              <span className="text-[11px] text-text-muted">
                Revision requested
              </span>
            )}
          </div>
          <div className="flex flex-col pt-1">
            {attempt.checks.map((check) => (
              <CheckRow key={check.id} check={check} />
            ))}
          </div>
          {attempt.feedback !== null && attempt.feedback !== "" && (
            <p className="break-words pl-[26px] text-[12px] leading-5 text-text-muted">
              {attempt.feedback}
            </p>
          )}
        </div>
      ))}
      <p
        className={`text-[12px] font-medium ${summary.failed ? "text-amber-text" : "text-green"}`}
      >
        {summary.failed ? "Final result: failed" : "Final result: passed"}
      </p>
    </div>
  );

  return (
    <motion.div
      initial={false}
      className={embedded ? undefined : "rounded-xl bg-card px-4 py-[14px]"}
    >
      {embedded ? (
        <div className="flex min-w-0 flex-col gap-0.5 text-[13px]">
          <span className="font-medium text-text">Quality review</span>
          <span className="truncate text-[12px] text-text-muted">
            {summary.label}
          </span>
        </div>
      ) : (
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? "Hide quality review" : "Show quality review"}
          onClick={() => setOpenState({ finished, open: !open })}
          className="flex min-h-11 w-full items-center gap-2.5 text-left text-[13px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue sm:min-h-0"
        >
          <span className="min-w-0 flex-1 truncate font-medium text-text">
            {summary.label}
          </span>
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
