import Icon from "@/components/ui/icons";
import CardHead, { CARD_BOX } from "@/components/chat/CardHead";
import { CHAT_COPY } from "@/components/chat/constants";
import { fieldLabel, requestGroups } from "@/lib/toolSteps";
import type { DatabaseApprovalPayload, ToolCall } from "@/lib/types";

/**
 * Approval card for a database tool. It shows exactly what will run: the
 * table, the row and, for changes, the current and the new value.
 */

export function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "empty";
  if (typeof value === "string") return value.length > 0 ? value : "empty";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function changedColumns(
  oldValues: Record<string, unknown> | null,
  newValues: Record<string, unknown> | null,
): string[] {
  return [...new Set([...Object.keys(newValues ?? {}), ...Object.keys(oldValues ?? {})])];
}

export function ValueChanges({
  oldValues,
  newValues,
}: {
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
}) {
  const columns = changedColumns(oldValues, newValues);
  if (columns.length === 0) return null;
  const showOld = oldValues !== null;
  const showNew = newValues !== null;
  return (
    <dl className="flex flex-col gap-2 text-[13px]">
      {columns.map((column) => (
        <div key={column} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <dt className="min-w-[90px] text-text-secondary">{column}</dt>
          <dd className="flex min-w-0 flex-wrap items-center gap-2">
            {showOld && (
              <span className={showNew ? "text-text-secondary line-through" : ""}>
                {formatCell(oldValues?.[column])}
              </span>
            )}
            {showOld && showNew && (
              <Icon name="arrowRight" size={13} className="text-text-secondary" />
            )}
            {showNew && <span className="font-semibold">{formatCell(newValues?.[column])}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const NAME_KEYS = ["name", "title", "product_name", "customer_name", "full_name", "email", "sku", "slug"];

function records(value: unknown, depth = 0): Record<string, unknown>[] {
  if (depth > 3 || typeof value !== "object" || value === null) return [];
  if (Array.isArray(value)) return value.flatMap((item) => records(item, depth + 1));
  const entry = value as Record<string, unknown>;
  return [entry, ...Object.values(entry).flatMap((item) => records(item, depth + 1))];
}

/** Name of the row as this run already read it, for example "Blue Mug". */
export function rowName(payload: DatabaseApprovalPayload, calls: readonly ToolCall[]): string | null {
  const nameOf = (row: Record<string, unknown> | null) => {
    const key = NAME_KEYS.find((item) => typeof row?.[item] === "string" && row[item] !== "");
    return key === undefined ? null : String(row?.[key]);
  };
  const own = nameOf(payload.old_values) ?? nameOf(payload.new_values);
  if (own !== null || payload.row_key === null) return own;
  const table = payload.table?.split(".").pop();
  for (const call of calls) {
    const target = (call.input as { table?: unknown } | null)?.table;
    if (typeof target !== "string" || target.split(".").pop() !== table) continue;
    const row = records(call.output).find((entry) => String(entry.id) === payload.row_key);
    const name = nameOf(row ?? null);
    if (name !== null) return name;
  }
  return null;
}

/** "public.order_items" becomes "Order item", the heading over the row name. */
function rowLabel(table: string | null): string {
  const label = fieldLabel(table?.split(".").pop() ?? "Row");
  if (/ies$/i.test(label)) return label.replace(/ies$/i, "y");
  return /[^su]s$/i.test(label) ? label.slice(0, -1) : label;
}

const STRIP =
  "flex bg-card-strip px-[18px] py-[9px] text-[12px] text-text-secondary border-b border-card-line max-lg:px-[15px]";
export const LINE =
  "flex min-h-[50px] items-center px-[18px] py-2 text-[14px] tabular-nums max-lg:px-[15px] [&+&]:border-t [&+&]:border-row-line";

function ChangeTable({ payload, name }: { payload: DatabaseApprovalPayload; name: string }) {
  const { old_values: oldValues, tool } = payload;
  const newValues = tool === "delete_row" ? null : payload.new_values;
  const label = rowLabel(payload.table);
  const value = "w-[110px] shrink-0 pl-3 text-right [overflow-wrap:anywhere]";
  if (oldValues !== null && newValues !== null) {
    return (
      <>
      <div className="px-[15px] py-3.5 lg:hidden">
        {name !== "" && <p className="mb-2.5 text-[16px] font-medium [overflow-wrap:anywhere]">{name}</p>}
        <div className="flex flex-col gap-2 text-[14px]">
          {changedColumns(oldValues, newValues).map((column) => (
            <p key={column} className="flex">
              <span className="min-w-0 flex-1 pr-3 text-text-secondary [overflow-wrap:anywhere]">{column}</span>
              <span className="min-w-0 text-right [overflow-wrap:anywhere]">
                <span className="text-text-secondary line-through">{formatCell(oldValues[column])}</span>
                <Icon name="arrowRight" size={16} className="mx-[9px] !inline-block align-[-3px] text-text-secondary" />
                <span className="font-semibold">{formatCell(newValues[column])}</span>
              </span>
            </p>
          ))}
        </div>
      </div>
      <div className="max-lg:hidden">
        <div className={STRIP}>
          <span className="flex-[1.4]">{label}</span>
          <span className="flex-1">Field</span>
          <span className={value}>Current</span>
          <span className={value}>New</span>
        </div>
        {changedColumns(oldValues, newValues).map((column) => (
          <div key={column} className={LINE}>
            <span className="min-w-0 flex-[1.4] font-medium [overflow-wrap:anywhere]">
              <span className="block pr-3">{name}</span>
            </span>
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{column}</span>
            <span className={`${value} text-text-secondary line-through`}>
              {formatCell(oldValues[column])}
            </span>
            <span className={`${value} font-semibold`}>{formatCell(newValues[column])}</span>
          </div>
        ))}
      </div>
      </>
    );
  }
  return (
    <div>
      <div className={STRIP}>
        <span className="flex-1">Field</span>
        <span className="flex-[2]">{newValues === null ? "Current" : "New"}</span>
      </div>
      {changedColumns(oldValues, newValues).map((column) => (
        <div key={column} className={LINE}>
          <span className="min-w-0 flex-1 pr-3 text-text-secondary [overflow-wrap:anywhere]">{column}</span>
          <span className="min-w-0 flex-[2] font-medium [overflow-wrap:anywhere]">
            {formatCell((newValues ?? oldValues)?.[column])}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Bottom of every approval card: the promise on the left, the choices on the right. */
export function ApprovalFooter({
  note,
  busy,
  notice,
  onDeny,
  onAllow,
  allowLabel,
  onAlwaysAllow,
  phoneNote = true,
}: {
  note: string;
  busy: "approve" | "reject" | "always" | null;
  notice: string | null;
  onDeny: () => void;
  onAllow: () => void;
  allowLabel: string;
  onAlwaysAllow?: () => void;
  /** false: the promise is left out on phones */
  phoneNote?: boolean;
}) {
  const wide = "max-lg:flex-1 max-lg:rounded-[24px] max-lg:px-3 max-lg:text-[15px]";
  const ghost = `ui-ghost ${wide} max-lg:py-3`;
  return (
    <div className="border-t border-card-line bg-card-strip px-[18px] py-3 max-lg:px-[15px] max-lg:pb-[15px]">
      <div className="flex flex-wrap items-center gap-2 max-lg:gap-x-[9px] max-lg:gap-y-0">
        <span
          className={`flex min-w-0 flex-1 items-center gap-2 text-[12px] text-text-secondary ${
            phoneNote ? "max-lg:mb-3 max-lg:basis-full" : "max-lg:hidden"
          }`}
        >
          <Icon name="lock" size={14} />
          {note}
        </span>
        <button type="button" onClick={onDeny} disabled={busy !== null} className={ghost}>
          {busy === "reject" ? CHAT_COPY.rejecting : "Deny"}
        </button>
        {onAlwaysAllow && (
          <button type="button" onClick={onAlwaysAllow} disabled={busy !== null} className={ghost}>
            {busy === "always" ? CHAT_COPY.approving : "Always allow"}
          </button>
        )}
        <button type="button" onClick={onAllow} disabled={busy !== null} className={`ui-btn ${wide} max-lg:bg-m-btn max-lg:py-[13px] max-lg:text-m-btn-text`}>
          {busy === "approve" ? CHAT_COPY.approving : allowLabel}
        </button>
      </div>
      {notice && (
        <p role="alert" className="mt-2 text-[12px] text-bad">
          {notice}
        </p>
      )}
    </div>
  );
}

export function NeedsApproval() {
  return (
    <span className="shrink-0 rounded-[20px] border border-outline px-[11px] py-1 text-[12px] max-lg:px-2.5">
      Needs approval
    </span>
  );
}

export default function DatabaseApprovalCard({
  payload,
  calls = [],
  busy,
  notice,
  onApprove,
  onReject,
  onAlwaysAllow,
}: {
  payload: DatabaseApprovalPayload;
  /** Calls of this run, to name the row that will change. */
  calls?: readonly ToolCall[];
  busy: "approve" | "reject" | "always" | null;
  notice: string | null;
  onApprove: () => void;
  onReject: () => void;
  /** Only for read tools: allow this tool for the connector from now on. */
  onAlwaysAllow?: () => void;
}) {
  const hasChanges = payload.old_values !== null || payload.new_values !== null;
  const fields = requestGroups(payload.request ?? null).flatMap((group) => group.fields);
  const name = rowName(payload, calls) ?? (payload.row_key === null ? "" : `#${payload.row_key}`);
  return (
    <div
      className={CARD_BOX}
      aria-busy={busy !== null}
      role="group"
      aria-label={CHAT_COPY.approvalNeeded}
    >
      <CardHead
        icon="database"
        title={payload.title}
        subtitle={[payload.connection_name, payload.table].filter(Boolean).join(" · ")}
      >
        <NeedsApproval />
      </CardHead>

      {hasChanges ? (
        <ChangeTable payload={payload} name={name} />
      ) : fields.length > 0 ? (
        <dl>
          {fields.map((field, index) => (
            <div key={index} className={`${LINE} text-[13.5px]`}>
              <dt className="w-[150px] shrink-0 pr-3 text-text-secondary max-lg:w-[110px]">{field.label}</dt>
              <dd className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{field.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className={LINE}>{payload.summary || payload.title}</p>
      )}
      {payload.tool === "delete_row" && (
        <p className="border-t border-row-line px-[18px] py-3 text-[13px] text-bad">
          This row will be removed.
        </p>
      )}

      <ApprovalFooter
        note="Nothing runs until you allow it."
        busy={busy}
        notice={notice}
        onDeny={onReject}
        onAllow={onApprove}
        allowLabel="Allow once"
        {...(onAlwaysAllow ? { onAlwaysAllow } : {})}
      />
    </div>
  );
}
