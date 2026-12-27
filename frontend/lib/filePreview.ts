import { inApp, saveFile } from "./nativeApp";
import { getFileDownload } from "@/lib/api";
import type { TaskFile } from "@/lib/types";

// Same cap as files published by the service.
export const MAX_PREVIEW_BYTES = 5 * 1024 * 1024;

export type PreviewKind = "pdf" | "xlsx" | "md";

/** How a file can be shown in the app; null when it can only be downloaded. */
export function previewKind(file: TaskFile): PreviewKind | null {
  if ((file.size_bytes ?? 0) > MAX_PREVIEW_BYTES) return null;
  if (/\.pdf$/i.test(file.name) || file.mime_type === "application/pdf") return "pdf";
  if (/\.xlsx$/i.test(file.name) || file.mime_type?.includes("spreadsheetml.sheet")) return "xlsx";
  if (/\.md$/i.test(file.name) || file.mime_type === "text/markdown") return "md";
  return null;
}

/** The bytes of a file. A link that has expired is asked for once more. */
export async function loadFile(
  id: string,
  signal: AbortSignal,
  resolve: typeof getFileDownload = getFileDownload,
): Promise<ArrayBuffer> {
  for (let attempt = 0; ; attempt += 1) {
    const { url } = await resolve(id);
    signal.throwIfAborted();
    const response = await fetch(url, {
      signal, credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store",
    });
    if (response.ok) {
      const data = await response.arrayBuffer();
      if (data.byteLength > MAX_PREVIEW_BYTES) throw new Error("file too large");
      return data;
    }
    if (attempt > 0) throw new Error("file not available");
  }
}

/** Opens a PDF with pdf.js, which is loaded only when it is needed. */
export async function openPdf(data: ArrayBuffer) {
  const pdf = await import("pdfjs-dist");
  pdf.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url,
  ).toString();
  return pdf.getDocument({ data, useSystemFonts: true, maxImageSize: 4_000_000, useWasm: false });
}

export async function downloadFile(file: TaskFile, resolve: typeof getFileDownload = getFileDownload): Promise<void> {
  const { url } = await resolve(file.id);
  if (inApp()) {
    const response = await fetch(url);
    if (!response.ok) throw new Error("file not available");
    return saveFile(await response.blob(), file.name);
  }
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = file.name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}
