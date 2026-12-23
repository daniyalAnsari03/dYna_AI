"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";

type Size = { width: number; height: number };

/** One page; it is drawn when it comes near and given back when it is far. */
function Page({ doc, number, size }: { doc: PDFDocumentProxy; number: number; size: Size }) {
  const frame = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const node = frame.current;
    if (node === null) return;
    const seen = new IntersectionObserver(
      ([entry]) => setNear(entry.isIntersecting),
      { root: node.closest("[data-pages]"), rootMargin: "900px 0px" },
    );
    seen.observe(node);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sized = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => setWidth(Math.round(node.clientWidth)), 80);
    });
    sized.observe(node);
    return () => {
      seen.disconnect();
      sized.disconnect();
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const node = frame.current;
    if (!near || width === 0 || node === null) return;
    let drawing: RenderTask | undefined;
    let active = true;
    const canvas = document.createElement("canvas");
    void doc.getPage(number).then(async (page) => {
      if (!active) return;
      // at least twice the size, so small text is sharp on every screen
      const scale = (width * Math.min(3, Math.max(2, window.devicePixelRatio))) / page.getViewport({ scale: 1 }).width;
      const viewport = page.getViewport({ scale });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.className = "absolute inset-0 size-full";
      drawing = page.render({ canvas, viewport });
      await drawing.promise;
      if (active) node.replaceChildren(canvas);
    }).catch(() => {});
    return () => {
      active = false;
      drawing?.cancel();
      canvas.remove();
      canvas.width = 0;
    };
  }, [doc, near, number, width]);

  return (
    <div
      ref={frame}
      role="img"
      aria-label={`Page ${number}`}
      className="relative w-full max-w-[560px] shrink-0 overflow-hidden rounded-[4px] bg-white"
      style={{ aspectRatio: `${size.width} / ${size.height}` }}
    />
  );
}

export default function PdfPages({ doc, first }: { doc: PDFDocumentProxy; first: Size }) {
  return (
    <div
      data-pages=""
      tabIndex={0}
      className="chat-scrollbar flex min-h-0 flex-1 flex-col items-center gap-[22px] overflow-y-auto bg-[light-dark(var(--card-icon-bg),#141414)] px-10 py-[22px] outline-none max-lg:gap-3.5 max-lg:p-4"
    >
      {Array.from({ length: doc.numPages }, (_, index) => (
        <Page key={index} doc={doc} number={index + 1} size={first} />
      ))}
    </div>
  );
}
