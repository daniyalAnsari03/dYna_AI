"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { partFinished, type RunActivity, type RunGroup } from "@/lib/runSteps";
import { appWindows } from "@/lib/mcpApp";
import { loadedDatabase } from "@/lib/toolSteps";
import { REPLY_SIZE, STEP_MOTION } from "./constants";
import McpApp from "./McpApp";
import DataCards, { cardSeconds, dataCards } from "./DataCards";
import StreamedText from "./StreamedText";
import { ThinkingMark } from "./Thinking";
import { withoutToolNote } from "./toolNote";
import ToolSteps from "./ToolSteps";

type Stage = "step" | "words" | "all";

const LINE =
  `flex min-h-[26px] min-w-0 items-center gap-[9px] ${REPLY_SIZE} text-step max-lg:min-h-[18px]`;

/**
 * The approval card opens out of the steps line and, once decided, folds back
 * into it. The approved call is then one of the steps, so no card stays.
 */
function ApprovalSlot({ id, children }: { id: string | null; children: ReactNode }) {
  const reducedMotion = useReducedMotion();
  const folded = reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0, y: -10, scale: 0.97 };
  return (
    <AnimatePresence mode="wait">
      {id !== null && (
        <motion.div
          key={id}
          initial={folded}
          animate={reducedMotion ? { opacity: 1 } : { opacity: 1, height: "auto", y: 0, scale: 1 }}
          exit={{ ...folded, pointerEvents: "none" }}
          transition={{ duration: reducedMotion ? 0.01 : STEP_MOTION.approval, ease: STEP_MOTION.ease }}
          className="min-w-0 origin-top overflow-hidden"
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

type StepGroupProps = {
  index: number;
  group: RunGroup;
  topStep: ReactNode;
  source: string | null;
  live: boolean;
  working: boolean;
  approvalId: string | null;
  approval: ReactNode;
  onShown: (index: number) => void;
};

function StepGroup({
  index,
  group,
  topStep,
  source,
  live,
  working,
  approvalId,
  approval,
  onShown,
}: StepGroupProps) {
  const reducedMotion = useReducedMotion();
  // Decided once: a group that is on screen never plays its entrance again.
  const [animate] = useState(live && !reducedMotion);
  const [stage, setStage] = useState<Stage>(!animate ? "all" : topStep !== null ? "step" : "words");
  const showSteps = useCallback(() => setStage("all"), []);
  const nothingToSay = group.intro === null;

  useEffect(() => {
    if (stage !== "step") return;
    const timer = setTimeout(() => setStage(nothingToSay ? "all" : "words"), STEP_MOTION.dwellMs);
    return () => clearTimeout(timer);
  }, [stage, nothingToSay]);

  const complete = stage === "all" || (stage === "words" && nothingToSay);
  useEffect(() => {
    if (complete) onShown(index);
  }, [complete, index, onShown]);

  // Every step of this part is done and the agent is writing the next one:
  // the mark goes below the part. A short wait, so it does not flicker when
  // another step follows at once.
  const resting = working && complete && approvalId === null && partFinished(group);
  const [rested, setRested] = useState(false);
  if (!resting && rested) setRested(false);
  useEffect(() => {
    if (!resting) return;
    const timer = setTimeout(() => setRested(true), STEP_MOTION.dwellMs);
    return () => clearTimeout(timer);
  }, [resting]);
  const writing = resting && rested;

  const enter = animate ? "ui-step-in" : "";
  return (
    <>
      {topStep !== null && (
        <div className={`${LINE} !gap-0 ${enter}`}>
          {/* the mark leaves softly when it moves down to the steps line */}
          <AnimatePresence initial={false}>
            {working && !complete && (
              <motion.span
                key="mark"
                exit={{ opacity: 0, width: 0, marginRight: 0 }}
                transition={{ duration: reducedMotion ? 0.01 : 0.3, ease: STEP_MOTION.ease }}
                className="mr-[9px] flex w-5 shrink-0 overflow-hidden"
              >
                <ThinkingMark />
              </motion.span>
            )}
          </AnimatePresence>
          {/* it does not open, so a phone shows all of it on more lines */}
          <span className="min-w-0 truncate max-lg:whitespace-normal">{topStep}</span>
        </div>
      )}
      {group.intro !== null && stage !== "step" && (
        <StreamedText content={withoutToolNote(group.intro.split("\n")).join("\n")} animate={animate} onSettled={showSteps} />
      )}
      {complete && (
        <>
          <div className={enter}>
            <ToolSteps steps={group.steps} showMark={working && !writing} />
          </div>
          <ApprovalSlot id={approvalId}>{approval}</ApprovalSlot>
          <DataCards toolCalls={group.calls} source={source} animate={animate} />
          {appWindows(group.calls).map((item) => (
            <div key={item.callId} className={`flex min-w-0 flex-col gap-3 ${enter}`}>
              <McpApp item={item} />
            </div>
          ))}
          {writing && <ThinkingLine text="Thinking" />}
        </>
      )}
    </>
  );
}

/** Before the first step: the breathing mark and one word. */
function ThinkingLine({ text }: { text: string }) {
  return (
    <div role="status" aria-live="polite" className={`${LINE} ui-fade-in`}>
      <ThinkingMark />
      {text}
    </div>
  );
}

/**
 * One run in the order it happened: the first step, what the agent wrote,
 * then its steps and cards, then what it wrote next, and so on. During a live
 * run each part appears after the one above it is finished. The final answer
 * is shown by the caller, once `onReady` says that nothing is left to show.
 */
export default function RunTimeline({
  activity,
  working = false,
  live = false,
  statusText = "Thinking",
  approvalId = null,
  approval = null,
  onReady,
}: {
  activity: RunActivity;
  /** True while the agent is still working: the mark shows on the last line. */
  working?: boolean;
  /** True for a run started on this page: the parts appear one after another. */
  live?: boolean;
  /** Shown before the first step. */
  statusText?: string;
  /** The approval waiting now, shown right under the steps line. */
  approvalId?: string | null;
  approval?: ReactNode;
  onReady?: () => void;
}) {
  const { top, groups } = activity;
  // Groups that were already there when the chat was opened do not play.
  const [quiet] = useState(live ? 0 : groups.length);
  const [shown, setShown] = useState(quiet - 1);
  const [open, setOpen] = useState(Math.max(0, quiet - 1));
  const cardsAt = useRef({ key: "", time: 0 });
  const markShown = useCallback(
    (index: number) => setShown((current) => Math.max(current, index)),
    [],
  );
  const last = groups.length - 1;
  const cardTime = shown >= quiet ? cardSeconds(dataCards(groups[shown]?.calls ?? [])) : 0;

  // The next group, or the answer, waits for the cards of the one above.
  useEffect(() => {
    if (last >= 0 && shown < Math.min(open, last)) return;
    const key = `${shown}:${cardTime}`;
    if (cardsAt.current.key !== key) cardsAt.current = { key, time: Date.now() };
    const timer = setTimeout(
      () => {
        if (open < last) setOpen(open + 1);
        else if (!working) onReady?.();
      },
      Math.max(0, cardsAt.current.time + cardTime * 1000 - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [cardTime, last, onReady, open, shown, working]);

  if (groups.length === 0) {
    if (!working && approvalId === null) return null;
    return (
      <>
        {working && <ThinkingLine text={statusText} />}
        <ApprovalSlot id={approvalId}>{approval}</ApprovalSlot>
      </>
    );
  }

  const source = loadedDatabase(groups.flatMap((group) => group.calls));
  const visible = groups.slice(0, open + 1);
  return (
    <>
      {visible.map((group, index) => (
        <StepGroup
          key={index}
          index={index}
          group={group}
          source={source}
          topStep={
            index === 0 && top !== null ? (
              <>
                {top.text}
                {top.detail !== null && <span className="ml-1.5 text-step-name">{top.detail}</span>}
              </>
            ) : null
          }
          live={index >= quiet}
          working={working && index === visible.length - 1}
          approvalId={index === last ? approvalId : null}
          approval={index === last ? approval : null}
          onShown={markShown}
        />
      ))}
    </>
  );
}
