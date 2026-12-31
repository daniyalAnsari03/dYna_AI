"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import PageShell from "@/components/chat/PageShell";
import Icon from "@/components/ui/icons";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import { friendlyErrorMessage } from "@/lib/api";
import { getConnectorHistory, type HistoryEntry } from "@/lib/connectorsApi";
import { ValueChanges } from "./DatabaseApprovalCard";
import { ErrorNote, formatDateTime, GROUP_BOX, GROUP_LINE } from "./shared";

/** What dYna did in this database: every call, with who approved it. */

type LoadState =
  | { kind: "loading" }
  | { kind: "ready"; rows: HistoryEntry[] }
  | { kind: "error"; message: string };

const STATUS_TEXT: Record<HistoryEntry["status"], { label: string; className: string }> = {
  ok: { label: "Done", className: "text-ok" },
  failed: { label: "Failed", className: "text-bad" },
  rejected: { label: "Rejected", className: "text-text-secondary" },
  blocked: { label: "Blocked", className: "text-text-secondary" },
};

function approvalText(row: HistoryEntry): string {
  if (row.status === "rejected") return "Rejected by you";
  if (row.approved) return row.approved_by_you ? "Approved by you" : "Approved";
  return "No approval needed";
}

export default function ConnectorHistory({ id }: { id: string }) {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void getConnectorHistory(id, 100, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setState({ kind: "ready", rows });
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setState({ kind: "error", message: friendlyErrorMessage(reason) });
        }
      });
    return () => controller.abort();
  }, [id, attempt]);

  const retry = useCallback(() => {
    setState({ kind: "loading" });
    setAttempt((value) => value + 1);
  }, []);

  return (
    <PageShell>
      <Link
        href={`/connectors/${encodeURIComponent(id)}`}
        className="ui-focus flex w-fit items-center gap-2 rounded text-[13px] text-text-secondary transition-colors duration-150 hover:text-text max-lg:hidden"
      >
        <Icon name="arrowLeft" size={15} />
        Back to connector
      </Link>
      <h1 className="mt-5 text-[21px] font-semibold">History</h1>
      <p className="mb-5 mt-[5px] text-[13px] text-text-secondary">
        Every database action dYna took, newest first. Values are shown as they were.
      </p>

      {state.kind === "loading" && (
        <DelayedSkeleton>
          <div className={GROUP_BOX}>
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className={`px-4 py-3.5 ${GROUP_LINE}`}>
                <Skeleton className="h-3.5 w-[180px]" />
                <Skeleton className="mt-2.5 h-3 w-[320px] max-w-full" />
              </div>
            ))}
          </div>
        </DelayedSkeleton>
      )}
      {state.kind === "error" && <ErrorNote message={state.message} onRetry={retry} />}
      {state.kind === "ready" && state.rows.length === 0 && (
        <p className="text-[13px] text-text-secondary">
          Nothing yet. Ask dYna a question about this database in chat.
        </p>
      )}
      {state.kind === "ready" && state.rows.length > 0 && (
        <ul className={`ui-fade-in ${GROUP_BOX}`}>
          {state.rows.map((row) => {
            const status = STATUS_TEXT[row.status];
            return (
              <li key={row.id} className={`px-4 py-3.5 text-[13px] ${GROUP_LINE}`}>
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="text-[13.5px] font-medium">{row.tool_name}</span>
                  {row.table_name && <span className="text-text-secondary">{row.table_name}</span>}
                  {row.row_key && <span className="text-text-secondary">row {row.row_key}</span>}
                  <span className={status.className}>{status.label}</span>
                  <span className="ml-auto text-[12px] text-text-secondary">
                    {formatDateTime(row.created_at)}
                  </span>
                </div>
                {row.result_summary && <p className="mt-1.5 text-text-secondary">{row.result_summary}</p>}
                {(row.old_values !== null || row.new_values !== null) && (
                  <div className="mt-2">
                    <ValueChanges oldValues={row.old_values} newValues={row.new_values} />
                  </div>
                )}
                <p className="mt-1.5 text-[12px] text-text-secondary">
                  {approvalText(row)}
                  {row.agent_name ? ` · ${row.agent_name}` : ""}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </PageShell>
  );
}
