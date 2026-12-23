import CardHead, { CARD_BOX } from "@/components/chat/CardHead";
import { CHAT_COPY } from "@/components/chat/constants";
import { fieldLabel, fieldValue } from "@/lib/toolSteps";
import type { McpApprovalPayload } from "@/lib/types";
import { ApprovalFooter, LINE, NeedsApproval } from "./DatabaseApprovalCard";

/** Numbers that name something (ids, years, phones) keep their digits together. */
const NAMES_SOMETHING = /(?:^|[_\s-])(?:id|ids|no|nr|number|year|code|phone|mobile|zip|sku|port)$|Id$/;

/** One value exactly as it is sent; only large amounts get their commas. */
export function argumentValue(key: string, value: unknown): string {
  if (typeof value === "number" && !NAMES_SOMETHING.test(key)) {
    return value.toLocaleString("en-US", { maximumFractionDigits: 20 });
  }
  return fieldValue(value);
}

export function mcpArgumentRows(payload: McpApprovalPayload): { label: string; value: string }[] {
  return Object.entries(payload.arguments).map(([key, value]) => ({
    label: fieldLabel(key),
    value: argumentValue(key, value),
  }));
}

/** Approval card for a tool of an own MCP server: the tool and every value it gets. */
export default function McpApprovalCard({
  payload,
  busy,
  notice,
  onApprove,
  onReject,
}: {
  payload: McpApprovalPayload;
  busy: "approve" | "reject" | "always" | null;
  notice: string | null;
  onApprove: () => void;
  onReject: () => void;
}) {
  const rows = mcpArgumentRows(payload);
  return (
    <div className={CARD_BOX} aria-busy={busy !== null} role="group" aria-label={CHAT_COPY.approvalNeeded}>
      <CardHead icon="node" title={payload.tool} subtitle={`${payload.connection_name} · Custom MCP`}>
        <NeedsApproval />
      </CardHead>
      {rows.length === 0 ? (
        <p className={`${LINE} text-text-secondary`}>No other data is sent.</p>
      ) : (
        <dl className="chat-scrollbar max-h-[420px] overflow-y-auto">
          {rows.map((row, index) => (
            <div key={index} className={`${LINE} !min-h-[44px]`}>
              <dt className="w-[150px] shrink-0 pr-3 text-text-secondary [overflow-wrap:anywhere] max-lg:w-[100px]">
                {row.label}
              </dt>
              <dd className="min-w-0 whitespace-pre-wrap font-medium [overflow-wrap:anywhere]">{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <ApprovalFooter
        note="Nothing runs until you allow it."
        phoneNote={false}
        busy={busy}
        notice={notice}
        onDeny={onReject}
        onAllow={onApprove}
        allowLabel="Allow once"
      />
    </div>
  );
}
