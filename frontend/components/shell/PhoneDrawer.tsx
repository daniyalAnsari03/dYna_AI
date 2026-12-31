"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, type ReactNode } from "react";
import { EASE_OUT, lieOnTop } from "@/components/ui/Modal";
import { tInBusiness } from "@/lib/businessWords";
import { useVisit } from "@/lib/useVisit";

/** The drawer from the left of a phone; the page behind it is dimmed. */
export default function PhoneDrawer({
  open,
  label,
  onClose,
  children,
}: {
  open: boolean;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const reducedMotion = useReducedMotion();
  const visit = useVisit();
  const out = reducedMotion ? 0.01 : 0.26;

  useEffect(() => {
    if (!open) return;
    const { onTop, leave } = lieOnTop();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !onTop() || event.defaultPrevented) return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      leave();
    };
  }, [open, onClose]);

  return (
    // open already when its page appears: it was open on the page before and only has to go
    <AnimatePresence key={visit} initial={false}>
      {open && (
        <motion.div
          className="fixed inset-0 z-40 lg:hidden"
          // the panel and the dim inside carry the motion
          initial={{ opacity: 1 }}
          exit={{ opacity: 1, transition: { duration: out } }}
        >
          <motion.button
            type="button"
            aria-label={tInBusiness("Close sidebar")}
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: reducedMotion ? 0.01 : 0.36, ease: EASE_OUT } }}
            exit={{ opacity: 0, transition: { duration: out, ease: EASE_OUT } }}
            className="absolute inset-0 bg-m-dim"
          />
          <motion.div
            role="dialog"
            aria-label={label}
            initial={reducedMotion ? { opacity: 0 } : { x: "-100%" }}
            animate={{
              ...(reducedMotion ? { opacity: 1 } : { x: 0 }),
              transition: { duration: reducedMotion ? 0.01 : 0.36, ease: EASE_OUT },
            }}
            exit={{
              ...(reducedMotion ? { opacity: 0 } : { x: "-100%" }),
              transition: { duration: out, ease: EASE_OUT },
            }}
            className="relative h-full w-[min(344px,88vw)]"
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
