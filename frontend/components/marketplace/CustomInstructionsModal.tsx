"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  MAX_CUSTOM_INSTRUCTIONS,
  type InstalledAgent,
} from "@/lib/marketplaceApi";

type Props = {
  agent: InstalledAgent | null;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (text: string) => void;
};

type Draft = { key: string; text: string };

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
    ),
  );
}

export default function CustomInstructionsModal({
  agent,
  busy,
  error,
  onClose,
  onSave,
}: Props) {
  const reducedMotion = useReducedMotion();
  const titleId = useId();
  const textId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const isOpen = agent !== null;
  const text =
    agent === null
      ? ""
      : draft?.key === agent.key
        ? draft.text
        : agent.custom_instructions ?? "";

  function updateDraft(value: string): void {
    if (agent !== null) setDraft({ key: agent.key, text: value });
  }

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocusRef.current?.focus();
    };
  }, [isOpen]);

  const handleClose = useCallback(() => {
    if (busy) return;
    onClose();
  }, [busy, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        handleClose();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (dialog === null) return;
      const focusable = getFocusable(dialog);
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, handleClose]);

  const dialogMotion = reducedMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, scale: 0.98 },
        animate: { opacity: 1, scale: 1 },
        exit: { opacity: 0, scale: 0.98 },
      };

  return (
    <AnimatePresence>
      {agent !== null && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0.01 : 0.2 }}
        >
          <button
            type="button"
            aria-label="Close custom instructions"
            className="absolute inset-0 bg-black/60"
            onClick={handleClose}
          />
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            {...dialogMotion}
            transition={{ duration: reducedMotion ? 0.01 : 0.2 }}
            className="relative z-10 flex max-h-[85vh] w-[min(100%-32px,640px)] flex-col overflow-hidden rounded-xl border-[0.5px] border-border bg-card text-text shadow-none"
          >
            <div className="shrink-0 border-b-[0.5px] border-border px-5 py-4 sm:px-6">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 id={titleId} className="text-[18px] font-semibold leading-snug text-text-heading">
                    Custom instructions
                  </h2>
                  <p className="mt-2 text-[12px] text-text-secondary">{agent.name}</p>
                </div>
                <button
                  ref={closeRef}
                  type="button"
                  aria-label="Close"
                  onClick={handleClose}
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border-[0.5px] border-border text-text-secondary transition-colors hover:bg-hover-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
                >
                  <X size={16} strokeWidth={1.8} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
              <label htmlFor={textId} className="text-[12px] font-medium text-text-heading">
                Extra guidance for this agent
              </label>
              <p className="mt-1 text-[12px] leading-relaxed text-text-secondary">
                Reference data only. It cannot change tools, approvals or safety rules.
              </p>
              <textarea
                id={textId}
                value={text}
                onChange={(event) => updateDraft(event.target.value)}
                maxLength={MAX_CUSTOM_INSTRUCTIONS}
                rows={8}
                className="mt-3 w-full resize-y rounded-lg border-[0.5px] border-border bg-bg/40 px-3.5 py-3 text-[13px] leading-relaxed text-text placeholder:text-text-faint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
                placeholder="Add optional guidance for this agent…"
              />
              <p className="mt-2 text-right text-[11px] text-text-faint" aria-live="polite">
                {`${text.length}/${MAX_CUSTOM_INSTRUCTIONS}`}
              </p>
            </div>

            <div className="shrink-0 border-t-[0.5px] border-border px-5 py-4 sm:px-6">
              {error !== null && (
                <p
                  role="alert"
                  className="mb-3 rounded-lg border-[0.5px] border-amber-divider bg-amber-bg px-3.5 py-2.5 text-[12px] text-amber-text"
                >
                  {error}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => updateDraft("")}
                  className="min-h-11 rounded-[10px] px-3 py-2 text-[13px] text-text-secondary transition-colors hover:bg-hover-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Clear
                </button>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleClose}
                    className="min-h-11 rounded-[10px] border-[0.5px] border-border-strong px-4 py-2 text-[13px] text-text-secondary transition-colors hover:bg-hover-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onSave(text)}
                    className="min-h-11 rounded-[10px] bg-blue px-4 py-2 text-[13px] text-btn-text transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue motion-reduce:transition-none"
                  >
                    {busy ? "Saving…" : "Save"}
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
