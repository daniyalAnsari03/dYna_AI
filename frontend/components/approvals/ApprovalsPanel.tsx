"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import { ValueChanges } from "@/components/connectors/DatabaseApprovalCard";
import { mcpArgumentRows } from "@/components/connectors/McpApprovalCard";
import PanelFrame, { EmptyRow, PanelError, Pills } from "@/components/shell/PanelFrame";
import { Chevron, Expand, LINE, LIST } from "@/components/shell/PanelRow";
import Icon, { type IconName } from "@/components/ui/icons";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import { decideApproval, friendlyErrorMessage, isApiError, listApprovals } from "@/lib/api";
import { relativeTime } from "@/lib/panelFormat";
import { useIsPhone } from "@/lib/useIsPhone";
import type { ApprovalCenterItem, ApprovalDecision, ApprovalStatus } from "@/lib/types";

type Filter = ApprovalStatus | "all";

const STATUS_LABELS: Record<ApprovalStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
  changes_requested: "Changes requested",
  expired: "Expired",
};
const FILTERS: readonly Filter[] = [
  "pending",
  "approved",
  "rejected",
  "changes_requested",
  "expired",
  "all",
];
const PHONE_FILTERS: readonly Filter[] = ["all", ...FILTERS.slice(0, -1)];
const CONFIRM_LABELS: Record<ApprovalDecision, string> = {
  reject: "Confirm reject",
  request_changes: "Confirm request changes",
  approve: "Confirm approve",
};
const STATUS_COLORS: Record<ApprovalStatus, string> = {
  pending: "bg-btn text-btn-text",
  approved: "bg-ok-bg text-ok",
  rejected: "bg-bad-bg text-bad",
  changes_requested: "bg-idle-bg text-idle",
  expired: "bg-idle-bg text-idle",
};

function errorMessage(reason: unknown): string {
  if (isApiError(reason) && reason.message.length > 0) return reason.message;
  return friendlyErrorMessage(reason);
}

function titleOf(item: ApprovalCenterItem): string {
  if (item.mcp) return `${item.mcp.tool} · ${item.mcp.connection_name}`;
  if (item.database) {
    return `${item.database.title}${item.database.table ? ` · ${item.database.table}` : ""}`;
  }
  return item.payload.subject || item.payload.to.join(", ") || "Email approval";
}

function iconOf(item: ApprovalCenterItem): IconName {
  return item.mcp ? "node" : item.database ? "database" : "mail";
}

type Result = { attempt: number; items: ApprovalCenterItem[]; error: string | null };

