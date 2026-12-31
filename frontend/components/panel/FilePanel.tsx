"use client";

import { useEffect, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import MarkdownAnswer from "@/components/chat/MarkdownAnswer";
import Skeleton from "@/components/ui/Skeleton";
import { getSheetPreview } from "@/lib/api";
import { friendlyErrorMessage } from "@/lib/errors";
import { downloadFile, loadFile, openPdf, previewKind, type PreviewKind } from "@/lib/filePreview";
import type { WorkbookPreview } from "@/lib/sheetPreview";
import type { TaskFile } from "@/lib/types";
import { DeskHead, DownloadButton, PanelNote, SheetHead } from "./PanelParts";
import PdfPages from "./PdfPages";
import SheetGrid from "./SheetGrid";

type Shown =
  | { kind: "pdf"; doc: PDFDocumentProxy; first: { width: number; height: number } }
  | { kind: "xlsx"; book: WorkbookPreview }
  | { kind: "md"; text: string };

const NAMES: Record<PreviewKind, string> = { pdf: "PDF", xlsx: "XLSX", md: "Markdown" };

function detailOf(kind: PreviewKind | null, shown: Shown | null): string {
  const name = kind === null ? "" : NAMES[kind];
  const count = shown?.kind === "pdf" ? shown.doc.numPages : shown?.kind === "xlsx" ? shown.book.sheets.length : null;
  if (count === null) return name;
  return `${name} · ${count} ${shown?.kind === "pdf" ? "page" : "sheet"}${count === 1 ? "" : "s"}`;
}

async function load(file: TaskFile, kind: PreviewKind, signal: AbortSignal): Promise<{ shown: Shown; close?: () => void }> {
  if (kind === "xlsx") return { shown: { kind, book: await getSheetPreview(file.id, 0, signal) } };
  const data = await loadFile(file.id, signal);
  if (kind === "md") return { shown: { kind, text: new TextDecoder().decode(data) } };
  const task = await openPdf(data);
  const close = () => { void task.destroy(); };
  try {
    const doc = await task.promise;
    signal.throwIfAborted();
    const { width, height } = (await doc.getPage(1)).getViewport({ scale: 1 });
    return { shown: { kind, doc, first: { width, height } }, close };
  } catch (reason) {
    close();
    throw reason;
  }
}

function Loading({ kind }: { kind: PreviewKind }) {
  if (kind === "pdf") {
    return (
      <div className="flex min-h-0 flex-1 justify-center overflow-hidden bg-[light-dark(var(--card-icon-bg),#141414)] px-10 py-[22px] max-lg:p-4">
        <Skeleton className="aspect-[210/297] h-fit w-full max-w-[560px] rounded-[4px]" />
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-5">
      {["w-1/2", "w-full", "w-full", "w-5/6", "w-full", "w-2/3"].map((width, index) => (
        <Skeleton key={index} className={`${index === 0 ? "h-7" : "h-4"} ${width}`} />
      ))}
    </div>
  );
}

const TAB = "ui-focus h-full max-w-[200px] shrink-0 truncate border-b-[3px] px-[18px] text-[13px]";

/** A workbook: the sheet, and the tabs of all sheets below it. */
function Workbook({ file, first, phone }: { file: TaskFile; first: WorkbookPreview; phone: boolean }) {
  const [books, setBooks] = useState<Record<number, WorkbookPreview | "failed">>({ 0: first });
  const [index, setIndex] = useState(0);
  const book = books[index];

  useEffect(() => {
    if (book !== undefined) return;
    const controller = new AbortController();
    getSheetPreview(file.id, index, controller.signal)
      .then((next) => setBooks((old) => ({ ...old, [index]: next })))
      .catch(() => {
        if (!controller.signal.aborted) setBooks((old) => ({ ...old, [index]: "failed" }));
      });
    return () => controller.abort();
  }, [book, file.id, index]);

  const again = () => setBooks((old) => {
    const rest = { ...old };
    delete rest[index];
    return rest;
  });
  return (
    <>
      {book === undefined ? <Loading kind="xlsx" />
        : book === "failed" ? <PanelNote onRetry={again}>Could not load this file.</PanelNote>
          : <SheetGrid key={index} sheet={book.sheet} phone={phone} />}
      <div
        role="tablist"
        data-sheet-foot=""
        className="chat-scrollbar relative flex h-[31px] shrink-0 overflow-x-auto border-t border-[#cfcfcf] bg-[#f1f1f1] ps-[34px] font-[Calibri,Carlito,'Segoe_UI',sans-serif] text-[#555]"
      >
        {first.sheets.map((sheet, position) => (
          <button
            key={sheet.name}
            type="button"
            role="tab"
            aria-selected={position === index}
            title={sheet.name}
            onClick={() => setIndex(position)}
            className={`${TAB} ${position === index ? "bg-white font-bold text-[#222]" : "border-transparent"}`}
            style={position === index ? { borderColor: sheet.color ?? "#217346", color: sheet.color ?? undefined } : undefined}
          >
            {sheet.name}
          </button>
        ))}
      </div>
    </>
  );
}

/** A created file beside the chat; it is saved only with Download. */
export default function FilePanel({ file, sheet, onClose }: { file: TaskFile; sheet: boolean; onClose: () => void }) {
  const kind = previewKind(file);
  const [shown, setShown] = useState<Shown | "loading" | "failed">("loading");
  const [round, setRound] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (kind === null) return;
    const controller = new AbortController();
    let close: (() => void) | undefined;
    load(file, kind, controller.signal).then(
      (result) => {
        close = result.close;
        if (controller.signal.aborted) close?.();
        else setShown(result.shown);
      },
      () => {
        if (!controller.signal.aborted) setShown("failed");
      },
    );
    return () => {
      controller.abort();
      close?.();
    };
  }, [file, kind, round]);

  const save = () => {
    setSaving(true);
    setSaveError(null);
    downloadFile(file)
      .catch((reason) => setSaveError(friendlyErrorMessage(reason)))
      .finally(() => setSaving(false));
  };
  const ready = typeof shown === "string" ? null : shown;
  const button = <DownloadButton wide={sheet} busy={saving} onClick={save} />;
  const head = { title: file.name, detail: detailOf(kind, ready), actions: [], onClose };
  return (
    <>
      {sheet ? <SheetHead {...head} /> : <DeskHead {...head}>{button}</DeskHead>}
      {saveError !== null && (
        <p role="alert" className="shrink-0 px-5 py-2 text-[13px] text-text-secondary">{saveError}</p>
      )}
      <div className="flex min-h-0 flex-1 flex-col">
        {kind === null || shown === "failed" ? (
          <PanelNote onRetry={kind === null ? undefined : () => { setShown("loading"); setRound((count) => count + 1); }}>
            Could not load this file.
          </PanelNote>
        ) : ready === null ? (
          <Loading kind={kind} />
        ) : ready.kind === "pdf" ? (
          <PdfPages doc={ready.doc} first={ready.first} />
        ) : ready.kind === "xlsx" ? (
          <Workbook file={file} first={ready.book} phone={sheet} />
        ) : (
          <div tabIndex={0} className="chat-scrollbar min-h-0 flex-1 overflow-y-auto px-10 py-8 outline-none max-lg:px-5 max-lg:py-5">
            <MarkdownAnswer content={ready.text} file />
          </div>
        )}
      </div>
      {sheet && <div data-sheet-foot="" className="relative shrink-0 bg-[var(--m-steps)] px-4 pb-[calc(16px+env(safe-area-inset-bottom))] pt-3">{button}</div>}
    </>
  );
}
