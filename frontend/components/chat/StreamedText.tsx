"use client";

import { useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import MarkdownAnswer from "./MarkdownAnswer";
import { PIECE_FADE_SECONDS } from "./rehypeStream";

type StreamedTextProps = {
  content: string;
  animate: boolean;
  /** the layout of the text replies in dYna Business */
  business?: boolean;
  /** called once, when the last words are fully visible */
  onSettled?: () => void;
};

/** One reply text; a live one is written softly, an old one is just there. */
export default function StreamedText({ content, animate, business, onSettled }: StreamedTextProps) {
  const reducedMotion = useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const settledRef = useRef(onSettled);
  // decided once: text that is on screen never plays again
  const [streaming, setStreaming] = useState(animate && !reducedMotion);

  useEffect(() => {
    settledRef.current = onSettled;
  }, [onSettled]);

  useEffect(() => {
    if (!streaming) {
      settledRef.current?.();
      return;
    }
    const parts = rootRef.current?.querySelectorAll<HTMLElement>(".chat-piece, .chat-block") ?? [];
    let last = 0;
    for (const part of parts) last = Math.max(last, parseFloat(part.style.animationDelay) || 0);
    const timer = setTimeout(() => setStreaming(false), (last + PIECE_FADE_SECONDS) * 1000);
    return () => clearTimeout(timer);
  }, [streaming, content]);

  // a page that was left is kept, hidden: when it is shown again its text is simply there
  useEffect(() => {
    const root = rootRef.current;
    return () => {
      if (root?.offsetParent === null) setStreaming(false);
    };
  }, []);

  return (
    <div ref={rootRef} className="min-w-0" data-streaming={streaming ? "" : undefined}>
      <MarkdownAnswer content={content} stream={streaming} business={business} />
    </div>
  );
}
