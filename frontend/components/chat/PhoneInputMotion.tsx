"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";

/** How far the buttons slide. */
const SLIDE = 12;
/** cut off at the lower edge of the input: the buttons come out from under it */
const cut = (top: number) => `inset(${top}px -20px -20px -20px)`;

/**
 * "+" and the model below the input of a phone while somebody types: a short, light slide out of the input.
 * They hang below the nearest positioned parent (the input) and never push it. Nothing else moves.
 */
export default function RowBelow({ shown, inBox = false, children }: { shown: boolean; /** the parent is the box with the line around it */ inBox?: boolean; children: ReactNode }) {
  const reducedMotion = useReducedMotion();
  const slide = reducedMotion ? 0 : SLIDE;
  return (
    // the menu of "+" takes this box as its anchor, so it opens above the input
    <div className={`pointer-events-none absolute ${inBox ? "-inset-px" : "inset-0"}`}>
      <div className="h-full" />
      <AnimatePresence initial={false}>
        {shown && (
          <motion.div
            key="row"
            className="pointer-events-auto flex h-[44px] items-end justify-between"
            initial={{ y: -slide, opacity: 0, clipPath: cut(slide) }}
            // without a cut at the end: the menu of "+" is inside
            animate={{ y: 0, opacity: 1, clipPath: cut(0), transitionEnd: { clipPath: "none" } }}
            exit={{ y: -slide, opacity: 0, clipPath: [cut(0), cut(slide)], pointerEvents: "none" }}
            transition={{ duration: 0.2, ease: "easeOut" }}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
