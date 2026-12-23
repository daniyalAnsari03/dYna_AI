"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Fragment, useState, type ReactNode } from "react";
import Icon from "@/components/ui/icons";
import { stepName, stepsHeadline, type StepGroup, type ToolStep } from "@/lib/toolSteps";
import { useIsPhone } from "@/lib/useIsPhone";
import { EASE, REPLY_SIZE } from "./constants";
import StepsSheet from "./StepsSheet";
import { ThinkingMark } from "./Thinking";

const FOCUS = "ui-focus";

/** Closed content is not rendered, so long previews cost nothing until opened. */
function Reveal({ open, children }: { open: boolean; children: ReactNode }) {
  const reducedMotion = useReducedMotion();
  if (!open) return null;
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: reducedMotion ? 0.01 : 0.2, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <Icon
      name="chevronRight"
      size={14}
      className={`transition-transform duration-150 motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
    />
  );
}

function StepPanel({ title, groups }: { title: string; groups: StepGroup[] }) {
  if (groups.length === 0) return null;
  return (
    <div className="rounded-[10px] bg-card-strip px-3 py-2.5 text-[13px] leading-[1.5]">
      <p className="text-text-secondary">{title}</p>
      {/* One grid for all groups, so every value starts on the same line. */}
      <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-1.5">
        {groups.map((group, index) => (
          <Fragment key={index}>
            {group.title !== null && (
              <div className="col-span-2 mt-2 flex items-center gap-3 text-text-secondary">
                {group.title}
                <span aria-hidden="true" className="h-px flex-1 bg-card-line" />
              </div>
            )}
            {group.fields.map((field, position) => (
              <div key={position} className="contents">
                <dt className="max-w-[140px] break-words text-text-secondary">{field.label}</dt>
                <dd className="whitespace-pre-wrap break-words text-text">{field.value}</dd>
              </div>
            ))}
          </Fragment>
        ))}
      </dl>
    </div>
  );
}

function StepRow({ step, defaultOpen }: { step: ToolStep; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const [rawOpen, setRawOpen] = useState(false);
  if (step.note !== null) {
    return (
      <p className={`px-3 py-2.5 ${REPLY_SIZE} leading-[1.5] text-step`}>
        {step.note}
        {step.detail !== null && <span className="ml-2 text-step-name">{step.detail}</span>}
        {step.status === "failed" && <span className="ml-2 text-[12px] text-bad">Not finished</span>}
      </p>
    );
  }
  return (
    <div className="px-3 py-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={`flex min-h-9 w-full min-w-0 items-center gap-1.5 rounded-md text-left ${REPLY_SIZE} leading-[1.5] text-step transition-colors hover:text-text motion-reduce:transition-none ${FOCUS}`}
      >
        <span className="shrink-0">
          {stepName(step)}
        </span>
        {step.detail !== null && <span className="min-w-0 truncate text-step-name">{step.detail}</span>}
        <Chevron open={open} />
        {step.status !== "ok" && (
          <span className={`ml-auto shrink-0 text-[12px] ${step.status === "failed" ? "text-bad" : ""}`}>
            {step.status === "failed" ? "Failed" : "Running"}
          </span>
        )}
      </button>
      <Reveal open={open}>
        <div className="flex flex-col gap-2 pb-2 pt-1">
          <StepPanel title="Request" groups={step.request} />
          <StepPanel title="Response" groups={step.response} />
          {step.raw !== null && (
            <div>
              <button
                type="button"
                aria-expanded={rawOpen}
                onClick={() => setRawOpen((current) => !current)}
                className={`flex min-h-8 items-center gap-1.5 rounded-md px-1 text-[12px] text-text-secondary hover:text-text ${FOCUS}`}
              >
                <Chevron open={rawOpen} />
                Raw data
              </button>
              <Reveal open={rawOpen}>
                <pre className="mt-1 max-h-[280px] overflow-auto whitespace-pre-wrap break-words rounded-[10px] bg-card-strip px-3 py-2.5 font-mono text-[12px] leading-[1.5] text-text-secondary">
                  {step.raw}
                </pre>
              </Reveal>
            </div>
          )}
        </div>
      </Reveal>
    </div>
  );
}

/**
 * Lists the reader opened, by their first step: an answer is drawn anew when
 * the next question is asked, and its steps must stay as they were.
 */
const openLists = new Set<string>();

export function forgetOpenSteps(): void {
  openLists.clear();
}

/** Collapsible steps above the answer: one line, the whole list on click. */
export default function ToolSteps({
  steps,
  defaultOpen = false,
  showMark = false,
}: {
  steps: ToolStep[];
  defaultOpen?: boolean;
  /** The logo shows beside the line while the agent works and hides when it is done. */
  showMark?: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const phone = useIsPhone();
  const listId = steps[0]?.id ?? "";
  const [open, setOpenState] = useState(() => defaultOpen || openLists.has(listId));
  const setOpen = (next: boolean) => {
    // the sheet of a phone covers the chat, so it never opens by itself
    if (next && !phone) openLists.add(listId);
    else openLists.delete(listId);
    setOpenState(next);
  };
  if (steps.length === 0) return null;
  const headline = stepsHeadline(steps);
  return (
    <div className="flex min-w-0 flex-col">
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${open ? "Hide" : "Show"} steps: ${headline}`}
        onClick={() => setOpen(!open)}
        className={`flex min-h-[26px] w-fit max-w-full items-center gap-2 rounded-md text-left ${REPLY_SIZE} text-step transition-colors duration-150 hover:text-text max-lg:min-h-[18px] max-lg:hover:text-step ${showMark ? "max-lg:gap-[9px]" : ""} ${FOCUS}`}
      >
        {showMark && <ThinkingMark />}
        {/* The line changes softly from one step to the next. */}
        <AnimatePresence initial={false} mode="wait">
          <motion.span
            key={headline}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0.01 : 0.15, ease: EASE }}
            className="truncate"
          >
            {headline}
          </motion.span>
        </AnimatePresence>
        <Chevron open={open && !phone} />
      </button>
      {phone && (
        <StepsSheet open={open} title={headline} steps={steps} onClose={() => setOpen(false)} />
      )}
      <Reveal open={open && !phone}>
        <div className="mt-2 divide-y divide-card-line overflow-hidden rounded-[14px] border border-card-line bg-card">
          {steps.map((step) => (
            <StepRow key={step.id} step={step} defaultOpen={false} />
          ))}
        </div>
      </Reveal>
    </div>
  );
}
