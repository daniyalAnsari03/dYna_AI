"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronDown, CircleCheck } from "lucide-react";
import { Children, Fragment, useState, type ReactNode } from "react";
import { DynaMark } from "@/components/dyna-brand";
import type { RunStatus } from "@/lib/runStatus";
import { EASE } from "./constants";

const REVIEW_FAILED_PART = " · Review note";

export default function RunStatusLine({
  status,
  children,
  initialFinished,
}: {
  status: RunStatus;
  children: ReactNode;
  initialFinished: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [markHiddenFromStart] = useState(initialFinished);
  const sections = Children.toArray(children);
  const splitReviewFailure =
    status.reviewFailed && status.text.endsWith(REVIEW_FAILED_PART);
  const mainText = splitReviewFailure
    ? status.text.slice(0, -REVIEW_FAILED_PART.length)
    : status.text;
  const textColor =
    status.tone === "danger" ? "text-amber-text" : "text-text-muted";

  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        aria-label={open ? "Hide run details" : "Show run details"}
        onClick={() => setOpen((current) => !current)}
        className="flex min-h-11 w-fit max-w-full items-center gap-2 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue sm:min-h-8"
      >
        {status.phase === "done" ? (
          !status.reviewFailed && (
            <CircleCheck size={16} strokeWidth={1.75} className="shrink-0 text-green" aria-hidden="true" />
          )
        ) : (
          <span className="relative flex size-5 shrink-0 items-center justify-center">
            {!markHiddenFromStart && (
              <motion.span
                initial={false}
                animate={{ opacity: status.showMark ? 1 : 0 }}
                transition={{
                  duration: reducedMotion ? 0.01 : 0.2,
                  ease: "easeOut",
                }}
                aria-hidden={!status.showMark}
                className="absolute inset-0 flex items-center justify-center"
              >
                <DynaMark size={20} />
              </motion.span>
            )}
          </span>
        )}

        <span
          role="status"
          aria-live="polite"
          className="relative grid min-w-0 text-[13px] leading-5"
        >
          <AnimatePresence initial={false}>
            <motion.span
              key={`${status.phase}:${status.text}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{
                duration: reducedMotion ? 0.01 : 0.2,
                ease: "easeOut",
              }}
              className="col-start-1 row-start-1 flex min-w-0 items-center"
            >
              <span className={`block ${status.phase === "done" ? "" : "truncate"} ${textColor}`}>
                {mainText}
                {splitReviewFailure && (
                  <span className="text-text-muted">{REVIEW_FAILED_PART}</span>
                )}
              </span>
            </motion.span>
          </AnimatePresence>
        </span>

        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: reducedMotion ? 0.01 : 0.3, ease: EASE }}
          className="inline-flex shrink-0 text-text-muted"
        >
          <ChevronDown size={16} aria-hidden="true" />
        </motion.span>
      </button>

      <motion.div
        inert={!open}
        initial={false}
        animate={open ? { height: "auto", opacity: 1 } : { height: 0, opacity: 0 }}
        transition={{ duration: reducedMotion ? 0.01 : 0.25, ease: EASE }}
        className="overflow-hidden"
      >
        <div className="pt-2">
          <div className="rounded-2xl border-[0.5px] border-border bg-card px-4 py-4 sm:px-5">
            <div className="flex flex-col">
              {sections.map((section, index) => (
                <Fragment key={index}>
                  {index > 0 && <div className="my-3 h-[0.5px] bg-border" />}
                  {section}
                </Fragment>
              ))}
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
