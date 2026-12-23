"use client";

import { useEffect, useState } from "react";
import Icon from "@/components/ui/icons";
import type { TaskFile, TaskResult, ToolCall } from "@/lib/types";
import { getFileDownload, getTaskResult } from "@/lib/api";
import { downloadFile, previewKind } from "@/lib/filePreview";
import { openFile, useSidePanel } from "@/lib/sidePanel";
import { friendlyErrorMessage } from "@/lib/errors";
import { CHAT_COPY } from "./constants";
import FileThumbnail from "./FileThumbnail";

function formatDuration(timeMs: number | null): string {
  if (timeMs === null || timeMs < 0) return "—";
  const totalSeconds = Math.round(timeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes} min ${seconds} s` : `${seconds} s`;
}

function formatSize(sizeBytes: number | null): string {
  if (sizeBytes === null || sizeBytes < 0) return "";
  const kb = 1024;
  if (sizeBytes >= kb * 1024) {
    return `${(sizeBytes / (kb * 1024)).toFixed(1)} MB`;
  }
  if (sizeBytes >= kb) {
    return `${Math.round(sizeBytes / kb)} KB`;
  }
  return `${sizeBytes} B`;
}

function isSpreadsheet(mimeType: string | null, name: string): boolean {
  const mime = (mimeType ?? "").toLowerCase();
  if (
    mime.includes("spreadsheetml") ||
    mime === "application/vnd.ms-excel" ||
    mime === "text/csv"
  ) {
    return true;
  }
  return /\.(xlsx|xls|csv)$/i.test(name);
}

function fileKind(file: TaskFile): string {
  const name = file.name.toLowerCase();
  if (isSpreadsheet(file.mime_type, file.name)) {
    return name.endsWith(".csv") ? "CSV" : "XLSX";
  }
  if ((file.mime_type ?? "").includes("pdf") || name.endsWith(".pdf")) return "PDF";
  if (/\.(docx?|rtf|txt|md|json)$/.test(name)) {
    return name.split(".").pop()?.toUpperCase() ?? "FILE";
  }
  const subtype = (file.mime_type ?? "").split("/")[1];
  return subtype ? subtype.toUpperCase().replace("PLAIN", "TXT") : "FILE";
}

export function FileCard({
  file, resolveDownload = getFileDownload,
}: {
  file: TaskFile;
  resolveDownload?: typeof getFileDownload;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const size = formatSize(file.size_bytes);
  const panel = useSidePanel();
  const open = panel?.kind === "file" && panel.file.id === file.id;
  const canOpen = previewKind(file) !== null;

  const download = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await downloadFile(file, resolveDownload);
    } catch (reason) {
      setError(friendlyErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-w-0">
      <div className={`relative flex min-h-16 items-center gap-3 rounded-[14px] border bg-card px-3.5 py-3 transition-colors duration-150 ${open ? "border-btn" : canOpen ? "border-card-line hover:border-input-line" : "border-card-line"}`}>
        {canOpen && (
          <button
            type="button"
            aria-label={file.name}
            aria-expanded={open}
            onClick={() => openFile(file)}
            className="ui-focus absolute inset-0 z-[1] cursor-pointer rounded-[13px]"
          />
        )}
        <FileThumbnail
          key={file.id}
          file={file}
          resolveDownload={resolveDownload}
          fallback={
            <span className="grid size-[34px] shrink-0 place-items-center rounded-[9px] bg-card-icon-bg text-card-icon">
              <Icon name="file" size={17} />
            </span>
          }
        />
        <span className="min-w-0 flex-1">
          <span title={file.name} className="line-clamp-2 text-[14px] font-semibold [overflow-wrap:anywhere]">
            {file.name}
          </span>
          <span className="mt-[3px] block truncate text-[12px] text-text-secondary">
            {[fileKind(file), size].filter(Boolean).join(" · ")}
          </span>
        </span>
        <button
          type="button"
          onClick={() => void download()}
          disabled={busy}
          aria-busy={busy}
          aria-label={`Download ${file.name}`}
          className="ui-focus ui-it relative z-[2] grid size-8 shrink-0 place-items-center rounded-[8px] text-text-secondary disabled:pointer-events-none disabled:opacity-50"
        >
          <Icon name="download" size={17} />
        </button>
      </div>
      {error && (
        <p className="mt-1 px-3 text-[12px] text-text-secondary">{error}</p>
      )}
    </div>
  );
}

function emailRecipients(toolCalls: ToolCall[]): string[] {
  const recipients: string[] = [];
  for (const toolCall of toolCalls) {
    if (!toolCall.tool_name.toLowerCase().includes("send_email")) continue;
    if (toolCall.status !== "ok") continue;
    const input = toolCall.input as Record<string, unknown> | null;
    const to = input?.to;
    const values = Array.isArray(to)
      ? to
      : typeof to === "string"
        ? [to]
        : [];
    for (const value of values) {
      if (typeof value === "string" && value.trim() && !recipients.includes(value)) {
        recipients.push(value);
      }
    }
  }
  return recipients;
}

function EmailCard({ recipients }: { recipients: string[] }) {
  const address = recipients.join(", ");
  return (
    <div className="flex min-h-16 min-w-0 items-center gap-3 rounded-[14px] border border-card-line bg-card px-3.5 py-3">
      <span className="grid size-[34px] shrink-0 place-items-center rounded-[9px] bg-card-icon-bg text-card-icon">
        <Icon name="mail" size={17} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] text-text-secondary">
          {CHAT_COPY.emailSentTo}
        </span>
        <a
          href={`mailto:${address}`}
          className="ui-focus mt-0.5 block truncate rounded-sm text-[14px] font-medium underline-offset-2 hover:underline"
        >
          {address}
        </a>
      </span>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setError(null);
      setTimeout(() => setCopied(false), 1800);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Copy failed.");
    }
  };

  if (!text) return null;

  return (
    <>
      <button
        type="button"
        aria-label={copied ? "Copied" : "Copy"}
        title={copied ? "Copied" : "Copy"}
        onClick={() => void handleCopy()}
        className="ui-focus relative rounded transition-colors duration-150 after:absolute after:-inset-2 hover:text-text"
      >
        <Icon name={copied ? "check" : "copy"} size={15} />
      </button>
      {error && <span role="alert">{error}</span>}
    </>
  );
}

type ResultBlockProps = {
  taskId: string;
  toolCalls: ToolCall[];
  copyText: string;
};

export default function ResultBlock({
  taskId,
  toolCalls,
  copyText,
}: ResultBlockProps) {
  const [loaded, setLoaded] = useState<{
    taskId: string;
    result: TaskResult | null;
    error: string | null;
  } | null>(null);

  useEffect(() => {
    let active = true;
    void getTaskResult(taskId)
      .then((data) => {
        if (active) setLoaded({ taskId, result: data, error: null });
      })
      .catch((reason) => {
        if (active) {
          setLoaded({
            taskId,
            result: null,
            error: friendlyErrorMessage(reason),
          });
        }
      });
    return () => {
      active = false;
    };
  }, [taskId]);

  const current = loaded?.taskId === taskId ? loaded : null;
  const result = current?.result?.status === "completed" ? current.result : null;
  return <>
    {current?.error && <p role="alert" className="text-[13px] text-text-secondary">
      Could not load files and task details. {current.error}
    </p>}
    <ResultContent result={result} toolCalls={toolCalls} copyText={copyText} />
  </>;
}

export function ResultContent({
  result,
  toolCalls,
  copyText,
}: Omit<ResultBlockProps, "taskId"> & { result: TaskResult | null }) {
  const files = result && Array.isArray(result.files) ? result.files : [];
  const recipients = emailRecipients(toolCalls);
  const cards = [
    ...files.map((file) => ({ kind: "file" as const, file })),
    ...(recipients.length > 0 ? [{ kind: "email" as const, recipients }] : []),
  ];

  return (
    <div className="flex flex-col gap-3">
      {cards.length > 0 && (
        <div className={`grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-3 ${cards.length === 1 ? "max-w-md" : ""}`}>
          {cards.map((card) =>
            card.kind === "file" ? (
              <FileCard key={card.file.id} file={card.file} />
            ) : (
              <EmailCard key="email" recipients={card.recipients} />
            ),
          )}
        </div>
      )}

      <div className="flex min-h-[15px] items-center gap-3.5 text-[12px] text-text-secondary max-lg:text-[13px]">
        <CopyButton text={copyText} />
        {result && (
          <span title={`${CHAT_COPY.toolsUsedLabel} ${result.tools_used}`}>
            <span className="sr-only">{CHAT_COPY.timeLabel}</span>
            {formatDuration(result.time_ms)}
            <span className="sr-only">
              {CHAT_COPY.toolsUsedLabel} {result.tools_used}
            </span>
          </span>
        )}
      </div>
    </div>
  );
}