export default function ApprovalsPanel() {
  const phone = useIsPhone();
  const [attempt, setAttempt] = useState(0);
  // the phone page starts with everything, like its image
  const [filter, setFilter] = useState<Filter>(phone ? "all" : "pending");
  const [result, setResult] = useState<Result | null>(null);
  // undefined: nothing was clicked yet, the first pending one is open
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    // the waiting ones are asked for separately, so a long history never hides them
    void Promise.all([
      listApprovals({ limit: 100, signal }),
      listApprovals({ status: "pending", limit: 100, signal }),
    ])
      .then(([all, pending]) => {
        if (signal.aborted) return;
        const known = new Set(all.map((item) => item.id));
        setResult({
          attempt,
          items: [...all, ...pending.filter((item) => !known.has(item.id))],
          error: null,
        });
      })
      .catch((reason: unknown) => {
        if (!signal.aborted) setResult({ attempt, items: [], error: errorMessage(reason) });
      });
    return () => controller.abort();
  }, [attempt]);

  const current = result?.attempt === attempt ? result : null;
  const loading = current === null;
  const all = current?.items ?? [];
  const items = filter === "all" ? all : all.filter((item) => item.status === filter);
  const openKey =
    openId === undefined ? (items.find((item) => item.status === "pending")?.id ?? null) : openId;

  const reload = useCallback((message: string | null = null) => {
    setOpenId(null);
    setNotice(message);
    setAttempt((value) => value + 1);
  }, []);

  const countOf = (value: Filter) =>
    value === "all" ? all.length : all.filter((item) => item.status === value).length;

  return (
    <PanelFrame
      title="Approval Center"
      nav="approvals"
      subtitle="Review actions that need your permission before they run."
      busy={loading}
      aside={
        <button type="button" onClick={() => reload()} className="ui-ghost">
          Refresh
        </button>
      }
    >
      <Pills
        label="Approval status filter"
        className="my-5 max-lg:mb-4 max-lg:mt-0"
        value={filter}
        onChange={(value) => {
          setFilter(value);
          setOpenId(null);
          setNotice(null);
        }}
        items={(phone ? PHONE_FILTERS : FILTERS).map((value) => {
          const label = value === "all" ? "All" : STATUS_LABELS[value];
          return { value, label: loading ? label : `${label} ${countOf(value)}` };
        })}
      />
      {notice !== null && (
        <p role="alert" className="ui-tile mb-3 text-[13px]">
          {notice}
        </p>
      )}
      {loading && phone ? (
        <DelayedSkeleton>
          <div className="m-group !mx-0">
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className="flex h-[66px] items-center gap-3.5 bg-m-card px-4">
                <Skeleton className="size-5" />
                <div className="flex-1">
                  <Skeleton className="h-4" style={{ width: 130 + ((row * 53) % 80) }} />
                  <Skeleton className="mt-2 h-3 w-[120px]" />
                </div>
                <Skeleton className="h-6 w-[66px] !rounded-[20px]" />
              </div>
            ))}
          </div>
        </DelayedSkeleton>
      ) : loading ? (
        <DelayedSkeleton>
          <div className={LIST}>
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className={`flex h-[62px] items-center gap-3.5 ${LINE}`}>
                <Skeleton className="size-[19px]" />
                <div className="flex-1">
                  <Skeleton className="h-3.5" style={{ width: 150 + ((row * 53) % 110) }} />
                  <Skeleton className="mt-2 h-2.5 w-[170px]" />
                </div>
                <Skeleton className="h-[21px] w-[66px] !rounded-[20px]" />
                <Skeleton className="h-2.5 w-[80px]" />
              </div>
            ))}
          </div>
        </DelayedSkeleton>
      ) : current.error !== null ? (
        <PanelError message={current.error} onRetry={() => reload()} />
      ) : items.length === 0 ? (
        <EmptyRow>No approvals in this view.</EmptyRow>
      ) : (
        <div key={filter} className={`${phone ? "m-group !mx-0" : LIST} ui-fade-in`}>
          {items.map((item) => (
            <ApprovalRow
              key={item.id}
              item={item}
              open={openKey === item.id}
              onToggle={() => {
                setOpenId(openKey === item.id ? null : item.id);
                setNotice(null);
              }}
              onResolved={reload}
            />
          ))}
        </div>
      )}
    </PanelFrame>
  );
}

function ApprovalRow({
  item,
  open,
  onToggle,
  onResolved,
}: {
  item: ApprovalCenterItem;
  open: boolean;
  onToggle: () => void;
  onResolved: (message?: string | null) => void;
}) {
  const phone = useIsPhone();
  if (phone) {
    return (
      <div className="rounded-sm bg-m-card">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="ui-focus flex w-full items-center gap-3.5 px-4 py-3.5 text-left focus-visible:-outline-offset-2"
        >
          <Icon name={iconOf(item)} size={20} />
          <span className="min-w-0 flex-1">
            <span className="block truncate">{titleOf(item)}</span>
            <span className="mt-1 block truncate text-[13px] text-text-secondary">
              {`${item.agent_name} · ${relativeTime(item.created_at)}`}
            </span>
          </span>
          <span
            className={`shrink-0 rounded-[20px] px-2.5 py-1 text-[12px] font-medium ${
              item.status === "pending" ? "bg-m-btn text-m-btn-text" : STATUS_COLORS[item.status]
            }`}
          >
            {STATUS_LABELS[item.status] ?? item.status}
          </span>
        </button>
        <Expand open={open}>
          <PhoneDetails item={item} onResolved={onResolved} />
        </Expand>
      </div>
    );
  }
  return (
    <div className={LINE}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="ui-focus flex h-[62px] w-full items-center gap-3.5 rounded-lg text-left"
      >
        <Icon name={iconOf(item)} size={19} className="text-text-secondary" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-semibold">{titleOf(item)}</span>
          <span className="mt-1 block truncate text-[12px] text-text-secondary">
            {`Requested by ${item.agent_name} · ${item.mcp ? "custom MCP" : item.action_type.replaceAll("_", " ")}`}
          </span>
        </span>
        <span
          className={`shrink-0 rounded-[20px] px-2.5 py-[3px] text-[12px] font-medium ${STATUS_COLORS[item.status]}`}
        >
          {STATUS_LABELS[item.status] ?? item.status}
        </span>
        <span className="w-[92px] shrink-0 text-right text-[12px] text-text-secondary max-lg:hidden">
          {relativeTime(item.created_at)}
        </span>
        <Chevron open={open} />
      </button>
      <Expand open={open}>
        <Details item={item} onResolved={onResolved} />
      </Expand>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mb-[7px] flex text-[13px] leading-[1.55]">
      <span className="w-[90px] shrink-0 text-text-secondary">{label}</span>
      <div className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{children}</div>
    </div>
  );
}

