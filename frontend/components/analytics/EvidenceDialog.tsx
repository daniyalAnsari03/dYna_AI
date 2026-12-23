"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import PanelFrame, { EmptyRow, PanelError } from "@/components/shell/PanelFrame";
import { LINE, LIST } from "@/components/shell/PanelRow";
import Modal from "@/components/ui/Modal";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import { getAnalyticsEvidence, type AnalyticsWindow, type EvidenceRow } from "@/lib/analyticsApi";
import { friendlyErrorMessage, isApiError } from "@/lib/api";

type Props = { agentName: string | null; window: AnalyticsWindow; onClose: () => void };

/** The tasks behind the numbers of one agent, over the Analytics popup. */
export default function EvidenceDialog({ agentName, window, onClose }: Props) {
  return (
    <Modal
      open={agentName !== null}
      onClose={onClose}
      labelledBy="evidence-title"
      mobile="page"
      className="flex max-h-[min(640px,calc(100dvh-96px))] w-[min(860px,calc(100vw-48px))] flex-col overflow-hidden rounded-[18px] max-lg:h-full max-lg:max-h-none max-lg:w-full max-lg:rounded-none max-lg:border-0"
    >
      {agentName !== null && <Evidence agentName={agentName} window={window} />}
    </Modal>
  );
}

function display(value: number | null | undefined): string {
  return value === null || value === undefined ? "Not available" : String(value);
}

const HEAD_CELL = "h-10 pr-4 text-left text-[12px] font-normal text-text-secondary last:pr-0";
const CELL = "border-t border-input-line py-3 pr-4 text-[13px] last:pr-0";

function Evidence({ agentName, window }: { agentName: string; window: AnalyticsWindow }) {
  const [rows, setRows] = useState<EvidenceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getAnalyticsEvidence(agentName, window, controller.signal)
      .then(setRows)
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setError(isApiError(reason) ? reason.message : friendlyErrorMessage(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [agentName, window]);

  return (
    <PanelFrame
      titleId="evidence-title"
      title={`Evidence for ${agentName}`}
      subtitle={`UTC window ${window.from} to ${window.to}. Ids, statuses and numbers only.`}
      busy={loading}
    >
      <div className="pb-4 pt-5">
        {loading ? (
          <DelayedSkeleton>
            <div className={LIST}>
              {[0, 1, 2, 3].map((row) => (
                <div key={row} className={`flex h-[46px] items-center justify-between gap-4 ${LINE}`}>
                  <Skeleton className="h-3.5 w-[260px]" />
                  <Skeleton className="h-3.5 w-[80px]" />
                </div>
              ))}
            </div>
          </DelayedSkeleton>
        ) : error !== null ? (
          <PanelError message={error} />
        ) : rows.length === 0 ? (
          <EmptyRow>No task evidence for this agent in the selected window.</EmptyRow>
        ) : (
          <div className="ui-fade-in">
            <div className={`${LIST} chat-scrollbar overflow-x-auto`}>
              <table className="w-full min-w-[700px] border-collapse">
                <thead>
                  <tr>
                    {["Task", "Status", "Duration", "Retries", "Tool errors", "Reviews", "Tokens"].map(
                      (label) => (
                        <th key={label} scope="col" className={HEAD_CELL}>
                          {label}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {rows.map((row) => (
                    <tr key={`${row.task_id}-${row.agent_name}`}>
                      <td className={CELL}>
                        <Link
                          href={`/new?run=${encodeURIComponent(row.task_id)}`}
                          className="ui-focus rounded-sm underline underline-offset-2"
                        >
                          {row.task_id}
                        </Link>
                      </td>
                      <td className={CELL}>{row.agent_status ?? "Not available"}</td>
                      <td className={CELL}>{display(row.duration_ms)}</td>
                      <td className={CELL}>{display(row.retries)}</td>
                      <td className={CELL}>{display(row.tool_errors)}</td>
                      <td className={CELL}>
                        {row.reviews} / {display(row.review_failures)} failed
                      </td>
                      <td className={CELL}>{display(row.total_tokens)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-[12px] text-text-secondary">
              Showing at most 100 task rows. Gaps are labelled “Not available”.
            </p>
          </div>
        )}
      </div>
    </PanelFrame>
  );
}
