"use client";

import { useState } from "react";
import DatabaseApprovalCard, {
  ApprovalFooter,
  NeedsApproval,
} from "@/components/connectors/DatabaseApprovalCard";
import McpApprovalCard from "@/components/connectors/McpApprovalCard";
import Icon from "@/components/ui/icons";
import { ApiError, friendlyErrorMessage } from "@/lib/api";
import { setConnectorPermissions } from "@/lib/connectorsApi";
import type {
  ApprovalDecision,
  ApprovalDecisionResponse,
  ApprovalRecord,
  PendingApproval,
  ToolCall,
} from "@/lib/types";
import { MCP_CALL } from "@/lib/toolSteps";
import CardHead, { CARD_BOX } from "./CardHead";
import { CHAT_COPY } from "./constants";
import { isDatabaseAction } from "./useTaskStream";

/** "Always allow" is offered for reading only; changes always ask. */
const READ_TOOLS = new Set(["list_tables", "describe_table", "show_rows", "count_rows", "sum_and_group"]);

type ApprovalCardProps = {
  approval: PendingApproval;
  calls: readonly ToolCall[];
  onDecide: (approvalId: string, decision: ApprovalDecision) => Promise<ApprovalDecisionResponse>;
  onRefresh: () => void;
  onNotice: (approvalId: string, action: string, message: string) => void;
};

/** What will happen, then Deny or Allow. Nothing runs before the answer. */
export default function ApprovalCard({
  approval,
  calls,
  onDecide,
  onRefresh,
  onNotice,
}: ApprovalCardProps) {
  const [busy, setBusy] = useState<"approve" | "reject" | "always" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const decide = async (decision: "approve" | "reject") => {
    if (busy) return;
    setBusy(decision);
    setNotice(null);
    try {
      await onDecide(approval.id, decision);
    } catch (reason) {
      setBusy(null);
      const raw = reason instanceof Error ? reason.message : "";
      const rawLower = raw.toLowerCase();
      setNotice(friendlyErrorMessage(reason));
      const alreadyDecided =
        (reason instanceof ApiError && reason.status === 409) ||
        rawLower.includes("already decided");
      if (alreadyDecided || rawLower.includes("expir")) {
        onNotice(approval.id, approval.action, alreadyDecided ? CHAT_COPY.alreadyDecided : raw);
        onRefresh();
      }
    }
  };

  const alwaysAllow = async () => {
    const database = approval.database;
    if (busy || !database?.connection_id) return;
    setBusy("always");
    setNotice(null);
    try {
      // Set for the connector first, so the tool needs no card from now on.
      await setConnectorPermissions(database.connection_id, [
        { tool_name: database.tool, setting: "always_allow" },
      ]);
    } catch (reason) {
      setBusy(null);
      setNotice(friendlyErrorMessage(reason));
      return;
    }
    setBusy(null);
    await decide("approve");
  };

  if (approval.database) {
    return (
      <DatabaseApprovalCard
        payload={approval.database}
        calls={calls}
        busy={busy}
        notice={notice}
        onApprove={() => void decide("approve")}
        onReject={() => void decide("reject")}
        {...(READ_TOOLS.has(approval.database.tool) && approval.database.connection_id
          ? { onAlwaysAllow: () => void alwaysAllow() }
          : {})}
      />
    );
  }

  if (approval.mcp) {
    return (
      <McpApprovalCard
        payload={approval.mcp}
        busy={busy}
        notice={notice}
        onApprove={() => void decide("approve")}
        onReject={() => void decide("reject")}
      />
    );
  }

  const payload = approval.payload;
  const attachments = [
    ...(payload?.attachments ?? []).map((attachment) => attachment.name),
    ...(payload?.attachment_names ?? []),
  ].filter((name, index, all) => all.indexOf(name) === index);
  const fields = payload
    ? [
        { label: "To", value: payload.to.join(", ") },
        { label: "Subject", value: payload.subject },
      ].filter((field) => field.value !== "")
    : [];

  return (
    <div
      className={CARD_BOX}
      aria-busy={busy !== null}
      role="group"
      aria-label={CHAT_COPY.approvalNeeded}
    >
      <CardHead icon="mail" title="dYna wants to send an email" subtitle={payload?.to.join(", ") || "Email"}>
        <NeedsApproval />
      </CardHead>
      <div className="px-[18px] py-3.5 text-[14px] max-lg:px-[15px]">
        {payload ? (
          <>
            <dl className="grid grid-cols-[70px_minmax(0,1fr)] gap-y-2">
              {fields.map((field) => (
                <div key={field.label} className="contents">
                  <dt className="text-text-secondary">{field.label}</dt>
                  <dd className="break-words">{field.value}</dd>
                </div>
              ))}
            </dl>
            <p className="chat-scrollbar mt-3 max-h-[240px] overflow-y-auto whitespace-pre-wrap break-words border-t border-row-line pt-3 leading-[1.6]">
              {payload.body}
            </p>
            {attachments.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {attachments.map((name) => (
                  <span key={name} className="ui-chip min-w-0 max-w-full !shrink">
                    <Icon name="file" size={14} />
                    <span className="truncate">{name}</span>
                  </span>
                ))}
              </div>
            )}
          </>
        ) : (
          <p className="text-text-secondary">{CHAT_COPY.waitingApproval}</p>
        )}
      </div>
      <ApprovalFooter
        note="Nothing is sent until you allow it."
        busy={busy}
        notice={notice}
        onDeny={() => void decide("reject")}
        onAllow={() => void decide("approve")}
        allowLabel="Send email"
      />
    </div>
  );
}

/** What stays of an action that was not allowed. */
export function ApprovalDecisionLine({ record }: { record: ApprovalRecord }) {
  const text =
    record.status === "changes_requested"
      ? "Changes requested"
      : isDatabaseAction(record.action)
        ? "Database action rejected"
        : record.action === MCP_CALL
          ? "Connector action rejected"
        : CHAT_COPY.emailRejected;
  return (
    <div className="flex min-h-[26px] items-center gap-2 text-[13px] text-text-secondary max-lg:text-[15px]">
      <Icon name="blocked" size={15} />
      <span className="shrink-0">{text}</span>
      {record.message && <span className="min-w-0 truncate">{record.message}</span>}
    </div>
  );
}
