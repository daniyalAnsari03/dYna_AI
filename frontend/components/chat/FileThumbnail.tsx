"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { TaskFile } from "@/lib/types";
import { getSheetPreview, type getFileDownload } from "@/lib/api";
import { Cells, SHEET_FONT } from "@/components/panel/SheetGrid";
import { loadFile, openPdf, previewKind } from "@/lib/filePreview";
import { edges, placeCells, type SheetData } from "@/lib/sheetPreview";

async function firstPage(data: ArrayBuffer, signal: AbortSignal) {
  const task = await openPdf(data);
  signal.throwIfAborted();
  const cancel = () => { void task.destroy(); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const scale = 360 / page.getViewport({ scale: 1 }).width;
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = 360;
    canvas.height = Math.min(480, Math.ceil(viewport.height));
    await page.render({ canvas, viewport }).promise;
    return canvas;
  } finally {
    signal.removeEventListener("abort", cancel);
    if (!signal.aborted) await task.destroy();
  }
}

/** The first lines of a Markdown file without its marks. */
function firstLines(data: ArrayBuffer): Line[] {
  const text = new TextDecoder().decode(data.slice(0, 2400));
  return text.split("\n").map((line) => line.trim()).filter((line) => line !== "" && !/^(?:[-|: ]+|`{3}.*|~{3}.*)$/.test(line)).slice(0, 9)
    .map((line) => ({
      heading: /^#{1,6}\s/.test(line),
      text: line.replace(/^(?:#{1,6}|[-*+]|\d+\.|>)\s+/, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`|]+/g, " ").trim().slice(0, 60),
    }));
}

type Line = { heading: boolean; text: string };
type Preview = HTMLCanvasElement | Line[] | SheetData;

/** The top left corner of the sheet, much smaller. */
function SmallSheet({ sheet }: { sheet: SheetData }) {
  const zoom = 0.36;
  const lefts = edges(sheet.columns.map((width) => width * zoom));
  const tops = edges(sheet.rows.map((row) => row.height * zoom));
  return (
    <span dir={sheet.rtl ? "rtl" : "ltr"} className={`relative block size-full overflow-hidden text-[#222] ${SHEET_FONT}`} style={{ background: sheet.page ?? "#fff" }}>
      <Cells cells={placeCells(sheet, 0, sheet.rows.length - 1)} sheet={sheet} lefts={lefts} tops={tops} offset={0} zoom={zoom} />
    </span>
  );
}

export default function FileThumbnail({
  file, fallback, resolveDownload,
}: {
  file: TaskFile;
  fallback: ReactNode;
  resolveDownload: typeof getFileDownload;
}) {
  const kind = previewKind(file);
  const frame = useRef<HTMLSpanElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);

  useEffect(() => {
    const node = frame.current;
    if (!node || !kind) return;
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      let result: Preview;
      if (kind === "xlsx") result = (await getSheetPreview(file.id, 0, signal, 14)).sheet;
      else {
        const data = await loadFile(file.id, signal, resolveDownload);
        result = kind === "pdf" ? await firstPage(data, signal) : firstLines(data);
      }
      if (!signal.aborted) setPreview(result);
    };
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      // A bad preview must not block the separate download action.
      void load().catch(() => {});
    }, { rootMargin: "160px" });
    observer.observe(node);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [file.id, kind, resolveDownload]);

  if (!kind) return fallback;
  return (
    <span
      aria-hidden="true"
      ref={frame}
      className="flex aspect-[6/5] w-[30%] max-w-28 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-bg"
    >
      {Array.isArray(preview) ? (
        <span className="block size-full overflow-hidden bg-[light-dark(var(--card),var(--text))] p-1.5 text-[light-dark(var(--text),var(--bg))]">
          {preview.map((line, i) => (
            <span key={i} dir="auto" className={`block truncate leading-[1.55] ${line.heading ? "text-[7.5px] font-bold" : "text-[6px]"}`}>{line.text}</span>
          ))}
        </span>
      ) : preview !== null && "columns" in preview ? (
        <SmallSheet sheet={preview} />
      ) : preview ? (
        <canvas
          className="size-full object-cover object-top"
          width={preview.width}
          height={preview.height}
          ref={(node) => { node?.getContext("2d")?.drawImage(preview, 0, 0); }}
        />
      ) : fallback}
    </span>
  );
}
