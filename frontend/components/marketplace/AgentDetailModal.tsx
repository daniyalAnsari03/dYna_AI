"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import { friendlyErrorMessage } from "@/lib/api";
import { getMarketplaceAgent, type CatalogAgentDetail } from "@/lib/marketplaceApi";

type Props = {
  agentKey: string | null;
  installed: boolean;
  busy: boolean;
  installError: string | null;
  onClose: () => void;
  onInstall: (key: string) => void;
};

type LoadResult = {
  id: string;
  detail: CatalogAgentDetail | null;
  error: string | null;
};

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
    ),
  );
}

function TextList({ label, items }: { label: string; items: string[] }) {
  return (
    <div>
      <h3 className="text-[11px] font-medium uppercase tracking-[0.06em] text-text-faint">
        {label}
      </h3>
      <ul className="mt-2 list-disc space-y-1 pl-[22px]">
        {items.map((item) => (
          <li key={item} className="text-[13px] leading-relaxed text-text-secondary">
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function AgentDetailModal({
  agentKey,
  installed,
  busy,
  installError,
  onClose,
  onInstall,
}: Props) {
  const reducedMotion = useReducedMotion();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [result, setResult] = useState<LoadResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  const requestId = `${agentKey ?? ""}:${attempt}`;
  const ready = result?.id === requestId;
  const detail = ready && result !== null ? result.detail : null;
  const error = ready && result !== null ? result.error : null;
  const loading = agentKey !== null && !ready;

  useEffect(() => {
    if (agentKey === null) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocusRef.current?.focus();
    };
  }, [agentKey]);

  useEffect(() => {
    if (agentKey === null) return;
    const controller = new AbortController();
    const id = `${agentKey}:${attempt}`;
    void getMarketplaceAgent(agentKey, controller.signal)
      .then((row) => {
        if (!controller.signal.aborted) setResult({ id, detail: row, error: null });
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setResult({ id, detail: null, error: friendlyErrorMessage(reason) });
        }
      });
    return () => controller.abort();
  }, [agentKey, attempt]);

  const handleClose = useCallback(() => {
    if (busy) return;
    onClose();
  }, [busy, onClose]);

  useEffect(() => {
    if (agentKey === null) return;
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
  }, [agentKey, handleClose]);

  const dialogMotion = reducedMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, scale: 0.98 },
        animate: { opacity: 1, scale: 1 },
        exit: { opacity: 0, scale: 0.98 },
      };

  return (
    <AnimatePresence>
      {agentKey !== null && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0.01 : 0.2 }}
        >
          <button
            type="button"
            aria-label="Close agent details"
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
            className="relative z-10 flex max-h-[85vh] w-[min(100%-32px,760px)] flex-col overflow-hidden rounded-xl border-[0.5px] border-border bg-card text-text shadow-none"
          >
            <div className="shrink-0 border-b-[0.5px] border-border px-5 py-4 sm:px-6">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 id={titleId} className="text-[18px] font-semibold leading-snug text-text-heading">
                    {detail?.name ?? "Agent details"}
                  </h2>
                  <p className="mt-2 text-[12px] text-text-secondary">
                    {detail
                      ? `${detail.category} · Version ${detail.version}`
                      : "Marketplace agent"}
                  </p>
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
              {loading ? (
                <DelayedSkeleton>
                  <div className="space-y-3">
                    {[92, 78, 85, 60].map((width) => (
                      <Skeleton key={width} className="h-3.5" style={{ width: `${width}%` }} />
                    ))}
                  </div>
                </DelayedSkeleton>
              ) : error !== null ? (
                <div
                  role="alert"
                  className="rounded-lg border-[0.5px] border-amber-divider bg-amber-bg px-3.5 py-3 text-[13px] text-amber-text"
                >
                  <p>{error}</p>
                  <button
                    type="button"
                    onClick={() => setAttempt((value) => value + 1)}
                    className="mt-3 min-h-11 rounded-[10px] border-[0.5px] border-border-strong px-3.5 py-2 text-text-secondary transition-colors hover:bg-hover-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
                  >
                    Retry
                  </button>
                </div>
              ) : detail !== null ? (
                <div className="space-y-5">
                  <p className="text-[13px] leading-relaxed text-text-secondary">
                    {detail.description}
                  </p>
                  <TextList label="Responsibilities" items={detail.responsibilities} />
                  <TextList label="Example tasks" items={detail.example_tasks} />
                  <div>
                    <h3 className="text-[11px] font-medium uppercase tracking-[0.06em] text-text-faint">
                      Supported tools
                    </h3>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {detail.allowed_tools.map((tool) => (
                        <span
                          key={tool}
                          className="rounded-md bg-chip-bg px-2 py-1 text-[11px] text-chip-text"
                        >
                          {tool}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div>
                    <h3 className="text-[11px] font-medium uppercase tracking-[0.06em] text-text-faint">
                      Role instructions
                    </h3>
                    <p className="mt-2 whitespace-pre-wrap rounded-lg border-[0.5px] border-border bg-bg/40 px-3.5 py-3 text-[13px] leading-relaxed text-text-secondary">
                      {detail.instructions}
                    </p>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="shrink-0 border-t-[0.5px] border-border px-5 py-4 sm:px-6">
              {installError !== null && (
                <p
                  role="alert"
                  className="mb-3 rounded-lg border-[0.5px] border-amber-divider bg-amber-bg px-3.5 py-2.5 text-[12px] text-amber-text"
                >
                  {installError}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={handleClose}
                  className="min-h-11 rounded-[10px] border-[0.5px] border-border-strong px-4 py-2 text-[13px] text-text-secondary transition-colors hover:bg-hover-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={installed || busy || loading || detail === null}
                  onClick={() => {
                    if (detail) onInstall(detail.key);
                  }}
                  className="min-h-11 rounded-[10px] bg-blue px-4 py-2 text-[13px] text-btn-text transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue motion-reduce:transition-none"
                >
                  {installed ? "Installed" : busy ? "Adding…" : "Add to workspace"}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