function resultText(item: ApprovalCenterItem): string {
  if (item.execution_status === "ok") return item.mcp ? "Done." : "Sent.";
  if (item.execution_status === "failed") return `Failed. ${item.execution_error ?? ""}`;
  return item.mcp ? "Not done." : "Not sent.";
}

type DetailsProps = {
  item: ApprovalCenterItem;
  onResolved: (message?: string | null) => void;
};

/** The choice, its note and sending it; shared by both layouts. */
function useDecision({ item, onResolved }: DetailsProps) {
  const [note, setNote] = useState("");
  const [chosen, setChosen] = useState<ApprovalDecision | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(decision: ApprovalDecision): Promise<void> {
    setSubmitting(true);
    setError(null);
    try {
      const text = note.trim();
      await decideApproval(item.id, decision, text.length > 0 ? text : undefined);
      onResolved();
    } catch (reason: unknown) {
      setSubmitting(false);
      if (isApiError(reason) && reason.status === 409) {
        onResolved("This approval is no longer active");
      } else {
        setError(errorMessage(reason));
      }
    }
  }

  return { note, setNote, chosen, setChosen, submitting, error, submit };
}

const PHONE_CONFIRM: Record<ApprovalDecision, string> = {
  ...CONFIRM_LABELS,
  request_changes: "Confirm changes",
};

