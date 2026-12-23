"use client";

import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent } from "react";
import { useHomeMotion } from "@/components/home/HomeMotion";

const ease = [0.215, 0.61, 0.355, 1] as const;

const DEMO_URL = (process.env.NEXT_PUBLIC_DEMO_URL ?? "").trim();

const COPY = {
  title: "Watch demo",
  close: "Close demo video",
  comingSoon: "Demo video coming soon.",
  frameTitle: "dYna demo video",
} as const;

type DemoSource =
  | { kind: "iframe"; src: string }
  | { kind: "video"; src: string }
  | { kind: "empty" };

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const LOOM_ID = /^[A-Za-z0-9]+$/;
const FOCUSABLE =
  'a[href], button:not([disabled]), iframe, video, [tabindex]:not([tabindex="-1"])';

function bareHost(url: URL): string {
  return url.hostname.toLowerCase().replace(/^www\./, "");
}

function youtubeEmbed(url: URL): string | null {
  const host = bareHost(url);
  let id: string | null = null;

  if (host === "youtu.be") {
    id = url.pathname.split("/").filter(Boolean)[0] ?? null;
  } else if (
    host === "youtube.com" ||
    host === "m.youtube.com" ||
    host === "music.youtube.com"
  ) {
    if (/^\/watch\/?$/.test(url.pathname)) {
      id = url.searchParams.get("v");
    } else {
      const match = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/?#]+)/);
      id = match ? match[1] : null;
    }
  }

  return id !== null && YOUTUBE_ID.test(id)
    ? `https://www.youtube.com/embed/${id}`
    : null;
}

function loomEmbed(url: URL): string | null {
  if (bareHost(url) !== "loom.com") return null;

  const match = url.pathname.match(/^\/(?:share|embed|v)\/([A-Za-z0-9]+)/);
  const id = match ? match[1] : null;

  return id !== null && LOOM_ID.test(id)
    ? `https://www.loom.com/embed/${id}`
    : null;
}

// Anything we cannot recognise is treated as "no video", so an unexpected
// value never reaches an iframe src.
function resolveDemoSource(value: string): DemoSource {
  if (!value) return { kind: "empty" };

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { kind: "empty" };
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { kind: "empty" };
  }

  const embed = youtubeEmbed(url) ?? loomEmbed(url);
  if (embed !== null) return { kind: "iframe", src: embed };

  if (/\.mp4$/i.test(url.pathname)) return { kind: "video", src: url.href };

  return { kind: "empty" };
}

const DEMO_SOURCE = resolveDemoSource(DEMO_URL);

export default function DemoModal({
  open,
  onClose,
  trigger,
}: {
  open: boolean;
  onClose: () => void;
  trigger: HTMLElement | null;
}) {
  const { reducedMotion, setScrollLocked } = useHomeMotion();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (!open) return;
    setScrollLocked(true);
    return () => setScrollLocked(false);
  }, [open, setScrollLocked]);

  // Focus moves into the dialog on open and back to the button that opened it.
  useEffect(() => {
    if (open) {
      if (!wasOpen.current) {
        wasOpen.current = true;
        closeRef.current?.focus();
      }
      return;
    }

    if (wasOpen.current) {
      wasOpen.current = false;
      trigger?.focus();
    }
  }, [open, trigger]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  const trapFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;

    const panel = panelRef.current;
    if (!panel) return;

    const focusable = Array.from(
      panel.querySelectorAll<HTMLElement>(FOCUSABLE),
    ).filter((element) => element.tabIndex !== -1);
    if (focusable.length === 0) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;

    if (!panel.contains(active)) {
      event.preventDefault();
      first.focus();
      return;
    }

    if (event.shiftKey) {
      if (active === first) {
        event.preventDefault();
        last.focus();
      }
      return;
    }

    if (active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="demo-modal"
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.18, ease }}
          onKeyDown={trapFocus}
          className="fixed inset-0 z-[70] flex overflow-y-auto overscroll-contain p-4 sm:p-6"
        >
          <button
            type="button"
            tabIndex={-1}
            aria-label={COPY.close}
            onClick={onClose}
            className="fixed inset-0 bg-dim"
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="demo-modal-title"
            initial={
              reducedMotion ? false : { opacity: 0, y: 10, scale: 0.97 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.97 }}
            transition={{ duration: reducedMotion ? 0 : 0.24, ease }}
            className="relative z-10 m-auto w-full max-w-[880px] rounded-[20px] border border-input-line bg-modal text-text shadow-[var(--shadow-modal)]"
          >
            <div className="flex items-center justify-between gap-4 border-b border-input-line py-3 pl-5 pr-3">
              <h2
                id="demo-modal-title"
                className="text-[17px] font-semibold tracking-[-0.01em] text-text-heading"
              >
                {COPY.title}
              </h2>
              <button
                ref={closeRef}
                type="button"
                aria-label={COPY.close}
                onClick={onClose}
                className="flex size-11 shrink-0 items-center justify-center rounded-[10px] text-text-nav transition-colors duration-150 hover:bg-card hover:text-text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
              >
                <X size={20} strokeWidth={1.7} aria-hidden="true" />
              </button>
            </div>
            {DEMO_SOURCE.kind === "empty" ? (
              <p className="px-5 py-16 text-center text-[15px] text-text-secondary">
                {COPY.comingSoon}
              </p>
            ) : DEMO_SOURCE.kind === "video" ? (
              <div className="p-3 sm:p-4">
                <video
                  src={DEMO_SOURCE.src}
                  controls
                  playsInline
                  preload="metadata"
                  className="aspect-video w-full rounded-[14px] bg-panel"
                />
              </div>
            ) : (
              <div className="p-3 sm:p-4">
                <iframe
                  src={DEMO_SOURCE.src}
                  title={COPY.frameTitle}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                  allowFullScreen
                  className="aspect-video w-full rounded-[14px] border-0 bg-panel"
                />
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
