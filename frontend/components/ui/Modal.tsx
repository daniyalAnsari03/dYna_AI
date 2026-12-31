"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useIsPhone } from "@/lib/useIsPhone";
import { enterAgain } from "@/lib/pageEnter";
import { useVisit } from "@/lib/useVisit";
import { useSheetDrag } from "./useSheetDrag";
import { tInBusiness } from "@/lib/businessWords";

/** ease-out cubic, the one curve of the approved motion */
export const EASE_OUT = [0.215, 0.61, 0.355, 1] as const;

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

// Popups can open on top of each other (evidence over Analytics, a confirm
// over a connector). Only the topmost one reacts to Escape and Tab.
const stack: symbol[] = [];
export const isModalOpen = () => stack.length > 0;
/** Lies on top of everything that is open now; gives back a way to ask that, and a way to leave. */
export function lieOnTop(): { onTop: () => boolean; leave: () => void } {
  const id = Symbol("modal");
  stack.push(id);
  return {
    onTop: () => stack[stack.length - 1] === id,
    leave: () => {
      const index = stack.indexOf(id);
      if (index !== -1) stack.splice(index, 1);
    },
  };
}

const CloseContext = createContext<() => void>(() => {});
/** Closes the popup this component is in. */
export const useModalClose = () => useContext(CloseContext);

type ModalProps = {
  open: boolean;
  onClose: () => void;
  /** id of the visible title, or a plain label */
  labelledBy?: string;
  label?: string;
  children: ReactNode;
  /** size, padding and radius of the box */
  className?: string;
  /** true while a request runs: outside click and Escape do nothing */
  closeDisabled?: boolean;
  /** CSS selector of the element focused on open */
  initialFocus?: string;
  /**
   * "page": full screen on phones, centred popup on larger screens;
   * "sheet": slides up from the bottom (used on phones only)
   */
  mobile?: "popup" | "page" | "sheet";
  /** a sheet with a file: as high as it may be, because that has no height of its own */
  fill?: boolean;
  /** seconds a sheet takes to go down */
  sheetLeave?: number;
  /** false: nothing behind this popup is dimmed (now) */
  dim?: boolean;
};

/** The one popup of the app: page dims, box fades in from 97% to 100%. */
export default function Modal({
  open,
  onClose,
  labelledBy,
  label,
  children,
  className = "",
  closeDisabled = false,
  initialFocus,
  mobile = "popup",
  fill = false,
  sheetLeave = 0.24,
  dim = true,
}: ModalProps) {
  const visit = useVisit();
  if (typeof document === "undefined") return null;
  // on the body, so nothing of the page can cover or cut a popup
  return createPortal(
    <AnimatePresence key={visit}>
      {open && (
        <ModalBox
          onClose={onClose}
          labelledBy={labelledBy}
          label={label}
          className={className}
          closeDisabled={closeDisabled}
          initialFocus={initialFocus}
          mobile={mobile}
          fill={fill}
          sheetLeave={sheetLeave}
          dim={dim}
        >
          {children}
        </ModalBox>
      )}
    </AnimatePresence>,
    document.body,
  );
}