function PhoneDetails(props: DetailsProps) {
  const { item } = props;
  const { note, setNote, chosen, setChosen, submitting, error, submit } = useDecision(props);
  const { database, mcp, payload } = item;
  const pending = item.status === "pending";
  const muted = "text-text-secondary";
  const line = (label: string, value: ReactNode) => (
    <p className="[overflow-wrap:anywhere]">
      <span className={muted}>{label}</span> {value}
    </p>
  );
  return (
    <div className="px-4 pb-3.5 text-[14px]">
      <div className="mb-3.5 mt-[-2px] leading-[1.5]">
        {mcp ? (
          <>
            {line("Connector", mcp.connection_name)}
            {mcpArgumentRows(mcp).map((row, index) => (
              <Fragment key={index}>{line(row.label, row.value)}</Fragment>
            ))}
          </>
        ) : database ? (
          <>
            {line("Connector", database.connection_name)}
            {database.row_key !== null && line("Row", database.row_key)}
            {database.summary && <p className={muted}>{database.summary}</p>}
            <div className="mt-2">
              <ValueChanges
                oldValues={database.old_values}
                newValues={database.tool === "delete_row" ? null : database.new_values}
              />
            </div>
          </>
        ) : (
          <>
            {line("To", payload.to.join(", ") || "Not provided")}
            <p className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${muted}`}>
              {payload.body || "Not provided"}
            </p>
            {payload.attachment_names.length > 0 &&
              line("Attachments", payload.attachment_names.join(", "))}
          </>
        )}
        {!pending && (
          <>
            {line("Reason", item.reason || "Not provided")}
            {line("Decided", item.decided_at ? relativeTime(item.decided_at) : "Not decided")}
            {line("Result", resultText(item))}
            {line("Comment", item.decision_comment ?? "No comment.")}
          </>
        )}
      </div>
      {pending && chosen !== null && (
        <input
          value={note}
          maxLength={500}
          disabled={submitting}
          aria-label="Add a note for the agent (optional)"
          placeholder="Add a note for the agent (optional)"
          onChange={(event) => setNote(event.target.value)}
          className="ui-fade-in mb-3 block h-11 w-full rounded-[22px] border border-outline bg-transparent px-4 text-[16px] outline-none placeholder:text-text-secondary disabled:opacity-60"
        />
      )}
      {error !== null && (
        <p role="alert" className="mb-3 text-bad">
          {error}
        </p>
      )}
      {pending && chosen === null && (
        <div className="flex gap-2">
          <button type="button" onClick={() => setChosen("reject")} className="m-ghost flex-1 py-[11px]">
            Reject
          </button>
          <button
            type="button"
            aria-label="Request changes"
            onClick={() => setChosen("request_changes")}
            className="m-ghost px-4 py-[11px]"
          >
            Changes
          </button>
          <button type="button" onClick={() => setChosen("approve")} className="m-main flex-1 py-3">
            Approve
          </button>
        </div>
      )}
      {pending && chosen !== null && (
        <div className="flex gap-2">
          <button type="button" disabled={submitting} onClick={() => setChosen(null)} className="m-ghost flex-1 py-[11px]">
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void submit(chosen)}
            className="m-main flex-[1.5] py-3"
          >
            {submitting ? "Submitting" : PHONE_CONFIRM[chosen]}
          </button>
        </div>
      )}
      {(!pending || chosen !== null) && (
        <Link
          href={`/new?run=${encodeURIComponent(item.task_id)}`}
          title={item.task_goal}
          className={`ui-focus mt-3 inline-block rounded-sm underline underline-offset-2 ${muted}`}
        >
          Task
        </Link>
      )}
    </div>
  );
}

function Details(props: DetailsProps) {
  const { item } = props;
  const { note, setNote, chosen, setChosen, submitting, error, submit } = useDecision(props);
  const { database, mcp, payload } = item;
  const pending = item.status === "pending";

  return (
    <div className="mb-4 ml-[33px] rounded-[10px] bg-modal px-[18px] pb-3.5 pt-4 max-lg:ml-0">
      {mcp ? (
        <>
          <Field label="Connector">{mcp.connection_name}</Field>
          <Field label="Action">{mcp.tool}</Field>
          {mcpArgumentRows(mcp).map((row, index) => (
            <Field key={index} label={row.label}>{row.value}</Field>
          ))}
        </>
      ) : database ? (
        <>
          <Field label="Connector">{database.connection_name}</Field>
          <Field label="Action">{database.title}</Field>
          <Field label="Table">{database.table ?? "Not set"}</Field>
          {database.row_key !== null && <Field label="Row">{database.row_key}</Field>}
          {database.summary && <Field label="What will happen">{database.summary}</Field>}
          <div className="mb-[7px]">
            <ValueChanges
              oldValues={database.old_values}
              newValues={database.tool === "delete_row" ? null : database.new_values}
            />
          </div>
        </>
      ) : (
        <>
          <Field label="To">{payload.to.join(", ") || "Not provided"}</Field>
          <Field label="Subject">{payload.subject || "Not provided"}</Field>
          <Field label="Message">{payload.body || "Not provided"}</Field>
          <Field label="Attachments">{payload.attachment_names.join(", ") || "None"}</Field>
        </>
      )}
      {!pending && (
        <>
          <Field label="Reason">{item.reason || "Not provided"}</Field>
          <Field label="Decided">{item.decided_at ? relativeTime(item.decided_at) : "Not decided"}</Field>
          <Field label="Result">{resultText(item)}</Field>
          <Field label="Comment">{item.decision_comment ?? "No comment."}</Field>
        </>
      )}
      {pending && (
        <input
          value={note}
          maxLength={500}
          disabled={submitting}
          aria-label="Add a note for the agent (optional)"
          placeholder="Add a note for the agent (optional)"
          onChange={(event) => setNote(event.target.value)}
          className="my-3 block w-full rounded-[9px] border border-input-line bg-transparent px-3 py-[9px] text-[13px] leading-[16px] outline-none transition-colors duration-150 placeholder:text-text-secondary focus:border-outline disabled:opacity-60"
        />
      )}
      {error !== null && (
        <p role="alert" className="mb-3 text-[13px] text-bad">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href={`/new?run=${encodeURIComponent(item.task_id)}`}
          title={item.task_goal}
          className="ui-focus mr-auto rounded-sm text-[13px] text-text-secondary underline-offset-2 transition-colors duration-150 hover:text-text hover:underline"
        >
          Task
        </Link>
        {pending && chosen === null && (
          <>
            <button type="button" onClick={() => setChosen("reject")} className="ui-ghost">
              Reject
            </button>
            <button type="button" onClick={() => setChosen("request_changes")} className="ui-ghost">
              Request changes
            </button>
            <button type="button" onClick={() => setChosen("approve")} className="ui-btn">
              Approve
            </button>
          </>
        )}
        {pending && chosen !== null && (
          <>
            <button type="button" disabled={submitting} onClick={() => setChosen(null)} className="ui-ghost">
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void submit(chosen)}
              className="ui-btn"
            >
              {submitting ? "Submitting" : CONFIRM_LABELS[chosen]}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
