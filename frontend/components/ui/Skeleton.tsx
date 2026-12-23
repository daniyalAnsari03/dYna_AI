"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

/**
 * Tells a block where it stands on the page, so the blocks of a page together
 * show one light that crosses the whole page (globals.css).
 */
function place(block: HTMLSpanElement | null) {
  if (block === null) return;
  const box = block.getBoundingClientRect();
  block.style.setProperty("--sweep-x", `${Math.round(box.left + box.top * 0.25)}px`);
}

/** One grey block. A soft light sweeps over the page every 1.4 s. */
export default function Skeleton({
  className = "h-3.5 w-2/3",
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  return <span ref={place} aria-hidden="true" className={`ui-skeleton block ${className}`} style={style} />;
}

/** Shows its content only when loading takes longer than about 0.2 s. */
export function DelayedSkeleton({ children }: { children: ReactNode }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShow(true), 200);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div aria-hidden="true" className={show ? "ui-fade-in" : "invisible"}>
      {children}
    </div>
  );
}
