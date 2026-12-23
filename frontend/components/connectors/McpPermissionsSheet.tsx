"use client";

import { Handle, TITLE_ICON, TITLE_ROW } from "@/components/chat/StepsSheet";
import Icon from "@/components/ui/icons";
import Modal, { useModalClose } from "@/components/ui/Modal";
import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import type { PermissionSetting } from "@/lib/connectorsApi";
import type { McpConnection, McpTool } from "@/lib/mcpApi";
import { PermissionsTab } from "./ConnectorDetail";
import { ErrorNote, GROUP_LINE, SettingMenu } from "./shared";
import { useMcpDetail } from "./useMcpDetail";

/** One tool of an own server: its real name, what it does and its setting. */
export function McpToolRow({
  tool,
  busy,
  onChange,
}: {
  tool: McpTool;
  busy: boolean;
  onChange: (setting: PermissionSetting) => void;
}) {
  return (
    <li className={`flex min-h-[48px] items-center gap-3 px-4 py-1.5 text-[13.5px] ${GROUP_LINE}`}>
      <span className="w-[170px] shrink-0 font-medium [overflow-wrap:anywhere] max-lg:w-auto max-lg:min-w-0 max-lg:flex-1 max-lg:shrink">
        {tool.name}
      </span>
      <span
        title={tool.description}
        className="line-clamp-2 min-w-0 flex-1 text-[13px] text-text-secondary [overflow-wrap:anywhere] max-lg:hidden"
      >
        {tool.description}
      </span>
      <SettingMenu value={tool.setting} onChange={onChange} disabled={busy} label={tool.name} />
    </li>
  );
}

/** Phone: the tools of an own server open over the Connectors page. */
export default function McpPermissionsSheet({
  connection,
  onClose,
}: {
  connection: McpConnection | null;
  onClose: () => void;
}) {
  return (
    <Modal
      open={connection !== null}
      onClose={onClose}
      label={connection?.name ?? "Connector"}
      mobile="sheet"
      className="h-[calc(100dvh-var(--m-top)-40px)]"
    >
      {connection !== null && <Tools connection={connection} />}
    </Modal>
  );
}

function Tools({ connection }: { connection: McpConnection }) {
  const close = useModalClose();
  const { state, reload, busy, permError, applyPermissions } = useMcpDetail(connection.id);
  return (
    <>
      <Handle />
      <div className={TITLE_ROW}>
        <button type="button" aria-label="Close" onClick={close} className={TITLE_ICON}>
          <Icon name="close" size={22} />
        </button>
        <h2 className="truncate font-semibold">{connection.name}</h2>
      </div>
      <div className="chat-scrollbar min-h-0 flex-1 overflow-y-auto px-[18px] pb-8">
        {state.kind === "loading" && (
          <DelayedSkeleton>
            <Skeleton className="mt-5 h-3.5 w-[110px]" />
            <Skeleton className="mt-3 h-[144px] w-full !rounded-[14px]" />
          </DelayedSkeleton>
        )}
        {state.kind === "missing" && (
          <p className="mt-5 text-[13px] text-text-secondary">
            This connector does not exist, or it was removed.
          </p>
        )}
        {state.kind === "error" && (
          <div className="mt-5">
            <ErrorNote message={state.message} onRetry={reload} />
          </div>
        )}
        {state.kind === "ready" && (
          <PermissionsTab
            detail={state.detail}
            note={false}
            busy={busy}
            error={permError}
            onApply={applyPermissions}
            row={(tool, onChange) => <McpToolRow tool={tool} busy={busy} onChange={onChange} />}
          />
        )}
      </div>
    </>
  );
}
