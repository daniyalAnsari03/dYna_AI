"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";
import Icon from "@/components/ui/icons";
import { EASE_OUT } from "@/components/ui/Modal";

/** The box around the rows of a popup list. */
export const LIST = "ui-tile !px-[18px] !py-0";
/** A line between two rows of that list. */
export const LINE = "[&+&]:border-t [&+&]:border-input-line";

export function Chevron({ open }: { open: boolean }) {
  return (
    <Icon
      name="chevronDown"
      size={16}
      className={`text-text-secondary transition-transform duration-150 ease-out motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
    />
  );
}

/** The part of a row that opens below it. */
export function Expand({ open, children }: { open: boolean; children: ReactNode }) {
  const reducedMotion = useReducedMotion();
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: reducedMotion ? 0.01 : 0.24, ease: EASE_OUT }}
          className="overflow-hidden"
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
