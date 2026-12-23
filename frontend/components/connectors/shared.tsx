"use client";

import type { ReactNode } from "react";
import BrandLogo from "@/components/ui/BrandLogo";
import Icon, { type IconName } from "@/components/ui/icons";
import PopMenu from "@/components/ui/PopMenu";
import {
  SETTING_OPTIONS,
  settingLabel,
  type Connection,
  type GroupSetting,
  type PermissionSetting,
  type ProviderKey,
} from "@/lib/connectorsApi";
import { isMcp, type AnyConnection } from "@/lib/mcpApi";

/** Shared pieces of the Connectors pages (docs/ui-final/html 39 to 43). */

/** Three dots without a box; the click area is larger than the icon. */
export const DOTS =
  "ui-focus relative shrink-0 rounded-md py-1 text-text-secondary transition-colors duration-150 before:absolute before:-inset-2 hover:text-text data-[open=true]:text-text";

export const GROUP_BOX = "overflow-hidden rounded-[14px] border border-card-line bg-card";
export const GROUP_LINE = "[&+&]:border-t [&+&]:border-row-line";

export function LogoBox({
  provider,
  size,
  logo,
}: {
  provider: ProviderKey;
  size: number;
  logo: number;
}) {
  return (
    <span
      className="grid shrink-0 place-items-center rounded-[10px] border border-card-line bg-card-strip"
      style={{ width: size, height: size }}
    >
      <BrandLogo provider={provider} size={logo} />
    </span>
  );
}

const SETTING_ICONS: Record<GroupSetting, IconName> = {
  always_allow: "check",
  needs_approval: "hand",
  always_ask: "hand",
  blocked: "blocked",
  mixed: "dots",
};

/** The permission dropdown of a tool group and of each tool row. */
export function SettingMenu({
  value,
  onChange,
  disabled = false,
  showMixed = false,
  label,
}: {
  value: GroupSetting;
  onChange: (value: PermissionSetting) => void;
  disabled?: boolean;
  showMixed?: boolean;
  label: string;
}) {
  return (
    <PopMenu
      label={`${label}: ${settingLabel(value)}`}
      width={264}
      gap={8}
      disabled={disabled}
      triggerClassName="ui-focus relative flex shrink-0 items-center gap-[7px] rounded-md text-[13px] transition-opacity duration-150 before:absolute before:-inset-2 hover:opacity-80 disabled:opacity-50"
      items={[
        ...SETTING_OPTIONS.map((option) => ({
          label: option.label,
          hint: option.hint ?? undefined,
          icon: <Icon name={SETTING_ICONS[option.value]} size={16} />,
          checked: option.value === value,
          onSelect: () => {
            if (option.value !== value) onChange(option.value);
          },
        })),
        ...(showMixed
          ? [
              {
                label: "Mixed",
                icon: <Icon name="dots" size={16} />,
                checked: value === "mixed",
                disabled: true,
                onSelect: () => {},
              },
            ]
          : []),
      ]}
    >
      <Icon name={SETTING_ICONS[value]} size={15} />
      {settingLabel(value)}
      <Icon name="chevronDown" size={14} className="text-text-secondary" />
    </PopMenu>
  );
}

export function StatusText({ status }: { status: Connection["status"] }) {
  if (status === "connected") return <span className="text-[13px] text-ok">Connected</span>;
  if (status === "failed") return <span className="text-[13px] text-bad">Connection failed</span>;
  return <span className="text-[13px] text-text-secondary">Disconnected</span>;
}

export function connectionSubtitle(connection: AnyConnection): string {
  if (isMcp(connection)) return `Custom MCP · ${connection.host}`;
  return `Database connector · ${connection.provider_label} · ${connection.host}`;
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex items-center justify-between gap-4 rounded-[10px] bg-bad-bg px-[13px] py-[11px] text-[13px] text-bad"
    >
      <p className="min-w-0 [overflow-wrap:anywhere]">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="ui-ghost">
          Retry
        </button>
      )}
    </div>
  );
}

export function SuccessNote({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-[10px] bg-ok-bg px-[13px] py-[11px] text-[13px] text-ok"
    >
      <Icon name="check" size={16} />
      <span>{children}</span>
    </div>
  );
}

export function formatDateTime(value: string | null): string {
  if (!value) return "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
