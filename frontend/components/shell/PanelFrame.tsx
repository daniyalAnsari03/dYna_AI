"use client";

import type { ReactNode } from "react";
import Icon from "@/components/ui/icons";
import { useModalClose } from "@/components/ui/Modal";
import { usePanel } from "@/lib/panels";
import { useIsPhone } from "@/lib/useIsPhone";
import { useShell } from "./AppShell";
import type { MobilePage as PageName } from "./MobileNav";
import MobilePage, { BackRow, RoundButton } from "./MobilePage";

export type PanelTab = { id: string; label: string };

type PanelFrameProps = {
  title: string;
  titleId?: string;
  subtitle: string;
  /** left of the close cross */
  aside?: ReactNode;
  tabs?: readonly PanelTab[];
  active?: string;
  onTab?: (id: string) => void;
  busy?: boolean;
  /** phones: the icon row, on the pages it leads to */
  nav?: PageName;
  /** phones: where the back button leads when not out of the popup */
  onBack?: () => void;
  children: ReactNode;
};

/** Title, tabs and close cross of a popup; only the part below them scrolls. */
export default function PanelFrame({
  title,
  titleId = "panel-title",
  subtitle,
  aside,
  tabs,
  active,
  onTab,
  busy = false,
  nav,
  onBack,
  children,
}: PanelFrameProps) {
  const close = useModalClose();
  const phone = useIsPhone();
  const { openDrawer } = useShell();
  const panel = usePanel();

  if (phone) {
    // a page of the icon row has the row; every other one, and one opened from Settings, has a way back
    const wayBack = nav === undefined || onBack !== undefined || (panel?.back ?? null) !== null;
    return (
      <MobilePage
        nav={nav}
        bar={
          <>
            <RoundButton icon="menu" label="Open sidebar" onClick={openDrawer} />
            <h2 id={titleId} className="relative -top-px ml-[5px] min-w-0 truncate text-[17px] font-semibold">
              {title}
            </h2>
          </>
        }
      >
        <div aria-busy={busy} className="px-3 pt-0.5">
          {wayBack && <BackRow className="-mt-2 mb-1.5 ml-1" onClick={onBack ?? close} />}
          {tabs && onTab && (
            <Pills
              label={title}
              className="mb-3.5"
              items={tabs.map((tab) => ({ value: tab.id, label: tab.label }))}
              value={active ?? null}
              onChange={onTab}
            />
          )}
          {children}
        </div>
      </MobilePage>
    );
  }

  return (
    <>
      <div className="flex shrink-0 items-center justify-between gap-3 px-8 pt-8 max-lg:px-5 max-lg:pt-5">
        <div className="min-w-0">
          <h2 id={titleId} className="text-[20px] font-semibold">
            {title}
          </h2>
          <p className="mt-[5px] text-[13px] text-text-secondary">{subtitle}</p>
        </div>
        <div className="flex shrink-0 items-center gap-5 text-[13px]">
          {aside}
          <button
            type="button"
            aria-label="Close"
            onClick={close}
            className="ui-focus -m-2 rounded-lg p-2 text-text-secondary transition-colors duration-150 hover:bg-sel hover:text-text"
          >
            <Icon name="close" size={20} />
          </button>
        </div>
      </div>
      {tabs && (
        <div
          role="tablist"
          aria-label={title}
          className="mx-8 mt-[14px] flex shrink-0 overflow-x-auto overflow-y-hidden border-b border-input-line [scrollbar-width:none] max-lg:mx-5"
          onKeyDown={(event) => {
            if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
            event.preventDefault();
            const step = event.key === "ArrowRight" ? 1 : -1;
            const index = tabs.findIndex((tab) => tab.id === active);
            const next = tabs[(index + step + tabs.length) % tabs.length];
            onTab?.(next.id);
            event.currentTarget.querySelector<HTMLElement>(`[data-tab="${next.id}"]`)?.focus();
          }}
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              data-tab={tab.id}
              aria-selected={tab.id === active}
              tabIndex={tab.id === active ? 0 : -1}
              onClick={() => onTab?.(tab.id)}
              className={`ui-focus mr-[22px] shrink-0 whitespace-nowrap border-b-2 py-[9px] text-[14px] transition-colors duration-150 focus-visible:-outline-offset-2 ${
                tab.id === active
                  ? "border-text"
                  : "border-transparent text-text-secondary hover:text-text"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}
      {/* the content keeps its width when the scrollbar appears */}
      <div className="flex min-h-0 flex-1 flex-col [container-type:inline-size]">
        <div
          aria-busy={busy}
          className="chat-scrollbar min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-4 pl-8 max-lg:pl-5"
        >
          <div className="w-[calc(100cqw-64px)] max-lg:w-[calc(100cqw-40px)]">{children}</div>
        </div>
      </div>
    </>
  );
}

/** A row of choices; the chosen one is filled. */
export function Pills<T extends string>({
  label,
  items,
  value,
  onChange,
  className = "",
  children,
}: {
  label: string;
  items: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div role="group" aria-label={label} className={`m-pills flex items-center lg:flex-wrap gap-2 ${className}`}>
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          aria-pressed={item.value === value}
          onClick={() => onChange(item.value)}
          className={item.value === value ? "ui-btn" : "ui-ghost"}
        >
          {item.label}
        </button>
      ))}
      {children}
    </div>
  );
}

export function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="ui-tile">
      <p className="text-[12px] text-text-secondary">{label}</p>
      <div className="mt-1.5 text-[22px] font-medium">{value}</div>
    </div>
  );
}

/** One quiet line in place of a list. */
export function EmptyRow({ children }: { children: ReactNode }) {
  return <div className="ui-tile text-[13px] text-text-secondary">{children}</div>;
}

export function PanelError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="ui-tile flex items-center justify-between gap-4 text-[13px]">
      <p className="min-w-0 text-bad [overflow-wrap:anywhere]">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="ui-ghost">
          Retry
        </button>
      )}
    </div>
  );
}