function ModalBox({
  onClose,
  labelledBy,
  label,
  children,
  className,
  closeDisabled,
  initialFocus,
  mobile,
  fill,
  sheetLeave,
  dim,
}: Omit<ModalProps, "open">) {
  const reducedMotion = useReducedMotion();
  const phone = useIsPhone();
  const boxRef = useRef<HTMLDivElement>(null);
  const moveRef = useRef<HTMLDivElement>(null);
  const latest = useRef({ onClose, closeDisabled });
  const page = mobile === "page";
  const sheet = mobile === "sheet";
  // a page of a phone stands there at once, only its content comes in; so nothing of the page below shines through
  const phonePage = page && phone;
  useSheetDrag(sheet && phone, moveRef, boxRef, () => {
    if (latest.current.closeDisabled) return false;
    latest.current.onClose();
    return true;
  });

  // a page that closes leaves at once, and the one below it comes in; two pages are never seen through each other
  useEffect(() => (phonePage ? () => enterAgain(document) : undefined), [phonePage]);

  useEffect(() => {
    latest.current = { onClose, closeDisabled };
  }, [onClose, closeDisabled]);

  useEffect(() => {
    const { onTop, leave } = lieOnTop();
    const previous =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => {
      const box = boxRef.current;
      if (!box) return;
      const wanted = initialFocus ? box.querySelector<HTMLElement>(initialFocus) : null;
      (wanted ?? box).focus({ preventScroll: true });
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (!onTop() || event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        if (!latest.current.closeDisabled) latest.current.onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const box = boxRef.current;
      if (!box) return;
      const items = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (item) => item.tabIndex !== -1 && item.offsetParent !== null,
      );
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === box || !box.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !box.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
      leave();
      previous?.focus({ preventScroll: true });
    };
  }, [initialFocus]);

  const hidden = reducedMotion
    ? { opacity: 0 }
    : sheet
      ? // as one transform the phone moves it by itself, also while the content is still being made
        { transform: "translateY(100%)" }
      : phonePage
        ? { opacity: 1 }
        : { opacity: 0, scale: 0.97, y: 10 };
  const shown = reducedMotion ? { opacity: 1 } : sheet ? { transform: "translateY(0%)" } : { opacity: 1, scale: 1, y: 0 };
  const enter = { duration: reducedMotion ? 0.01 : sheet ? 0.36 : 0.24, ease: EASE_OUT };
  const leave = { duration: reducedMotion || phonePage ? 0.01 : sheet ? sheetLeave : 0.18, ease: EASE_OUT };

  const box = (
    <motion.div
      ref={boxRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      aria-label={label}
      tabIndex={-1}
      initial={hidden}
      animate={{ ...shown, transition: enter }}
      exit={{ ...hidden, transition: leave }}
      className={`relative z-10 outline-none ${
        sheet
          ? "m-sheet-box m-text flex w-full flex-col overflow-hidden rounded-t-[34px] border-t border-[var(--m-steps-line)] bg-[var(--m-steps)] text-[16px]"
          : "border border-input-line bg-modal shadow-[var(--shadow-modal)]"
      } ${sheet && fill ? "is-fill" : ""} ${page ? "m-panel max-lg:[background:var(--m-page)]" : ""} ${className ?? ""}`}
    >
      <CloseContext.Provider value={onClose}>{children}</CloseContext.Provider>
    </motion.div>
  );

  return (
    <motion.div
      className={`ui chat-page fixed inset-0 ${page ? "z-50 max-lg:z-30" : "z-50"} flex justify-center text-[15px] text-text ${
        sheet ? "items-end" : page ? "items-center max-lg:items-stretch" : "items-center p-4"
      }`}
      // a sheet only moves; its dim fades on its own below
      initial={{ opacity: sheet || phonePage ? 1 : 0 }}
      animate={{ opacity: 1, transition: enter }}
      exit={{ opacity: sheet ? 0.999 : 0, transition: leave }}
    >
      <motion.button
        type="button"
        tabIndex={-1}
        aria-label={tInBusiness("Close")}
        className={`absolute inset-0 ${sheet ? "bg-m-dim" : "bg-dim"}`}
        initial={{ opacity: sheet || !dim ? 0 : 1 }}
        animate={{ opacity: dim ? 1 : 0, transition: enter }}
        exit={{ opacity: sheet || !dim ? 0 : 1, transition: leave }}
        style={{ cursor: "default" }}
        onClick={() => {
          if (!closeDisabled) onClose();
        }}
      />
      {sheet ? (
        // the finger moves this one, opening and closing moves the sheet inside
        <div ref={moveRef} className="relative z-10 w-full will-change-transform">
          {box}
        </div>
      ) : (
        box
      )}
    </motion.div>
  );
}
