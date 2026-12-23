"use client";

import type { ReactNode } from "react";
import Icon, { type IconName } from "@/components/ui/icons";

export type PanelAction = {
  label: string;
  icon: IconName;
  onClick: () => void;
  busy?: boolean;
};

type HeadProps = {
  /** stands before the close button */
  children?: ReactNode;
  title: string;
  detail: string;
  actions: readonly PanelAction[];
  onClose: () => void;
};

/** Name on the left, buttons on the right. */
export function DeskHead({ title, detail, actions, onClose, children }: HeadProps) {
  const button =
    "ui-focus ui-it grid size-[34px] shrink-0 place-items-center rounded-[9px] disabled:pointer-events-none disabled:opacity-50";
  return (
    <header className="flex h-16 shrink-0 items-center gap-1 border-b border-[var(--m-steps-line)] pl-5 pr-3.5">
      <div className="min-w-0 flex-1 pr-2">
        <h2 title={title} className="truncate text-[15px] font-semibold leading-[1.25]">
          {title}
        </h2>
        <p className="mt-[3px] truncate text-[12px] leading-[1.25] text-text-secondary">{detail}</p>
      </div>
      {actions.map((action) => (
        <button
          key={action.label}
          type="button"
          aria-label={action.label}
          title={action.label}
          disabled={action.busy}
          onClick={action.onClick}
          className={button}
        >
          <Icon name={action.icon} size={17} />
        </button>
      ))}
      {children}
      <button type="button" aria-label="Close" title="Close" onClick={onClose} className={button}>
        <Icon name="close" size={18} />
      </button>
    </header>
  );
}

/** Handle, close on the left, name in the middle, buttons on the right. */
export function SheetHead({ title, detail, actions, onClose }: Omit<HeadProps, "children">) {
  const button =
    "ui-focus grid h-11 place-items-center rounded-full active:opacity-75 disabled:pointer-events-none disabled:opacity-50";
  return (
    <>
      <span
        aria-hidden="true"
        className="mx-auto mt-1.5 block h-[5px] w-9 shrink-0 rounded-[3px] bg-[var(--m-handle)]"
      />
      <header className="relative flex h-[62px] shrink-0 items-center justify-center px-[92px] text-center">
        <button type="button" aria-label="Close" onClick={onClose} className={`${button} absolute left-[11px] top-[9px] w-11`}>
          <Icon name="close" size={22} />
        </button>
        <div className="min-w-0">
          <h2 className="truncate text-[16px] font-semibold leading-[1.25]">{title}</h2>
          <p className="mt-[3px] truncate text-[12px] leading-[1.25] text-text-secondary">{detail}</p>
        </div>
        <span className="absolute right-[13px] top-[9px] flex">
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              aria-label={action.label}
              disabled={action.busy}
              onClick={action.onClick}
              className={`${button} w-[37px]`}
            >
              <Icon name={action.icon} size={19} />
            </button>
          ))}
        </span>
      </header>
    </>
  );
}

/** The white button of a file: beside the name, or over the whole width on phones. */
export function DownloadButton({ wide, busy, onClick }: { wide: boolean; busy: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={busy}
      aria-busy={busy}
      onClick={onClick}
      className={`ui-focus flex shrink-0 items-center justify-center transition-colors duration-150 disabled:opacity-60 ${
        wide
          ? "h-12 w-full gap-[9px] rounded-full bg-m-btn text-[15px] font-semibold text-m-btn-text active:opacity-75"
          : "mr-1.5 h-8 gap-[7px] rounded-[9px] bg-btn px-3.5 text-[13px] font-medium text-btn-text enabled:hover:bg-btn-hover"
      }`}
    >
      <Icon name="save" size={wide ? 18 : 15} />
      Download
    </button>
  );
}

/** One short line in the middle of the panel. */
export function PanelNote({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  return (
    <div role="alert" className="m-auto flex max-w-[320px] flex-col items-center gap-3 px-5 text-center text-[14px] leading-[1.5] text-text-secondary">
      <p>{children}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="ui-focus rounded-[9px] border border-input-line px-3.5 py-[7px] text-[13px] text-text transition-colors duration-150 hover:bg-sel-hover">
          Try again
        </button>
      )}
    </div>
  );
}
